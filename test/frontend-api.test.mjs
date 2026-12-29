import assert from 'node:assert/strict';
import {
  ApiError,
  absoluteUrl,
  buildQueryString,
  createApi,
  documentUrl,
  documentsUrl,
  fulltextUrl,
  normalizeDiscovery,
  normalizeDocument,
  normalizeListResponse,
  normalizeSearchResponse,
  parseErrorPayload,
  pdfHref,
  probeMcp,
  searchUrl,
} from '../src/api.js';

// --- URL builders ---
assert.equal(
  searchUrl({ q: 'teacher education', year: 2017, limit: 5 }),
  '/api/v1/search?dataset=cmo&q=teacher+education&year=2017&limit=5',
);
assert.equal(searchUrl({ q: 'scholarship', year: '', category: null }), '/api/v1/search?dataset=cmo&q=scholarship');
assert.equal(
  documentsUrl({ category: 'curriculum_program', limit: 10, offset: 20 }),
  '/api/v1/documents?category=curriculum_program&limit=10&offset=20',
);
assert.equal(documentsUrl({ offset: 0 }), '/api/v1/documents?offset=0');
assert.equal(documentUrl('a/b c'), '/api/v1/documents/a%2Fb%20c');
assert.equal(buildQueryString({ a: 1, b: '', c: null }), '?a=1');
assert.equal(absoluteUrl('/cmo/2026/x.pdf', 'https://example.test/'), 'https://example.test/cmo/2026/x.pdf');
assert.equal(absoluteUrl('https://legacy.ched.gov.ph/x.pdf', 'https://example.test'), 'https://legacy.ched.gov.ph/x.pdf');

// --- normalization ---
const rawDoc = {
  id: 'doc-1',
  cmo_reference: 'CMO No. 74, Series of 2017',
  cmo_no: '74',
  year: 2017,
  title: 'BEEd',
  category: 'curriculum_program',
  source_url: 'https://legacy.ched.gov.ph/upload/cmo-74.pdf',
  url: '/api/v1/documents/doc-1',
};
const withoutPdf = normalizeDocument(rawDoc, { origin: 'https://example.test' });
assert.equal(withoutPdf.pdfHref, 'https://legacy.ched.gov.ph/upload/cmo-74.pdf', 'pdf falls back to source_url');
assert.equal(withoutPdf.pdfAbsoluteUrl, 'https://legacy.ched.gov.ph/upload/cmo-74.pdf');
assert.equal(withoutPdf.year, 2017);
assert.equal(withoutPdf.score, null);
assert.equal(withoutPdf.fulltextUrl, '/api/fulltext/cmo/doc-1');
assert.equal(pdfHref(rawDoc), 'https://legacy.ched.gov.ph/upload/cmo-74.pdf');

const withPdf = normalizeDocument(
  { ...rawDoc, pdf_url: '/cmo/2017/cmo-74.pdf', snippet: 'snippet', score: 0.9 },
  { origin: 'https://example.test' },
);
assert.equal(withPdf.pdfHref, '/cmo/2017/cmo-74.pdf', 'pdf_url wins when present');
assert.equal(withPdf.pdfAbsoluteUrl, 'https://example.test/cmo/2017/cmo-74.pdf');
assert.equal(withPdf.score, 0.9);
assert.equal(withPdf.snippet, 'snippet');
assert.equal(normalizeDocument(null), null);
assert.equal(normalizeDocument({ title: 'no id' }), null);
assert.equal(fulltextUrl({ id: 'x' }), '/api/fulltext/cmo/x');
assert.equal(fulltextUrl({ id: 'x', fulltext_url: '/custom/ft/x' }), '/custom/ft/x');

const discovery = normalizeDiscovery({
  datasets: ['cmo'],
  dataset_details: {
    cmo: {
      name: 'CHED Memorandum Orders',
      records: 969,
      years: { min: 2000, max: 2026 },
      categories: ['curriculum_program', 'administrative_governance'],
      updated_at: '2026-12-25T02:01:50.937Z',
    },
  },
  limits: { results_per_request: 10, query_characters: 500, list_results_per_request: 100 },
  endpoints: { search: '/api/v1/search' },
  notice: 'notice text',
});
assert.equal(discovery.records, 969);
assert.deepEqual(discovery.years, { min: 2000, max: 2026 });
assert.equal(discovery.categories.length, 2);
assert.equal(discovery.limits.searchResults, 10);
assert.equal(discovery.limits.listResults, 100);
assert.equal(discovery.updatedAt, '2026-12-25T02:01:50.937Z');
assert.equal(discovery.notice, 'notice text');
assert.equal(normalizeDiscovery({}).records, 0);
assert.deepEqual(normalizeDiscovery({ dataset_details: { cmo: { years: { min: null, max: null } } } }).years, { min: null, max: null });

const search = normalizeSearchResponse({
  items: [rawDoc],
  meta: { query: 'teacher', limit: 5, count: 1, matching: 'any', year: 2017, category: null },
  notice: 'n',
});
assert.equal(search.items.length, 1);
assert.equal(search.meta.matching, 'any');
assert.equal(search.meta.count, 1);
assert.equal(search.meta.year, 2017);
assert.equal(normalizeSearchResponse({ items: [] }).meta.matching, 'all');

const list = normalizeListResponse({
  items: [rawDoc],
  meta: { limit: 8, offset: 16, count: 1, total: 999 },
});
assert.equal(list.meta.total, 999);
assert.equal(list.meta.offset, 16);
assert.equal(list.meta.limit, 8);
assert.equal(normalizeListResponse({}).meta.total, 0);

// --- error parsing ---
const err = parseErrorPayload(400, { error: { code: 'invalid_query', message: 'q is required' } });
assert.ok(err instanceof ApiError);
assert.equal(err.status, 400);
assert.equal(err.code, 'invalid_query');
assert.equal(err.message, 'q is required');
assert.equal(parseErrorPayload(404, null).code, 'http_error');

// --- client boundary with fake fetch ---
function makeFetcher(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const handler = routes[url];
    if (!handler) throw new TypeError(`unexpected fetch ${url}`);
    if (handler instanceof Error) throw handler;
    const { status = 200, body } = handler;
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
      headers: new Headers(handler.headers || { 'content-type': 'application/json' }),
    };
  };
  return { fetchImpl, calls };
}

{
  const { fetchImpl, calls } = makeFetcher({
    'https://api.test/api/v1': { body: { dataset_details: { cmo: { records: 3 } } } },
    'https://api.test/api/v1/search?dataset=cmo&q=cmo&limit=5': {
      body: { items: [rawDoc], meta: { count: 1, matching: 'all' } },
    },
    'https://api.test/api/v1/documents?limit=2': { body: { items: [rawDoc], meta: { total: 3, count: 1 } } },
    'https://api.test/api/v1/documents/doc-1': {
      body: { ...rawDoc, fulltext_url: '/api/fulltext/cmo/doc-1', text_length: 42, markdown: '# Hi' },
    },
    'https://api.test/api/fulltext/cmo/doc-1': { body: { text: 'plain text', source_url: rawDoc.source_url } },
    'https://api.test/api/v1/search?dataset=cmo&q=x': {
      status: 400,
      body: { error: { code: 'invalid_query', message: 'q must contain at least one searchable word.' } },
    },
  });
  const api = createApi({ fetchImpl, origin: 'https://api.test' });
  const d = await api.discovery();
  assert.equal(d.records, 3);
  const s = await api.search({ q: 'cmo', limit: 5 });
  assert.equal(s.items[0].id, 'doc-1');
  const l = await api.listDocuments({ limit: 2 });
  assert.equal(l.meta.total, 3);
  const doc = await api.getDocument('doc-1');
  assert.equal(doc.textLength, 42);
  assert.equal(doc.markdown, '# Hi');
  const ft = await api.getFulltext(doc);
  assert.equal(ft.text, 'plain text');
  await assert.rejects(
    () => api.search({ q: 'x' }),
    (e) => e instanceof ApiError && e.code === 'invalid_query' && e.status === 400,
  );
  assert.ok(calls.every((call) => call.init.method === 'GET'));
}

{
  const { fetchImpl } = makeFetcher({});
  const api = createApi({ fetchImpl, origin: 'https://api.test' });
  await assert.rejects(
    () => api.discovery(),
    (e) => e instanceof ApiError && e.code === 'network_error' && e.status === 0,
  );
}

// --- MCP probe: HTML fallback is not "enabled" ---
{
  const htmlFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/html' }),
    text: async () => '<!doctype html><html></html>',
  });
  const probe = await probeMcp({ fetchImpl: htmlFetch, origin: 'https://api.test' });
  assert.equal(probe.enabled, false);
  assert.equal(probe.reachable, true);

  const jsonRpcFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify({ jsonrpc: '2.0', result: { serverInfo: { name: 'ched' } } }),
  });
  assert.equal((await probeMcp({ fetchImpl: jsonRpcFetch, origin: 'https://api.test' })).enabled, true);

  const deadFetch = async () => {
    throw new TypeError('down');
  };
  const dead = await probeMcp({ fetchImpl: deadFetch, origin: 'https://api.test' });
  assert.equal(dead.enabled, false);
  assert.equal(dead.reachable, false);
}

console.log('frontend-api.test.mjs: all assertions passed');
