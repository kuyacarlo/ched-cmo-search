// Pure search/filter logic — shared by the browser app and node tests.
// No DOM access here so it can run under `node --test`-style scripts.

export const CATEGORIES = {
  administrative_governance: 'Administrative & Governance',
  curriculum_program: 'Curriculum — Program',
  curriculum_college: 'Curriculum — College',
  scholarship_student_services: 'Scholarship & Student Services',
  faculty_development: 'Faculty Development',
  research_journals: 'Research & Journals',
};

export function categoryLabel(cat) {
  return CATEGORIES[cat] || cat || 'Uncategorized';
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'for', 'and', 'or', 'to', 'by', 'with',
  'series', 'cmo', 'no', 'memorandum', 'order', 'orders',
]);

export function tokenize(q) {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

// Lazily-built per-record word sets for prefix/fuzzy matching.
// Records are stable objects parsed once, so a WeakMap is safe.
const wordCache = new WeakMap();
function recordWords(record) {
  let words = wordCache.get(record);
  if (!words) {
    words = new Set();
    const text = `${record.title || ''} ${record.ref || ''}`.toLowerCase();
    for (const w of text.split(/[^a-z0-9ñ]+/)) {
      if (w.length >= 3) words.add(w);
    }
    wordCache.set(record, words);
  }
  return words;
}

// Bounded Levenshtein: returns early once distance exceeds max.
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > max) return max + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

// Does any title/ref word fuzzy-match the token? Only for tokens long
// enough that a 1-edit typo is meaningful; same first letter keeps cost low.
function fuzzyWordMatch(record, token) {
  if (token.length < 5) return false;
  const maxDist = token.length >= 8 ? 2 : 1;
  for (const w of recordWords(record)) {
    if (w[0] !== token[0]) continue;
    if (Math.abs(w.length - token.length) > maxDist) continue;
    if (editDistance(token, w, maxDist) <= maxDist) return true;
  }
  return false;
}

function wordPrefixMatch(record, token) {
  for (const w of recordWords(record)) {
    if (w.length > token.length && w.startsWith(token)) return true;
  }
  return false;
}

// Score a record against query tokens. Returns 0 when no match.
// Exact substring hits on title weigh most; prefix and typo-tolerant
// matches count weaker; ref/cat/year add a little.
export function score(record, query) {
  const tokens = tokenize(query);
  if (tokens.length === 0) return 1; // empty query matches everything
  const title = (record.title || '').toLowerCase();
  const ref = (record.ref || '').toLowerCase();
  const cat = (record.cat || '').toLowerCase();
  const year = String(record.y);
  let score = 0;
  for (const t of tokens) {
    let hit = 0;
    if (title.includes(t)) hit += title.startsWith(t) ? 8 : 4;
    else if (wordPrefixMatch(record, t)) hit += 3;
    else if (fuzzyWordMatch(record, t)) hit += 2;
    if (ref.includes(t)) hit += 2;
    if (cat.includes(t)) hit += 1;
    if (year === t) hit += 1;
    if (hit === 0) return 0; // every token must match somewhere
    score += hit;
  }
  // Phrase bonus: the whole query appearing verbatim in title.
  const phrase = query.trim().toLowerCase();
  if (phrase && title.includes(phrase)) score += 10;
  return score;
}

// Apply filters + ranking. filters: { q, minYear, maxYear, cats:Set|null, status }
export function search(records, filters = {}) {
  const { q = '', minYear = -Infinity, maxYear = Infinity, cats = null } = filters;
  const out = [];
  for (const r of records) {
    if (r.y < minYear || r.y > maxYear) continue;
    if (cats && cats.size > 0 && !cats.has(r.cat)) continue;
    const s = score(r, q);
    if (s > 0) out.push({ record: r, score: s });
  }
  out.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    // ties: newer first, then CMO number descending within year
    if (b.record.y !== a.record.y) return b.record.y - a.record.y;
    return String(b.record.no).localeCompare(String(a.record.no), undefined, {
      numeric: true,
    });
  });
  return out;
}

// Facet counts for the filter UI. Each facet ignores its own dimension so
// counts stay meaningful while the user toggles selections:
//   cats  — counts per category under q + year range (cat filter ignored)
//   years — counts per year under q + cat filter (year range ignored)
export function facets(records, filters = {}) {
  const { q = '', minYear = -Infinity, maxYear = Infinity, cats = null } = filters;
  const catCounts = {};
  const yearCounts = {};
  for (const r of records) {
    // cat facet: respect q + years only
    if (r.y >= minYear && r.y <= maxYear && score(r, q) > 0) {
      catCounts[r.cat] = (catCounts[r.cat] || 0) + 1;
    }
    // year facet: respect q + cats only
    if ((!cats || cats.size === 0 || cats.has(r.cat)) && score(r, q) > 0) {
      yearCounts[r.y] = (yearCounts[r.y] || 0) + 1;
    }
  }
  return { cats: catCounts, years: yearCounts };
}

export function yearRange(records) {
  let min = Infinity;
  let max = -Infinity;
  for (const r of records) {
    if (r.y < min) min = r.y;
    if (r.y > max) max = r.y;
  }
  return [min, max];
}
