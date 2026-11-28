#!/usr/bin/env node
// Refresh the CMO index from live legacy.ched.gov.ph year listing pages.
//
// The upstream ched-cmo-data repo is archived, so this script is the
// successor ingestion path: it scrapes each year's CMO listing page for
// CMO PDF links, parses "CMO No. X, series of YYYY – Title" anchors, and
// merges new records into data/cmo_index.jsonl. Existing rows are preserved
// verbatim (they carry curated categories and file metadata).
//
// Usage:
//   node scripts/refresh-data.mjs            # current year + look back 2 years
//   node scripts/refresh-data.mjs --years 2024,2025,2026
//   node scripts/refresh-data.mjs --dry-run  # print what would change
//
// After running, regenerate the client bundle with `pnpm data` (or just run
// `pnpm dev`/`pnpm build`, which do it via pre-hooks) and update
// data/manifest.json's year_max/row_count if needed.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const jsonlPath = join(root, 'data', 'cmo_index.jsonl');
const manifestPath = join(root, 'data', 'manifest.json');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const yearsIdx = args.indexOf('--years');
const currentYear = new Date().getFullYear();
let years;
if (yearsIdx !== -1 && args[yearsIdx + 1]) {
  years = args[yearsIdx + 1].split(',').map((y) => parseInt(y.trim(), 10));
} else {
  // Default: current year plus two prior (covers the typical refresh cadence).
  years = [currentYear - 2, currentYear - 1, currentYear];
}
if (years.some((y) => !Number.isInteger(y) || y < 1990 || y > 2100)) {
  console.error('Invalid --years value. Expected comma-separated years.');
  process.exit(1);
}

// CHED year listing pages follow a fixed pattern.
const yearPage = (y) => `https://legacy.ched.gov.ph/${y}-ched-memorandum-orders/`;

// Decode the HTML entities CHED uses in link text (&#8211; etc.).
function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

// Anchor text looks like:
//   "CMO No. 22, series of 2025 – Guidelines for the Support ..."
// Capture the CMO number and the title after the dash/en-dash.
const ANCHOR_RE =
  /CMO\s*No\.?\s*([0-9A-Za-z.\-]+)\s*,?\s*(?:series\s*of\s*)?(\d{4})\s*[\u2013\u2014\-–—:]?\s*(.*)/i;

function parseAnchor(text, href) {
  const clean = decodeEntities(text).replace(/\s+/g, ' ').trim();
  const m = clean.match(ANCHOR_RE);
  if (!m) return null;
  const cmoNo = m[1].replace(/^0+(?=\d)/, ''); // "01" -> "1", keep "1-A" style
  const year = parseInt(m[2], 10);
  let title = (m[3] || '').trim();
  // Strip trailing boilerplate some titles carry.
  title = title.replace(/\s*\(.*$/, '').trim() || title;
  return { cmo_no: cmoNo, year, title, url: href };
}

// Best-effort category guess. Upstream had curated categories; scraped rows
// get a keyword guess so they land somewhere sensible, flagged status "new".
const CATEGORY_RULES = [
  [/scholarship|student|fellowship|stipend|tuition|financial assistance/i, 'scholarship_student_services'],
  [/research|journal|rd&s?|innovation|publication/i, 'research_journals'],
  [/faculty|teacher|professional development|training|workshop/i, 'faculty_development'],
  [/curriculum|program|course|syllabus|k-12|k to 12|shs|stem|medical|nursing|pharmacy|radiologic|teacher education|boracay/i, 'curriculum_program'],
  [/university|college|institution|heis|accredit| autonomy|deregulated|state university|private higher/i, 'curriculum_college'],
];
function guessCategory(title) {
  for (const [re, cat] of CATEGORY_RULES) {
    if (re.test(title)) return cat;
  }
  return 'administrative_governance';
}

async function fetchYear(year) {
  const url = yearPage(year);
  const res = await fetch(url, { headers: { 'user-agent': 'ched-cmo-search-refresh/1.0' } });
  if (!res.ok) {
    console.warn(`  ! ${year}: HTTP ${res.status} (${url})`);
    return [];
  }
  const html = await res.text();
  const found = [];
  // Match anchors whose href contains a CMO-ish PDF.
  const re = /<a[^>]*href="([^"]*\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = decodeEntities(m[1]);
    if (!/cmo/i.test(href)) continue; // skip brochure/data PDFs on the page
    const text = m[2].replace(/<[^>]+>/g, ' ');
    const parsed = parseAnchor(text, href);
    if (parsed && parsed.year === year) found.push(parsed);
    else if (parsed) {
      console.warn(`  ! ${year}: anchor year ${parsed.year} != page year; skipped`);
    }
  }
  return found;
}

function loadExisting() {
  if (!existsSync(jsonlPath)) return { rows: [], keys: new Set() };
  const rows = [];
  const keys = new Set();
  for (const line of readFileSync(jsonlPath, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const r = JSON.parse(t);
    rows.push(r);
    keys.add(`${r.year}|${String(r.cmo_no).replace(/^0+(?=\d)/, '')}`);
  }
  return { rows, keys };
}

const { rows, keys } = loadExisting();
console.log(`Existing index: ${rows.length} rows across ${years.length} target year(s): ${years.join(', ')}`);

const added = [];
for (const year of years) {
  const found = await fetchYear(year);
  const fresh = found.filter((f) => !keys.has(`${f.year}|${f.cmo_no}`));
  console.log(`  ${year}: ${found.length} CMO link(s) on page, ${fresh.length} new`);
  for (const f of fresh) {
    added.push({
      year: f.year,
      cmo_no: f.cmo_no,
      cmo_reference: `CMO No. ${f.cmo_no}, series of ${f.year}`,
      title: f.title,
      category: guessCategory(f.title),
      url: f.url,
      // Unknown until a metadata pass fills them; keep fields for schema parity.
      file_size_bytes: null,
      page_count: null,
      is_ocr_needed: true,
      is_corrupted: false,
      status: 'new',
      discovered_at: new Date().toISOString(),
    });
  }
}

if (added.length === 0) {
  console.log('No new CMOs found. Index is up to date.');
  process.exit(0);
}

console.log(`\n${added.length} new record(s):`);
for (const a of added) {
  console.log(`  + ${a.cmo_reference} — ${a.title.slice(0, 90)}`);
}

if (dryRun) {
  console.log('\n(dry run — no files written)');
  process.exit(0);
}

// Append new rows, sorted by year then numeric-ish CMO number.
const all = [...rows, ...added];
all.sort((a, b) => {
  if (a.year !== b.year) return a.year - b.year;
  return String(a.cmo_no).localeCompare(String(b.cmo_no), undefined, { numeric: true });
});
writeFileSync(jsonlPath, all.map((r) => JSON.stringify(r)).join('\n') + '\n');

// Update manifest counts.
if (existsSync(manifestPath)) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.row_count = all.length;
  const yearsAll = all.map((r) => r.year);
  manifest.year_min = Math.min(...yearsAll);
  manifest.year_max = Math.max(...yearsAll);
  manifest.refreshed_at = new Date().toISOString();
  manifest.notes = [
    ...(manifest.notes || []),
    'Refreshed via scripts/refresh-data.mjs (upstream ched-cmo-data is archived).',
  ];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
}

console.log(`\nWrote ${all.length} rows to data/cmo_index.jsonl`);
console.log('Next: run `pnpm data` (or `pnpm build`) to regenerate public/data/cmo.json, then commit.');
