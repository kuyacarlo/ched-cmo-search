#!/usr/bin/env node
// Reads data/cmo_index.jsonl (vendored from github.com/kuyacarlo/ched-cmo-data)
// and writes public/data/cmo.json — a compact array consumed by the client.
// Run automatically via `prebuild`/`predev` npm scripts.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'data', 'cmo_index.jsonl');
const outDir = join(root, 'public', 'data');
const out = join(outDir, 'cmo.json');

const raw = readFileSync(src, 'utf8');
const records = [];
for (const line of raw.split('\n')) {
  const t = line.trim();
  if (!t) continue;
  const r = JSON.parse(t);
  records.push({
    y: r.year,
    no: r.cmo_no,
    ref: r.cmo_reference,
    title: r.title,
    cat: r.category,
    url: r.url,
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
