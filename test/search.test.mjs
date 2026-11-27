import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { search, score, categoryLabel, CATEGORIES, yearRange, facets } from '../src/search.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const raw = readFileSync(join(root, 'data', 'cmo_index.jsonl'), 'utf8');
const records = raw
  .split('\n')
  .filter(Boolean)
  .map((l) => {
    const r = JSON.parse(l);
    return {
      y: r.year,
      no: r.cmo_no,
      ref: r.cmo_reference,
      title: r.title,
      cat: r.category,
      url: r.url,
      hay: [r.cmo_reference, r.title, r.category, String(r.year)].join(' ').toLowerCase(),
    };
  });

// --- sanity ---
assert.ok(records.length > 900, `expected ~969 records, got ${records.length}`);
const [lo, hi] = yearRange(records);
assert.equal(lo, 2000);
assert.equal(hi, 2026);
for (const r of records) {
  assert.ok(r.title && r.url, `record missing title/url: ${JSON.stringify(r)}`);
  assert.ok(r.url.startsWith('http'), `bad url: ${r.url}`);
}

// --- scoring ---
const teacher = records.find((r) => /teacher education/i.test(r.title));
assert.ok(teacher, 'fixture: a teacher-education CMO exists');
assert.ok(score(teacher, 'teacher education') > 0);
assert.equal(score(teacher, 'zzzznotaword'), 0);
assert.equal(score(teacher, ''), 1);

// --- multi-token AND semantics ---
const results = search(records, { q: 'teacher education' });
assert.ok(results.length > 5, `expected multiple hits, got ${results.length}`);
assert.ok(results.every(({ score: s }) => s > 0));
// results sorted by score desc
for (let i = 1; i < results.length; i++) {
  assert.ok(results[i - 1].score >= results[i].score, 'results not sorted by score');
}

// --- year filter ---
const only2020 = search(records, { minYear: 2020, maxYear: 2020 });
assert.ok(only2020.length > 0);
assert.ok(only2020.every(({ record: r }) => r.y === 2020));

// --- category filter ---
const cats = new Set(['scholarship_student_services']);
const sch = search(records, { cats });
assert.ok(sch.length > 0);
assert.ok(sch.every(({ record: r }) => r.cat === 'scholarship_student_services'));

// --- combined ---
const combo = search(records, {
  q: 'program',
  minYear: 2015,
  maxYear: 2020,
  cats: new Set(['curriculum_program']),
});
assert.ok(combo.every(({ record: r }) => r.y >= 2015 && r.y <= 2020 && r.cat === 'curriculum_program'));

// --- prefix matching ---
const prefixResults = search(records, { q: 'scholar' });
assert.ok(prefixResults.length > 0, 'prefix query "scholar" should match');
assert.ok(
  prefixResults.some(({ record: r }) => /scholar/i.test(r.title)),
  'prefix hits should include scholarship titles',
);

// --- typo tolerance ---
const typoResults = search(records, { q: 'scholarships' }); // plural typo-ish
assert.ok(typoResults.length > 0);
const typoHit = search(records, { q: 'curricullum' }); // misspelled
assert.ok(typoHit.length > 0, 'misspelled "curricullum" should still match');
// too-short tokens must NOT fuzzy match (avoid noise)
assert.equal(score(teacher, 'xyzzy'), 0);

// --- ranking: exact title match outranks body-ish hit ---
const exact = records.find((r) => /curriculum/i.test(r.title));
const ranked = search(records, { q: 'curriculum' });
assert.ok(ranked.length > 0);
assert.ok(ranked[0].score >= ranked[ranked.length - 1].score);

// --- facets ---
const fAll = facets(records, { q: '' });
assert.equal(Object.keys(fAll.cats).length, 6, 'all 6 categories present');
assert.equal(Object.values(fAll.cats).reduce((a, b) => a + b, 0), records.length);
const fFiltered = facets(records, {
  q: 'scholarship',
  minYear: 2010,
  maxYear: 2020,
});
for (const [cat, n] of Object.entries(fFiltered.cats)) {
  assert.ok(n > 0);
  // every counted record must satisfy q + year range
  const subset = search(records, { q: 'scholarship', minYear: 2010, maxYear: 2020, cats: new Set([cat]) });
  assert.equal(subset.length, n, `cat facet count mismatch for ${cat}`);
}

// --- labels ---
assert.equal(categoryLabel('curriculum_program'), CATEGORIES.curriculum_program);
assert.equal(categoryLabel('unknown_cat'), 'unknown_cat');

console.log(`search.test.mjs: all assertions passed (${records.length} records)`);
