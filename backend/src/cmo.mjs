import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { badRequest, notFound } from './errors.mjs';

export const SEARCH_LIMITS = Object.freeze({
  maxResults: 10,
  defaultResults: 5,
  minQueryChars: 2,
  maxQueryChars: 500,
});

export const LIST_LIMITS = Object.freeze({
  maxResults: 100,
  defaultResults: 50,
});

// FTS5 bm25() weights, in documents_fts column order:
//   cmo_reference, title, plain_text
const BM25_WEIGHTS = '2.0, 6.0, 1.0';

export function tokenizeQuery(query) {
  const tokens = String(query)
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
  return [...new Set(tokens)];
}

function ftsMatchExpression(tokens, mode) {
  const quoted = tokens.map((token) => `"${token.replaceAll('"', '""')}"`);
  return quoted.join(mode === 'all' ? ' AND ' : ' OR ');
}

function snippet(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function yearValue(raw, info) {
  const { min, max } = info.years;
  const message = `year must be an integer from ${min} through ${max}.`;
  if (!/^\d{4}$/.test(raw)) throw badRequest('invalid_year', message);
  const year = Number(raw);
  if (year < min || year > max) throw badRequest('invalid_year', message);
  return year;
}

function categoryValue(raw, info) {
  if (!info.categories.includes(raw)) {
    throw badRequest('invalid_category', `category must be one of: ${info.categories.join(', ')}.`);
  }
  return raw;
}

function checkUnknown(searchParams, allowed) {
  for (const key of searchParams.keys()) {
    if (!allowed.has(key)) {
      throw badRequest('invalid_parameter', `Unknown query parameter "${key}".`);
    }
  }
}

export function parseSearchParams(searchParams, info) {
  checkUnknown(searchParams, new Set(['dataset', 'q', 'year', 'category', 'limit']));

  const dataset = searchParams.get('dataset') ?? 'cmo';
  if (dataset !== 'cmo') {
    throw badRequest('invalid_dataset', 'dataset must be "cmo".');
  }

  const q = (searchParams.get('q') ?? '').trim();
  if (q.length < SEARCH_LIMITS.minQueryChars) {
    throw badRequest(
      'invalid_query',
      `q is required and must contain at least ${SEARCH_LIMITS.minQueryChars} characters.`,
    );
  }
  if (q.length > SEARCH_LIMITS.maxQueryChars) {
    throw badRequest(
      'invalid_query',
      `q must be ${SEARCH_LIMITS.maxQueryChars} characters or fewer.`,
    );
  }
  const tokens = tokenizeQuery(q);
  if (tokens.length === 0) {
    throw badRequest('invalid_query', 'q must contain at least one searchable word.');
  }

  let year = null;
  if (searchParams.has('year')) year = yearValue(searchParams.get('year'), info);

  let category = null;
  if (searchParams.has('category')) category = categoryValue(searchParams.get('category'), info);

  let limit = SEARCH_LIMITS.defaultResults;
  if (searchParams.has('limit')) {
    const raw = searchParams.get('limit');
    const message = `limit must be an integer from 1 through ${SEARCH_LIMITS.maxResults}.`;
    if (!/^\d+$/.test(raw)) throw badRequest('invalid_limit', message);
    const value = Number(raw);
    if (value < 1 || value > SEARCH_LIMITS.maxResults) throw badRequest('invalid_limit', message);
    limit = value;
  }

  return { dataset, q, tokens, year, category, limit };
}

export function parseListParams(searchParams, info) {
  checkUnknown(searchParams, new Set(['year', 'category', 'limit', 'offset']));

  let year = null;
  if (searchParams.has('year')) year = yearValue(searchParams.get('year'), info);

  let category = null;
  if (searchParams.has('category')) category = categoryValue(searchParams.get('category'), info);

  let limit = LIST_LIMITS.defaultResults;
  if (searchParams.has('limit')) {
    const raw = searchParams.get('limit');
    const message = `limit must be an integer from 1 through ${LIST_LIMITS.maxResults}.`;
    if (!/^\d+$/.test(raw)) throw badRequest('invalid_limit', message);
    const value = Number(raw);
    if (value < 1 || value > LIST_LIMITS.maxResults) throw badRequest('invalid_limit', message);
    limit = value;
  }

  let offset = 0;
  if (searchParams.has('offset')) {
    const raw = searchParams.get('offset');
    const message = 'offset must be an integer greater than or equal to 0.';
    if (!/^\d+$/.test(raw)) throw badRequest('invalid_offset', message);
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0) throw badRequest('invalid_offset', message);
    offset = value;
  }

  return { year, category, limit, offset };
}

export function openCorpus(dbPath) {
  if (!existsSync(dbPath)) {
    throw new Error(`CMO SQLite index not found at ${dbPath}. Run \`pnpm api:index\` first.`);
  }

  const db = new DatabaseSync(dbPath, { readOnly: true });

  const meta = Object.fromEntries(
    db.prepare('SELECT key, value FROM meta').all().map((row) => [row.key, row.value]),
  );
  const info = {
    schemaVersion: Number(meta.schema_version || 0),
    builtAt: meta.built_at || null,
    documents: Number(meta.document_count || 0),
    years: { min: Number(meta.year_min), max: Number(meta.year_max) },
    categories: JSON.parse(meta.categories || '[]'),
    source: meta.source || null,
  };

  const searchStmt = db.prepare(`
    SELECT d.id, d.year, d.cmo_no, d.cmo_reference, d.title, d.category, d.source_url,
           -bm25(documents_fts, ${BM25_WEIGHTS}) AS raw_score,
           snippet(documents_fts, 2, '', '', ' … ', 24) AS snippet
    FROM documents_fts
    JOIN documents d ON d.rowid = documents_fts.rowid
    WHERE documents_fts MATCH ?
      AND (? IS NULL OR d.year = ?)
      AND (? IS NULL OR d.category = ?)
    ORDER BY raw_score DESC
    LIMIT ?
  `);

  const listStmt = db.prepare(`
    SELECT id, year, cmo_no, cmo_reference, title, category, source_url
    FROM documents
    WHERE (? IS NULL OR year = ?)
      AND (? IS NULL OR category = ?)
    ORDER BY year DESC, id ASC
    LIMIT ? OFFSET ?
  `);

  const countStmt = db.prepare(`
    SELECT COUNT(*) AS total
    FROM documents
    WHERE (? IS NULL OR year = ?)
      AND (? IS NULL OR category = ?)
  `);

  const documentStmt = db.prepare(`
    SELECT id, year, cmo_no, cmo_reference, title, category, source_url, md_path, markdown, plain_text
    FROM documents
    WHERE id = ?
  `);

  function runSearch({ tokens, year, category, limit }) {
    let rows = searchStmt.all(
      ftsMatchExpression(tokens, 'all'),
      year,
      year,
      category,
      category,
      limit,
    );
    let matching = 'all';
    if (rows.length === 0 && tokens.length > 1) {
      rows = searchStmt.all(
        ftsMatchExpression(tokens, 'any'),
        year,
        year,
        category,
        category,
        limit,
      );
      matching = 'any';
    }
    const maxScore = rows.reduce((max, row) => Math.max(max, row.raw_score), 0);
    const results = rows.map((row) => ({
      id: row.id,
      score: maxScore > 0 ? Number((row.raw_score / maxScore).toFixed(6)) : 0,
      cmo_reference: row.cmo_reference,
      cmo_no: row.cmo_no,
      year: row.year,
      title: row.title,
      category: row.category,
      snippet: snippet(row.snippet),
      source_url: row.source_url,
    }));
    return { results, matching };
  }

  function list({ year, category, limit, offset }) {
    const items = listStmt.all(year, year, category, category, limit, offset);
    const { total } = countStmt.get(year, year, category, category);
    return { items, total };
  }

  function getDocument(id) {
    const row = documentStmt.get(id);
    if (!row) throw notFound('Document not found.');
    return row;
  }

  return {
    info,
    search: runSearch,
    list,
    getDocument,
    close: () => db.close(),
  };
}
