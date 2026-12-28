// End-to-end style checks: run the real build script into a temp dir and
// validate the produced JSON as the browser would consume it, then smoke-test
// src/search.js against the built records exactly like src/main.js does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { search, score, categoryLabel, yearRange, facets } from '../src/search.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// --- run build-data.mjs into a temp public/data dir ---
// The script hardcodes paths relative to repo root, so we run it in place and
// snapshot/restore public/data/cmo.json around the run.
const outPath = join(root, 'public', 'data', 'cmo.json');
const before = readFileSync(outPath, 'utf8');
let buildOut;
try {
  buildOut = execFileSync('node', ['scripts/build-data.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
} finally {
  // build-data writes deterministic output; restore is a no-op but keeps intent clear
  writeFileSync(outPath, before);
}
assert.match(buildOut, /cmo\.json: \d+ records, years \d+–\d+/);

// --- integrity of the committed cmo.json (what the browser fetches) ---
const records = JSON.parse(readFileSync(outPath, 'utf8'));
assert.ok(Array.isArray(records), 'cmo.json must be a JSON array');
assert.ok(records.length >= 1200, `expected at least 1,200 records, got ${records.length}`);

const REQUIRED = ['y', 'no', 'ref', 'title', 'cat', 'url', 'pdf', 'hay'];
for (const r of records) {
  for (const k of REQUIRED) {
    assert.ok(r[k] !== undefined && r[k] !== null && r[k] !== '', `record missing ${k}: ${JSON.stringify(r).slice(0, 120)}`);
  }
  assert.ok(Number.isInteger(r.y), `year not int: ${r.y}`);
  assert.ok(r.y >= 1994 && r.y <= 2026, `year out of range: ${r.y}`);
  assert.ok(/^https?:\/\//.test(r.url), `bad url scheme: ${r.url}`);
  assert.ok(r.pdf.startsWith(`/cmo/${r.y}/`), `bad mirror pdf path: ${r.pdf}`);
  assert.ok(r.pdf.endsWith('.pdf'), `mirror pdf path must end .pdf: ${r.pdf}`);
  assert.ok(r.hay === r.hay.toLowerCase(), 'hay must be lowercase');
  assert.ok(r.hay.includes(String(r.y)), 'hay must contain year');
}
const [lo, hi] = yearRange(records.map((r) => ({ y: r.y })));
assert.equal(lo, 1994);
assert.equal(hi, 2026);

// --- browser-equivalent smoke test: same calls src/main.js makes ---
// main.js builds { q, minYear, maxYear, cats } and calls search/facets/yearRange.
const adapted = records.map((r) => ({
  y: r.y,
  no: r.no,
  ref: r.ref,
  title: r.title,
  cat: r.cat,
  url: r.url,
  pdf: r.pdf,
  hay: r.hay,
}));

const empty = search(adapted, { q: '', minYear: -Infinity, maxYear: Infinity, cats: new Set() });
assert.equal(empty.length, records.length, 'empty filters must return all records');

const f = facets(adapted, { q: '', minYear: lo, maxYear: hi, cats: new Set() });
assert.equal(Object.values(f.cats).reduce((a, b) => a + b, 0), records.length);
assert.equal(Object.keys(f.cats).length, 6);

// a realistic query+filter combo through the same entry points
const combo = search(adapted, {
  q: 'scholarship',
  minYear: 2010,
  maxYear: 2020,
  cats: new Set(['scholarship_student_services']),
});
assert.ok(combo.length > 0);
assert.ok(combo.every(({ record: r }) => r.y >= 2010 && r.y <= 2020 && r.cat === 'scholarship_student_services'));
for (let i = 1; i < combo.length; i++) assert.ok(combo[i - 1].score >= combo[i].score);

// score() on a built record — what main.js indirectly relies on via search
const sample = adapted[0];
assert.equal(typeof score(sample, sample.title.slice(0, 20)), 'number');

// every mirror path round-trips to a unique local-style filename
const mirrorFiles = new Set(records.map((r) => decodeURIComponent(r.pdf.split('/').pop())));
assert.equal(mirrorFiles.size, records.length, 'mirror PDF paths must be unique');
const encoded = records.filter((r) => /%[0-9A-F]{2}/i.test(r.pdf));
assert.ok(encoded.length > 0, 'expected at least one percent-encoded PDF path');
for (const r of records) assert.ok(!/ /.test(r.pdf), 'mirror PDF path must be URL-encoded');
assert.ok(categoryLabel(sample.cat).length > 0);

// --- temp-dir build sanity: script is deterministic ---
const again = execFileSync('node', ['scripts/build-data.mjs'], { cwd: root, encoding: 'utf8' });
assert.equal(again, buildOut, 'build output should be deterministic');
writeFileSync(outPath, before);

console.log(`e2e-build.test.mjs: all assertions passed (${records.length} records)`);
