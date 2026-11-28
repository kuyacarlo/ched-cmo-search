// build-data.mjs validation tests. The script reads data/cmo_index.jsonl and
// writes public/data/cmo.json. It hardcodes paths relative to repo root, so we
// can't easily redirect input — instead we test the validation logic by
// extracting it via a subprocess on mutated copies is impractical.
//
// Strategy: run build-data.mjs in a temp clone of just the needed files.
// We copy scripts/build-data.mjs + a synthetic cmo_index.jsonl into a temp
// dir mirroring the repo layout, run it, and assert on stdout + output JSON.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(root, 'scripts', 'build-data.mjs');

// Minimal valid record; override per-case.
function rec(over = {}) {
  return {
    year: 2020,
    cmo_no: '7',
    cmo_reference: 'CMO No. 07, Series of 2020',
    title: 'Test Memorandum Order',
    category: 'curriculum_program',
    url: 'https://example.com/cmo.pdf',
    file_size_bytes: 1000,
    page_count: 5,
    is_ocr_needed: false,
    is_corrupted: false,
    status: 'downloaded',
    ...over,
  };
}

// Run the real script against a temp tree containing `lines` as cmo_index.jsonl.
// Returns { code, stdout, stderr, json } where json is parsed cmo.json or null.
function runBuild(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'ched-build-'));
  try {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    mkdirSync(join(dir, 'data'), { recursive: true });
    writeFileSync(join(dir, 'scripts', 'build-data.mjs'), readFileSync(SCRIPT));
    writeFileSync(join(dir, 'data', 'cmo_index.jsonl'), lines);
    const res = spawnSync('node', ['scripts/build-data.mjs'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const code = res.status ?? 1;
    const stdout = res.stdout ?? '';
    const stderr = res.stderr ?? '';
    let json = null;
    try {
      json = JSON.parse(readFileSync(join(dir, 'public', 'data', 'cmo.json'), 'utf8'));
    } catch { /* no output file */ }
    return { code, stdout, stderr, json };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const jsonl = (records) => records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';

// --- happy path: 2 valid records ---
{
  const { code, json, stdout } = runBuild(jsonl([rec(), rec({ cmo_no: '8', year: 2021 })]));
  assert.equal(code, 0);
  assert.ok(/cmo\.json: 2 records, years 2020–2021/.test(stdout), `stdout: ${stdout}`);
  assert.equal(json.length, 2);
  assert.deepEqual(
    Object.keys(json[0]).sort(),
    ['bad', 'cat', 'hay', 'no', 'ocr', 'pages', 'ref', 'size', 'st', 'title', 'url', 'y'].sort(),
  );
  assert.equal(json[0].y, 2020);
  assert.equal(json[0].no, '7');
  assert.equal(json[0].cat, 'curriculum_program');
  assert.equal(json[0].ocr, false);
  assert.equal(json[0].bad, false);
  assert.equal(json[1].y, 2021);
}

// --- malformed JSON lines are skipped with warnings ---
{
  const { code, json, stderr } = runBuild(
    jsonl([rec(), '{not valid json', '   ', rec({ cmo_no: '9' }), '[1,2,3]', 'null', '"str"', '42']),
  );
  assert.equal(code, 0, 'script should not hard-fail on bad lines');
  assert.equal(json.length, 2, 'only the 2 valid records survive');
  assert.match(stderr + '', /malformed row/);
}

// --- missing required fields are dropped ---
{
  const cases = [
    ['year', { year: undefined }],
    ['cmo_no', { cmo_no: null }],
    ['cmo_reference', { cmo_reference: '' }],
    ['title', { title: undefined }],
    ['category', { category: null }],
    ['url', { url: '' }],
  ];
  for (const [field, patch] of cases) {
    const r = rec();
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete r[k]; else r[k] = v;
    }
    const { json } = runBuild(jsonl([r, rec({ cmo_no: 'ok' })]));
    assert.equal(json.length, 1, `record missing ${field} should be dropped`);
    assert.equal(json[0].no, 'ok');
  }
}

// --- implausible years are dropped ---
for (const y of [1899, 2101, '2020', 'abc', null, NaN]) {
  const r = rec({ year: y, cmo_no: `y${String(y)}` });
  const { json } = runBuild(jsonl([r, rec({ cmo_no: 'ok' })]));
  assert.equal(json.length, 1, `year=${JSON.stringify(y)} should be dropped`);
}
// boundary years 1900 and 2100 are accepted
{
  const { json } = runBuild(jsonl([rec({ year: 1900, cmo_no: 'a' }), rec({ year: 2100, cmo_no: 'b' })]));
  assert.equal(json.length, 2, 'boundary years 1900/2100 should pass');
}

// --- bad url schemes are dropped ---
for (const url of ['ftp://x', 'javascript:alert(1)', 'notaurl', '']) {
  const r = rec({ url, cmo_no: 'u' });
  const { json } = runBuild(jsonl([r, rec({ cmo_no: 'ok' })]));
  assert.equal(json.length, 1, `url=${JSON.stringify(url)} should be dropped`);
}
// http (not just https) is accepted
{
  const { json } = runBuild(jsonl([rec({ url: 'http://insecure.example/x.pdf' })]));
  assert.equal(json.length, 1);
}

// --- hay field construction ---
{
  const { json } = runBuild(jsonl([rec({ title: 'MiXeD Case Title', category: 'Research_Journals' })]));
  assert.equal(json[0].hay, json[0].hay.toLowerCase(), 'hay must be lowercase');
  assert.ok(json[0].hay.includes('2020'), 'hay contains year');
  assert.ok(json[0].hay.includes('mixed case title'), 'hay contains title');
}

// --- optional fields: booleans + size/pages ---
{
  const r = rec({ is_ocr_needed: true, is_corrupted: true, file_size_bytes: 2048, page_count: 12, status: 'pending_review' });
  const { json } = runBuild(jsonl([r]));
  assert.equal(json[0].ocr, true);
  assert.equal(json[0].bad, true);
  assert.equal(json[0].size, 2048);
  assert.equal(json[0].pages, 12);
  assert.equal(json[0].st, 'pending_review');
}
// missing optional fields default sanely
{
  const r = rec();
  delete r.is_ocr_needed; delete r.is_corrupted; delete r.file_size_bytes; delete r.page_count; delete r.status;
  const { json } = runBuild(jsonl([r]));
  assert.equal(json[0].ocr, false);
  assert.equal(json[0].bad, false);
  assert.equal(json[0].size, undefined);
  assert.equal(json[0].st, undefined);
}

// --- empty input aborts ---
{
  const { code, stderr } = runBuild('');
  assert.notEqual(code, 0, 'empty input must exit nonzero');
  assert.match(stderr, /0 records/);
}
// whitespace-only input also aborts
{
  const { code } = runBuild('\n\n  \n');
  assert.notEqual(code, 0);
}

// --- only-invalid input aborts ---
{
  const { code } = runBuild(jsonl(['{bad', rec({ year: 1700 }), rec({ url: 'x' })]));
  assert.notEqual(code, 0);
}

// --- duplicates are NOT deduped (document current behaviour) ---
{
  const r = rec({ cmo_no: 'dup' });
  const { json } = runBuild(jsonl([r, r]));
  assert.equal(json.length, 2, 'build-data does not dedupe; both rows pass through');
}

// --- warning cap: >20 problems prints "and N more" ---
{
  const bad = Array.from({ length: 25 }, (_, i) => `{bad${i}`);
  const { stderr } = runBuild(jsonl([...bad, rec()]));
  assert.match(stderr, /and 5 more/, `expected capped warning, got: ${stderr}`);
}

// --- JSONL with \r\n line endings works ---
{
  const { json } = runBuild(jsonl([rec(), rec({ cmo_no: 'crlf' })]).replace(/\n/g, '\r\n'));
  assert.equal(json.length, 2);
}

// --- extra unknown fields are ignored ---
{
  const r = rec({ surprise_field: 'x', nested: { a: 1 } });
  const { json } = runBuild(jsonl([r]));
  assert.equal(json[0].surprise_field, undefined);
  assert.equal(json[0].nested, undefined);
}

console.log('build-data.test.mjs: all assertions passed');
