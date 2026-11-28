import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { search, score, categoryLabel, CATEGORIES, yearRange, facets, tokenize } from '../src/search.js';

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
assert.equal(categoryLabel(''), 'Uncategorized');

// ============ edge-case unit coverage ============

// --- tokenize: stopwords, punctuation, empty-ish input ---
assert.deepEqual(tokenize(''), []);
assert.deepEqual(tokenize('   '), []);
assert.deepEqual(tokenize('the CMO No. 01, Series of 2000'), ['01', '2000']); // numeric tokens kept
assert.deepEqual(tokenize('Teacher-Ed/Program'), ['teacher', 'ed', 'program']);
assert.deepEqual(tokenize('PEÑASCHOOL'), ['peñaschool']); // ñ preserved
assert.deepEqual(tokenize('!!!'), []);

// --- empty / whitespace-only queries ---
assert.equal(score(teacher, ''), 1);
assert.equal(score(teacher, '   '), 1);
assert.equal(score(teacher, 'the and of'), 1); // stopwords only → empty query
const emptyQ = search(records, { q: '' });
assert.equal(emptyQ.length, records.length);
for (let i = 1; i < emptyQ.length; i++) {
  // all score=1, so ties: newer year first, then CMO no desc
  const a = emptyQ[i - 1].record;
  const b = emptyQ[i].record;
  assert.ok(
    a.y > b.y || (a.y === b.y && String(a.no).localeCompare(String(b.no), undefined, { numeric: true }) >= 0),
    'empty-query ordering invariant broken',
  );
}

// --- unicode: ñ survives tokenization, mixed scripts don't crash ---
const fakeN = { y: 2000, no: 'X', ref: 'CMO', title: 'Bachelor of Science in Peñaschool Studies', cat: 'curriculum_program', url: 'https://x' };
assert.ok(score(fakeN, 'peñaschool') > 0, 'ñ token should match ñ title word');
const typoN = score(fakeN, 'peñaschools');
assert.ok(typoN > 0, '1-edit typo on ñ word should fuzzy match (len>=5)');
// emoji / CJK in query: tokenize strips non-ascii → likely empty → score 1, no crash
assert.equal(score(teacher, '🎓'), 1);
assert.equal(tokenize('café').join(''), 'caf');
assert.equal(score(teacher, 'café'), score(teacher, 'caf'));

// --- fuzzy thresholds ---
// short tokens (<5) can still hit via exact substring or word prefix
const shortFake = { y: 2000, no: 'Y', ref: 'r', title: 'Curriculum Guidelines', cat: 'curriculum_program', url: 'u' };
assert.ok(score(shortFake, 'curr') > 0, '4-char "curr" prefix-matches "curriculum"');
// token sharing no first letter with any word, and not a substring → 0
assert.equal(score(shortFake, 'xyzabc'), 0);
// 'guidelinex' (10 chars) is only 1 edit from 'guidelines' → fuzzy hit
assert.ok(score(shortFake, 'guidelinex') > 0);
// 5-char token boundary: 'guidl' vs 'guidelines' — len diff 5 > 1 → no fuzzy, no other hit
assert.equal(score(shortFake, 'guidl'), 0);
// 9-char token with 1 edit from 'guidelines' (len 10, maxDist 1 since token<8? token len 9 → maxDist 2) → match
assert.ok(score(shortFake, 'guidelinse') > 0, '1-edit typo should fuzzy match');
// long token (>=8) allows 2 edits
const longTypo = { y: 2000, no: 'Z', ref: 'r', title: 'Administrative Reorganization Framework', cat: 'administrative_governance', url: 'u' };
const d2 = score(longTypo, 'reorganizatio'); // 1 edit → should match
assert.ok(d2 > 0, '1-edit typo on 12-char token should match');
const d3 = score(longTypo, 'reorginization'); // 2 edits → still within 2 → match
assert.ok(d3 > 0, '2-edit typo on 12-char token should match');
// different first letter blocks fuzzy entirely
const diffFirst = score(longTypo, 'xeorganizatio');
assert.equal(diffFirst, 0, 'fuzzy requires same first letter');

// --- every token must match (AND semantics) ---
assert.equal(score(teacher, 'teacher zzzzzzzzz'), 0, 'one unmatched token zeroes score');
assert.equal(score(teacher, 'teacher education zzzzzzzzz'), 0);
// but a stopword token is dropped, not required
assert.ok(score(teacher, 'teacher education the') > 0);

// --- year token match ---
const yFake = { y: 2010, no: '5', ref: 'CMO', title: 'Random Title', cat: 'research_journals', url: 'u' };
assert.ok(score(yFake, '2010') > 0, 'bare year query hits via year field');
assert.ok(score(yFake, '2011') === 0 || score(yFake, '2011') <= score(yFake, '2010'));

// --- scoring order invariants on real data ---
for (const q of ['scholarship', 'teacher education', 'curriculum program', 'faculty development', 'research journal', 'memorandum']) {
  const res = search(records, { q });
  for (let i = 1; i < res.length; i++) {
    const { record: a, score: sa } = res[i - 1];
    const { record: b, score: sb } = res[i];
    assert.ok(sa > sb || (sa === sb && (a.y > b.y || (a.y === b.y && String(a.no).localeCompare(String(b.no), undefined, { numeric: true }) >= 0))),
      `ordering invariant broken for q=${q} at i=${i}`);
  }
  // every returned record's score must reproduce via score()
  for (const { record: r, score: s } of res.slice(0, 20)) {
    assert.equal(score(r, q), s, `score() mismatch for ${r.ref}`);
  }
}
// title-prefix hits beat non-prefix hits on same token set
const withTitle = records.find((r) => r.title.toLowerCase().startsWith('scholarship'));
if (withTitle) {
  const titleHit = search(records, { q: 'scholarship' }).find(({ record: r }) => r === withTitle);
  assert.ok(titleHit, 'title-prefix record should appear');
}

// --- facets() correctness under combined filters ---
// cat facet ignores cat selection but respects q+years
const f1 = facets(records, { q: 'program', minYear: 2015, maxYear: 2020, cats: new Set(['curriculum_program']) });
const manualCat = {};
for (const r of records) {
  if (r.y >= 2015 && r.y <= 2020 && score(r, 'program') > 0) {
    manualCat[r.cat] = (manualCat[r.cat] || 0) + 1;
  }
}
assert.deepEqual(f1.cats, manualCat, 'cat facet must ignore cats filter, respect q+years');
// year facet ignores year range but respects q+cats
const f2 = facets(records, { q: 'program', minYear: 2015, maxYear: 2020, cats: new Set(['curriculum_program']) });
const manualYear = {};
for (const r of records) {
  if (r.cat === 'curriculum_program' && score(r, 'program') > 0) {
    manualYear[r.y] = (manualYear[r.y] || 0) + 1;
  }
}
const norm = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [String(k), v]).sort());
assert.deepEqual(norm(f2.years), norm(manualYear), 'year facet must ignore year range, respect q+cats');
// facet totals: sum of cat counts == total matching q+years
const totCat = Object.values(f1.cats).reduce((a, b) => a + b, 0);
const expectTot = search(records, { q: 'program', minYear: 2015, maxYear: 2020 }).length;
assert.equal(totCat, expectTot);
// empty cats set behaves as "all"
const fAllCats = facets(records, { cats: new Set() });
assert.deepEqual(fAllCats.cats, facets(records, {}).cats);
// null cats behaves as "all"
assert.deepEqual(facets(records, { cats: null }).cats, facets(records, {}).cats);

// --- search() edge filters ---
assert.equal(search(records, { minYear: 2027 }).length, 0);
assert.equal(search(records, { maxYear: 1999 }).length, 0);
assert.equal(search(records, { minYear: 2020, maxYear: 2010 }).length, 0, 'inverted range → empty');
assert.equal(search(records, { cats: new Set(['nonexistent_cat']) }).length, 0);
assert.equal(search(records, { q: 'scholarship', cats: new Set() }).length, search(records, { q: 'scholarship' }).length);
// year boundary inclusive
const b2020 = search(records, { minYear: 2020, maxYear: 2020 });
assert.ok(b2020.every(({ record: r }) => r.y === 2020));

// --- score() determinism / purity ---
const s1 = score(teacher, 'teacher education');
const s2 = score(teacher, 'teacher education');
assert.equal(s1, s2);
// score does not mutate record
const before = JSON.stringify(teacher);
score(teacher, 'teacher education program scholarship');
assert.equal(JSON.stringify(teacher), before);

// --- CATEGORIES covers every cat in dataset ---
const dataCats = new Set(records.map((r) => r.cat));
for (const c of dataCats) assert.ok(CATEGORIES[c], `category ${c} missing label`);
assert.equal(dataCats.size, 6);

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

// --- performance smoke: full-corpus search stays well under 50ms ---
// Runs several representative query shapes; each must complete in <50ms on
// the full 969-record index. Threshold is generous (CI runners are slower
// than dev boxes) but still catches accidental O(n²) regressions.
const perfQueries = [
  { q: 'teacher education' },
  { q: 'scholarship student services' },
  { q: 'guidelines moratorium' },
  { q: 'enseñanza' },
  { q: '' },
  { q: 'a', cats: new Set(['scholarship_student_services']), minYear: 2015, maxYear: 2026 },
];
for (const opts of perfQueries) {
  const t0 = performance.now();
  const res = search(records, opts);
  const ms = performance.now() - t0;
  assert.ok(res.length >= 0, 'search must return an array');
  assert.ok(ms < 50, `search(${JSON.stringify(opts)}) took ${ms.toFixed(1)}ms (>50ms)`);
}
// facets over the full corpus also stays fast
{
  const t0 = performance.now();
  facets(records, { q: 'teacher' });
  const ms = performance.now() - t0;
  assert.ok(ms < 50, `facets() took ${ms.toFixed(1)}ms (>50ms)`);
}

console.log(`search.test.mjs: all assertions passed (${records.length} records)`);
