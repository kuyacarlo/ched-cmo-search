// Runtime-agnostic API app: takes a standard Request and returns a Response,
// or null for non-API paths (the Node server then serves static files; the
// Worker only receives /api/* through run_worker_first).
//
// CMO routes keep the juris.ph public API shape; ODP routes keep the upstream
// ErrorResponse shape `{ success: false, error: { code, message } }`.
import { ApiError, notFound } from './errors.mjs';
import {
  LIST_LIMITS,
  SEARCH_LIMITS,
  parseListParams,
  parseSearchParams,
} from './cmo.mjs';
import { ODP_PREFIX } from './odp.mjs';
import { MCP_PATH, NOTICE_CMO, createMcpHandler, pdfPathFor } from './mcp.mjs';
import { createCurriculumEditsHandler } from './curriculum-edits.mjs';
import { createDocumentEditsHandler } from './document-edits.mjs';

export { NOTICE_CMO, pdfPathFor };

const textEncoder = new TextEncoder();

function byteLength(text) {
  return textEncoder.encode(text).length;
}

function normalizePath(pathname) {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.replace(/\/+$/, '');
  return pathname;
}

function decodePathSegment(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw notFound('Document not found.');
  }
}

function baseHeaders() {
  const headers = new Headers();
  headers.set('access-control-allow-origin', '*');
  headers.set('x-content-type-options', 'nosniff');
  return headers;
}

function jsonResponse(body, { status = 200, cacheControl = 'no-store', headers = {} } = {}) {
  const payload = JSON.stringify(body);
  const responseHeaders = baseHeaders();
  responseHeaders.set('content-type', 'application/json; charset=utf-8');
  responseHeaders.set('content-length', String(byteLength(payload)));
  responseHeaders.set('cache-control', cacheControl);
  for (const [key, value] of Object.entries(headers)) responseHeaders.set(key, String(value));
  return new Response(payload, { status, headers: responseHeaders });
}

function rawResponse(body, contentType, status, { cacheControl = 'no-store', headers = {} } = {}) {
  const responseHeaders = baseHeaders();
  responseHeaders.set('content-type', contentType);
  responseHeaders.set('content-length', String(byteLength(body)));
  responseHeaders.set('cache-control', cacheControl);
  for (const [key, value] of Object.entries(headers)) responseHeaders.set(key, String(value));
  return new Response(body, { status, headers: responseHeaders });
}

function errorBody(error, odp) {
  const body = error.toBody();
  return odp ? { success: false, error: body.error } : body;
}

function documentSummary(row) {
  return {
    id: row.id,
    cmo_reference: row.cmo_reference,
    cmo_no: row.cmo_no,
    year: row.year,
    title: row.title,
    category: row.category,
    source_url: row.source_url,
    pdf_url: pdfPathFor(row.source_url, row.year),
    url: `/api/v1/documents/${row.id}`,
  };
}

function buildDiscovery(info, odp) {
  const odpInfo = odp.discovery();
  return {
    name: 'CHED CMO Search Public API',
    version: '1',
    documentation: '/api/v1',
    authentication: 'none',
    endpoints: {
      search: '/api/v1/search?dataset=cmo&q=scholarship&year=2025&limit=5',
      documents:
        '/api/v1/documents?year=2025&category=scholarship_student_services&limit=10&offset=0',
      document: '/api/v1/documents/{id}',
      pdf: '/cmo/{year}/{filename}.pdf',
      fulltext: '/api/fulltext/cmo/{id}',
      bettergov: '/api/v1/odp',
      mcp: MCP_PATH,
    },
    datasets: ['cmo'],
    dataset_details: {
      cmo: {
        name: 'CHED Memorandum Orders',
        description:
          `CHED Memorandum Orders and Commission Orders issued from ${info.years?.min ?? 1994} through the present, with metadata and OCR/Markdown full text.`,
        records: info.documents,
        years: info.years,
        categories: info.categories,
        source: 'https://legacy.ched.gov.ph/',
        updated_at: info.builtAt,
      },
    },
    limits: {
      results_per_request: SEARCH_LIMITS.maxResults,
      query_characters: SEARCH_LIMITS.maxQueryChars,
      list_results_per_request: LIST_LIMITS.maxResults,
    },
    upstream: {
      id: 'bettergov-odp',
      name: 'BetterGov Open Data Portal',
      base: ODP_PREFIX,
      upstream: odpInfo.upstream,
      schema: odpInfo.schema,
    },
    notice: NOTICE_CMO,
  };
}

export function createApiApp({ corpus, odp, curriculumEdits = {}, documentEdits = {}, log = () => {} }) {
  if (!corpus || !odp) throw new TypeError('createApiApp requires corpus and odp clients.');
  const handleMcp = createMcpHandler({ corpus, log });
  const handleCurriculumEdits = createCurriculumEditsHandler(curriculumEdits);
  const handleDocumentEdits = createDocumentEditsHandler(documentEdits);

  return async function handleRequest(request) {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return jsonResponse(
        { error: { code: 'bad_request', message: 'Invalid request URL.' } },
        { status: 400 },
      );
    }

    const pathname = normalizePath(url.pathname);
    // /api/docs is the static fullscreen Scalar reference, not an API route;
    // returning null lets the Node server and Worker serve static assets.
    const isApiDocs = pathname === '/api/docs' || pathname.startsWith('/api/docs/');
    const isApi = !isApiDocs && (pathname === '/api' || pathname.startsWith('/api/'));
    const isOdpPath = pathname === ODP_PREFIX || pathname.startsWith(`${ODP_PREFIX}/`);
    const method = request.method || 'GET';

    if (pathname === MCP_PATH) return handleMcp(request);

    const isCurriculumEditsPath =
      pathname === '/api/v1/curricula/edits' || pathname.startsWith('/api/v1/curricula/edits/');
    const isDocumentEditsPath =
      pathname === '/api/v1/document-edits' || pathname.startsWith('/api/v1/document-edits/');

    if (method === 'OPTIONS') {
      const headers = baseHeaders();
      headers.set(
        'access-control-allow-methods',
        isCurriculumEditsPath || isDocumentEditsPath ? 'GET, HEAD, POST, DELETE, OPTIONS' : 'GET, HEAD, OPTIONS',
      );
      headers.set(
        'access-control-allow-headers',
        isCurriculumEditsPath || isDocumentEditsPath ? 'Content-Type, Authorization' : 'Content-Type',
      );
      headers.set('access-control-max-age', '86400');
      headers.set('cache-control', 'no-store');
      headers.set('content-length', '0');
      return new Response(null, { status: 204, headers });
    }

    if (isCurriculumEditsPath) {
      try {
        const result = await handleCurriculumEdits(request, pathname);
        if (result) return result;
        return jsonResponse(
          { error: { code: 'method_not_allowed', message: 'Use GET or POST for correction notes and DELETE for a specific note.' } },
          { status: 405, headers: { allow: 'GET, POST, DELETE, OPTIONS' } },
        );
      } catch (err) {
        log(`[api] curriculum edits request failed: ${err?.message || err}`);
        return jsonResponse(
          { error: { code: 'internal_error', message: 'Shared curriculum edits are temporarily unavailable.' } },
          { status: 500 },
        );
      }
    }

    if (isDocumentEditsPath) {
      try {
        const result = await handleDocumentEdits(request, pathname);
        if (result) return result;
        return jsonResponse(
          { error: { code: 'method_not_allowed', message: 'Use GET or POST for document edits and DELETE to clear an edit.' } },
          { status: 405, headers: { allow: 'GET, POST, DELETE, OPTIONS' } },
        );
      } catch (err) {
        log(`[api] document edits request failed: ${err?.message || err}`);
        return jsonResponse(
          { error: { code: 'internal_error', message: 'Shared document edits are temporarily unavailable.' } },
          { status: 500 },
        );
      }
    }

    if (method !== 'GET' && method !== 'HEAD') {
      const error = new ApiError(
        405,
        'method_not_allowed',
        'Only GET, HEAD, and OPTIONS are supported.',
        undefined,
        { allow: 'GET, HEAD, OPTIONS' },
      );
      return jsonResponse(errorBody(error, isOdpPath), {
        status: error.status,
        headers: error.headers,
      });
    }

    if (!isApi) return null;

    try {
      if (isOdpPath) {
        if (pathname === ODP_PREFIX) {
          return jsonResponse(odp.discovery(), { cacheControl: 'public, max-age=300' });
        }
        const result = await odp.request(pathname, url.searchParams);
        if (!result) throw new ApiError(404, 'NOT_FOUND', 'Route not found.');
        return rawResponse(result.body, result.contentType, result.status, {
          cacheControl: result.cache === 'BYPASS' ? 'no-store' : 'public, max-age=60',
          headers: { 'x-cache': result.cache },
        });
      }

      if (pathname === '/api/v1') {
        return jsonResponse(buildDiscovery(corpus.info, odp));
      }

      if (pathname === '/api/v1/search') {
        const params = parseSearchParams(url.searchParams, corpus.info);
        const { results, matching } = await corpus.search(params);
        const items = results.map((row) => {
          const { source_url: sourceUrl, ...rest } = row;
          return {
            ...rest,
            source_url: sourceUrl,
            pdf_url: pdfPathFor(sourceUrl, row.year),
            url: `/api/v1/documents/${row.id}`,
          };
        });
        return jsonResponse({
          items,
          meta: {
            dataset: params.dataset,
            query: params.q,
            year: params.year,
            category: params.category,
            limit: params.limit,
            count: items.length,
            matching,
          },
          notice: NOTICE_CMO,
        });
      }

      if (pathname === '/api/v1/documents') {
        const params = parseListParams(url.searchParams, corpus.info);
        const { items, total } = await corpus.list(params);
        return jsonResponse({
          items: items.map(documentSummary),
          meta: {
            dataset: 'cmo',
            year: params.year,
            category: params.category,
            limit: params.limit,
            offset: params.offset,
            count: items.length,
            total,
          },
          notice: NOTICE_CMO,
        });
      }

      const documentMatch = /^\/api\/v1\/documents\/([^/]+)$/.exec(pathname);
      if (documentMatch) {
        const id = decodePathSegment(documentMatch[1]);
        const row = await corpus.getDocument(id);
        return jsonResponse({
          ...documentSummary(row),
          fulltext_url: `/api/fulltext/cmo/${row.id}`,
          text_length: row.plain_text.length,
          markdown: row.markdown,
          notice: NOTICE_CMO,
        });
      }

      const fulltextMatch = /^(?:\/api\/v1|\/api)\/fulltext\/cmo\/([^/]+)$/.exec(pathname);
      if (fulltextMatch) {
        const id = decodePathSegment(fulltextMatch[1]);
        const row = await corpus.getDocument(id);
        return jsonResponse(
          {
            text: row.plain_text,
            source_url: row.source_url,
            pdf_url: pdfPathFor(row.source_url, row.year),
          },
          { cacheControl: 'public, max-age=86400' },
        );
      }

      throw notFound('Route not found.');
    } catch (err) {
      let apiError;
      if (err instanceof ApiError) {
        apiError = err;
      } else {
        apiError = new ApiError(500, 'internal_error', 'Internal server error.');
        log(`[api] unexpected error: ${err?.stack || err}`);
      }
      return jsonResponse(errorBody(apiError, isOdpPath), {
        status: apiError.status,
        headers: apiError.headers || {},
      });
    }
  };
}
