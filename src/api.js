// API boundary: URL builders, fetch/error parsing, and response normalization.
// Pure apart from the injected `fetchImpl`, so it runs under node --test.

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message || 'Request failed.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'api_error';
    this.details = details;
  }
}

export function buildQueryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function searchUrl({ q, year, category, limit } = {}) {
  return `/api/v1/search${buildQueryString({
    dataset: 'cmo',
    q,
    year,
    category,
    limit,
  })}`;
}

export function documentsUrl({ year, category, limit, offset } = {}) {
  return `/api/v1/documents${buildQueryString({ year, category, limit, offset })}`;
}

export function documentUrl(id) {
  return `/api/v1/documents/${encodeURIComponent(id)}`;
}

export function fulltextUrl(doc) {
  if (doc?.fulltext_url) return doc.fulltext_url;
  if (doc?.id) return `/api/fulltext/cmo/${encodeURIComponent(doc.id)}`;
  return '';
}

export function absoluteUrl(href, origin = '') {
  if (!href) return '';
  if (/^https?:\/\//i.test(href)) return href;
  if (!origin) return href;
  const base = String(origin).replace(/\/+$/, '');
  return `${base}${href.startsWith('/') ? '' : '/'}${href}`;
}

export function pdfHref(doc) {
  return doc?.pdf_url || doc?.source_url || '';
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeDocument(raw, { origin = '' } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!id) return null;
  const pdfUrl = typeof raw.pdf_url === 'string' && raw.pdf_url ? raw.pdf_url : '';
  const sourceUrl = typeof raw.source_url === 'string' && raw.source_url ? raw.source_url : '';
  return {
    id,
    cmoReference: raw.cmo_reference || '',
    cmoNo: raw.cmo_no != null ? String(raw.cmo_no) : '',
    year: toFiniteNumber(raw.year),
    title: raw.title || '',
    category: raw.category || '',
    sourceUrl,
    pdfUrl,
    pdfHref: pdfUrl || sourceUrl,
    pdfAbsoluteUrl: absoluteUrl(pdfUrl || sourceUrl, origin),
    apiUrl: raw.url || documentUrl(id),
    fulltextUrl: fulltextUrl({ fulltext_url: raw.fulltext_url, id }),
    snippet: raw.snippet || '',
    score: toFiniteNumber(raw.score),
    textLength: toFiniteNumber(raw.text_length),
    markdown: typeof raw.markdown === 'string' ? raw.markdown : '',
  };
}

export function normalizeCatalogRecord(raw, { origin = '' } = {}) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const pdfUrl = typeof raw.pdf === 'string' && raw.pdf ? raw.pdf : '';
  const sourceUrl = typeof raw.url === 'string' && raw.url ? raw.url : '';
  return {
    id: raw.id,
    cmoReference: raw.ref || '',
    cmoNo: raw.no != null ? String(raw.no) : '',
    year: toFiniteNumber(raw.y),
    title: raw.title || '',
    category: raw.cat || '',
    sourceUrl,
    pdfUrl,
    pdfHref: pdfUrl || sourceUrl,
    pdfAbsoluteUrl: absoluteUrl(pdfUrl || sourceUrl, origin),
    apiUrl: documentUrl(raw.id),
    fulltextUrl: fulltextUrl({ id: raw.id }),
    snippet: '',
    score: null,
    textLength: null,
    markdown: '',
  };
}

export function normalizeDiscovery(raw) {
  const details = raw?.dataset_details?.cmo || {};
  const years = details.years || {};
  const categories = Array.isArray(details.categories) ? [...details.categories] : [];
  const limits = raw?.limits || {};
  return {
    name: raw?.name || 'CHED CMO Search Public API',
    datasetName: details.name || 'CHED Memorandum Orders',
    description: details.description || '',
    records: toFiniteNumber(details.records) ?? 0,
    years: {
      min: toFiniteNumber(years.min),
      max: toFiniteNumber(years.max),
    },
    categories,
    limits: {
      searchResults: toFiniteNumber(limits.results_per_request) ?? 10,
      queryCharacters: toFiniteNumber(limits.query_characters) ?? 500,
      listResults: toFiniteNumber(limits.list_results_per_request) ?? 100,
    },
    endpoints: raw?.endpoints || {},
    datasets: Array.isArray(raw?.datasets) ? raw.datasets : ['cmo'],
    notice: raw?.notice || '',
    updatedAt: details.updated_at || null,
  };
}

export function normalizeSearchResponse(raw, options = {}) {
  const items = Array.isArray(raw?.items)
    ? raw.items.map((item) => normalizeDocument(item, options)).filter(Boolean)
    : [];
  const meta = raw?.meta || {};
  return {
    items,
    meta: {
      query: meta.query ?? '',
      year: toFiniteNumber(meta.year),
      category: meta.category || null,
      limit: toFiniteNumber(meta.limit) ?? items.length,
      count: toFiniteNumber(meta.count) ?? items.length,
      matching: meta.matching === 'any' ? 'any' : 'all',
    },
    notice: raw?.notice || '',
  };
}

export function normalizeListResponse(raw, options = {}) {
  const items = Array.isArray(raw?.items)
    ? raw.items.map((item) => normalizeDocument(item, options)).filter(Boolean)
    : [];
  const meta = raw?.meta || {};
  return {
    items,
    meta: {
      year: toFiniteNumber(meta.year),
      category: meta.category || null,
      limit: toFiniteNumber(meta.limit) ?? items.length,
      offset: toFiniteNumber(meta.offset) ?? 0,
      count: toFiniteNumber(meta.count) ?? items.length,
      total: toFiniteNumber(meta.total) ?? items.length,
    },
    notice: raw?.notice || '',
  };
}

export function parseErrorPayload(status, payload) {
  const error = payload?.error;
  if (error && typeof error === 'object') {
    return new ApiError(
      status,
      typeof error.code === 'string' ? error.code : 'api_error',
      typeof error.message === 'string' ? error.message : `Request failed (${status}).`,
      error.details ?? null,
    );
  }
  return new ApiError(status, 'http_error', `Request failed (${status}).`);
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function createApi({ fetchImpl, origin = '' } = {}) {
  const fetcher = fetchImpl || globalThis.fetch.bind(globalThis);

  async function requestJson(url, { signal } = {}) {
    const absolute = absoluteUrl(url, origin);
    let response;
    try {
      response = await fetcher(absolute, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw new ApiError(0, 'network_error', 'Could not reach the API. Check your connection and try again.');
    }
    const payload = await readBody(response);
    if (!response.ok) throw parseErrorPayload(response.status, payload);
    if (payload === null) {
      throw new ApiError(response.status, 'invalid_response', 'The API returned an unreadable response.');
    }
    return payload;
  }

  const options = { origin };

  return {
    discovery({ signal } = {}) {
      return requestJson('/api/v1', { signal }).then(normalizeDiscovery);
    },
    async loadCatalog({ signal } = {}) {
      const raw = await requestJson('/data/cmo.json', { signal });
      if (!Array.isArray(raw)) {
        throw new ApiError(502, 'invalid_response', 'The catalog payload is invalid.');
      }
      return raw.map((record) => normalizeCatalogRecord(record, options)).filter(Boolean);
    },
    async search(params, { signal } = {}) {
      const raw = await requestJson(searchUrl(params), { signal });
      return normalizeSearchResponse(raw, options);
    },
    async listDocuments(params, { signal } = {}) {
      const raw = await requestJson(documentsUrl(params), { signal });
      return normalizeListResponse(raw, options);
    },
    async getDocument(id, { signal } = {}) {
      const raw = await requestJson(documentUrl(id), { signal });
      const doc = normalizeDocument(raw, options);
      if (!doc) throw new ApiError(502, 'invalid_response', 'The API returned an invalid document.');
      doc.notice = raw.notice || '';
      return doc;
    },
    async getFulltext(doc, { signal } = {}) {
      const url = fulltextUrl(doc);
      if (!url) throw new ApiError(400, 'missing_fulltext', 'No full-text URL is available for this record.');
      const raw = await requestJson(url, { signal });
      return {
        text: typeof raw?.text === 'string' ? raw.text : '',
        sourceUrl: raw?.source_url || doc.sourceUrl || '',
      };
    },
    async probeMcp({ signal } = {}) {
      return probeMcp({ fetchImpl: fetcher, origin, signal });
    },
  };
}

// Probe /mcp with a real MCP initialize request. Report enabled only when a
// JSON-RPC initialize result comes back, never on an SPA HTML fallback.
export async function probeMcp({ fetchImpl, origin = '', signal } = {}) {
  const fetcher = fetchImpl || globalThis.fetch.bind(globalThis);
  const url = absoluteUrl('/mcp', origin);
  let response;
  try {
    response = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'ched-cmo-web', version: '1.0.0' },
        },
      }),
      signal,
    });
  } catch {
    return { enabled: false, reachable: false, status: 0, contentType: '', detail: 'Endpoint unreachable.' };
  }
  const contentType = (response.headers?.get?.('content-type') || '').toLowerCase();
  let body = '';
  try {
    body = await response.text();
  } catch {
    body = '';
  }
  const looksLikeSse = contentType.includes('text/event-stream') && /data:\s*\{/.test(body);
  const looksLikeJsonRpc =
    contentType.includes('application/json') &&
    /"jsonrpc"\s*:\s*"2\.0"/.test(body) &&
    /"(result|serverInfo|protocolVersion)"/.test(body);
  const enabled = response.ok && (looksLikeSse || looksLikeJsonRpc);
  return {
    enabled,
    reachable: true,
    status: response.status,
    contentType,
    detail: enabled
      ? 'MCP endpoint responded.'
      : response.ok
        ? 'This deployment returns the web app for /mcp, so the MCP endpoint is not enabled.'
        : `MCP endpoint returned HTTP ${response.status}.`,
  };
}
