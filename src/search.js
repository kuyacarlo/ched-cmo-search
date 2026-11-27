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

function tokenize(q) {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

// Score a record against query tokens. Returns 0 when no match.
// Exact substring hits on title weigh most; ref/cat/year add a little.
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

export function yearRange(records) {
  let min = Infinity;
  let max = -Infinity;
  for (const r of records) {
    if (r.y < min) min = r.y;
    if (r.y > max) max = r.y;
  }
  return [min, max];
}
