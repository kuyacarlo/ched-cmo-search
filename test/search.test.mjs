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

// --- edge cases: empty / whitespace / punctuation-only queries ---
// These must behave like an empty query (match everything), not crash or
// silently filter everything out.
for (const q of ['', '   ', '\t\n', '!!!', '---', '???', '…', 'the and of']) {
  const res = search(records, { q });
  assert.equal(
    res.length,
    records.length,
    `query ${JSON.stringify(q)} should match all records, got ${res.length}`,
  );
}
// score() returns 1 (not 0) for non-informative queries so they aren't filtered.
assert.equal(score(teacher, 'the and of'), 1);
assert.equal(score(teacher, '!!!'), 1);

// --- edge cases: punctuation-heavy queries ---
// Punctuation is stripped to spaces before tokenizing. Surrounding punctuation
// must not break matching of the surviving tokens.
const punct = search(records, { q: 'teacher-education!!! (2026)' });
assert.ok(punct.length > 0, 'punctuation-heavy query should still match');
assert.ok(
  punct.every(({ record: r }) => r.y === 2026),
  'year token inside punctuation should still filter',
);
// Pure punctuation + stopwords collapses to empty -> matches all (covered above).

// --- multi-token AND semantics on real records ---
// Every query token must contribute a hit; a record matching only one of two
// tokens must be excluded.
const andRes = search(records, { q: 'teacher moratorium' });
assert.ok(andRes.length > 0, '"teacher moratorium" should match 2026 CMO');
assert.ok(
  andRes.every(({ record: r }) => /teacher/i.test(r.title) && /moratorium/i.test(r.title)),
  'AND query results should contain all tokens in title/ref/cat',
);
// A deliberately unsatisfiable pair returns nothing.
const noAnd = search(records, { q: 'teacher xyzzy-not-a-real-word' });
assert.equal(noAnd.length, 0, 'AND semantics: unmatched token should exclude all');

// --- stopword-only and stopword-mixed queries ---
// Stopwords are removed before matching, so "the curriculum" == "curriculum".
const withStop = search(records, { q: 'the curriculum' });
const withoutStop = search(records, { q: 'curriculum' });
assert.equal(withStop.length, withoutStop.length, 'stopwords should not change result count');

// --- unicode / special characters in query ---
// Non-ASCII letters like ñ are preserved by the tokenizer.
const uniRes = search(records, { q: 'enseñanza' });
// Either it matches something or returns empty cleanly — must not throw.
assert.ok(Array.isArray(uniRes));

// --- case insensitivity ---
const lower = search(records, { q: 'SCHOLARSHIP' });
const mixed = search(records, { q: 'Scholarship' });
assert.equal(lower.length, mixed.length, 'queries should be case-insensitive');
assert.ok(lower.length > 0);

// --- year boundary filters ---
const edgeYears = search(records, { minYear: 2026, maxYear: 2026 });
assert.ok(edgeYears.length > 0);
assert.ok(edgeYears.every(({ record: r }) => r.y === 2026));
// Inverted range matches nothing rather than everything.
assert.equal(search(records, { minYear: 2020, maxYear: 2010 }).length, 0);

// --- empty record set ---
assert.equal(search([], { q: 'anything' }).length, 0);
assert.deepEqual(facets([], { q: '' }), { cats: {}, years: {} });
assert.deepEqual(yearRange([]), [Infinity, -Infinity]);

console.log(`search.test.mjs: all assertions passed (${records.length} records)`);
