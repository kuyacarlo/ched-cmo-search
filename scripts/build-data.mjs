#!/usr/bin/env node
// Reads data/cmo_index.jsonl (vendored from github.com/kuyacarlo/ched-cmo-data)
// and writes public/data/cmo.json — a compact array consumed by the client.
// Run automatically via `prebuild`/`predev` npm scripts.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cmoIdFor } from '../backend/src/ids.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'data', 'cmo_index.jsonl');
const outDir = join(root, 'public', 'data');
const out = join(outDir, 'cmo.json');

function pdfPathFor(year, sourceUrl) {
  try {
    const segment = new URL(sourceUrl).pathname.split('/').pop() || '';
    const filename = decodeURIComponent(segment);
    if (!filename.toLowerCase().endsWith('.pdf')) return null;
    return `/cmo/${year}/${encodeURIComponent(filename)}`;
  } catch {
    return null;
  }
}

const raw = readFileSync(src, 'utf8');
const records = [];
const problems = [];
let lineNo = 0;
for (const line of raw.split('\n')) {
  const t = line.trim();
  if (!t) continue;
  lineNo++;
  let r;
  try {
    r = JSON.parse(t);
  } catch (err) {
    problems.push(`line ${lineNo}: invalid JSON (${err.message})`);
    continue;
  }
  // Required fields for the client to render/search safely.
  const missing = ['year', 'cmo_no', 'cmo_reference', 'title', 'category', 'url']
    .filter((k) => r[k] === undefined || r[k] === null || r[k] === '');
  if (missing.length) {
    problems.push(`line ${lineNo}: missing ${missing.join(', ')}`);
    continue;
  }
  if (typeof r.year !== 'number' || r.year < 1900 || r.year > 2100) {
    problems.push(`line ${lineNo}: implausible year ${JSON.stringify(r.year)}`);
    continue;
  }
  if (typeof r.url !== 'string' || !r.url.startsWith('http')) {
    problems.push(`line ${lineNo}: bad url ${JSON.stringify(r.url)}`);
    continue;
  }
  const pdf = pdfPathFor(r.year, r.url);
  if (!pdf) problems.push(`line ${lineNo}: cannot derive mirror PDF path from ${r.url}`);
  records.push({
    id: cmoIdFor(r.url),
    y: r.year,
    no: r.cmo_no,
    ref: r.cmo_reference,
    title: r.title,
    cat: r.category,
    url: r.url,
    pdf,
    size: r.file_size_bytes,
    pages: r.page_count,
    ocr: !!r.is_ocr_needed,
    bad: !!r.is_corrupted,
    st: r.status,
    // Precomputed lowercase haystack for full-text search.
    hay: [r.cmo_reference, r.title, r.category, String(r.year)]
      .join(' ')
      .toLowerCase(),
  });
}

if (problems.length) {
  for (const p of problems.slice(0, 20)) console.warn(`  ! ${p}`);
  if (problems.length > 20) console.warn(`  ! …and ${problems.length - 20} more`);
  console.warn(`${problems.length} malformed row(s) skipped.`);
}

// Deduplicate/sanity: report stats, fail loudly on empty input.
if (records.length === 0) {
  console.error('cmo_index.jsonl produced 0 records — aborting.');
  process.exit(1);
}
const years = records.map((r) => r.y);
console.log(
  `cmo.json: ${records.length} records, years ${Math.min(...years)}–${Math.max(...years)}`,
);

mkdirSync(outDir, { recursive: true });
writeFileSync(out, JSON.stringify(records));
