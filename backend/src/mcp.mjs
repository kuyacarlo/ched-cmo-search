// Stateless MCP (Model Context Protocol) server exposed as JSON-RPC 2.0 over
// Streamable HTTP at POST /mcp. Runs inside createApiApp so the Node server
// and the Cloudflare Worker share the same routing and tools.
import { ApiError } from './errors.mjs';
import { LIST_LIMITS, SEARCH_LIMITS, parseSearchParams } from './cmo.mjs';

export const MCP_PATH = '/mcp';
export const MCP_SERVER_NAME = 'ched-cmo-search';
export const MCP_SERVER_VERSION = '1.0.0';
export const DEFAULT_PROTOCOL_VERSION = '2025-06-18';

export const NOTICE_CMO =
  'Unofficial CHED CMO index; OCR/scores may have errors. Verify against source_url.';

export const GET_CMO_DEFAULT_MAX_CHARS = 4000;
export const GET_CMO_MAX_CHARS = 50000;
const SEARCH_SNIPPET_MAX_CHARS = 180;

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2024-11-05',
  '2025-03-26',
  '2025-06-18',
  '2025-11-25',
]);

const textEncoder = new TextEncoder();

function byteLength(text) {
  return textEncoder.encode(text).length;
}

export function pdfPathFor(sourceUrl, year) {
  try {
    const segment = new URL(sourceUrl).pathname.split('/').pop() || '';
    const filename = decodeURIComponent(segment);
    if (!filename.toLowerCase().endsWith('.pdf')) return null;
    return `/cmo/${year}/${encodeURIComponent(filename)}`;
  } catch {
    return null;
  }
}

function truncateSnippet(text) {
  if (typeof text !== 'string' || text.length <= SEARCH_SNIPPET_MAX_CHARS) return text;
  return `${text.slice(0, SEARCH_SNIPPET_MAX_CHARS - 1).trimEnd()}…`;
}

function documentExample(row) {
  return {
    id: row.id,
    cmo_reference: row.cmo_reference,
    year: row.year,
    title: row.title,
  };
}

function searchItem(row) {
  return {
    id: row.id,
    score: row.score,
    cmo_reference: row.cmo_reference,
    year: row.year,
    title: row.title,
    category: row.category,
    snippet: truncateSnippet(row.snippet),
    source_url: row.source_url,
    pdf_url: pdfPathFor(row.source_url, row.year),
    url: `/api/v1/documents/${row.id}`,
  };
}

function baseHeaders() {
  const headers = new Headers();
  headers.set('access-control-allow-origin', '*');
  headers.set('x-content-type-options', 'nosniff');
  return headers;
}

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  const payload = JSON.stringify(body);
  const responseHeaders = baseHeaders();
  responseHeaders.set('content-type', 'application/json; charset=utf-8');
  responseHeaders.set('content-length', String(byteLength(payload)));
  responseHeaders.set('cache-control', 'no-store');
  for (const [key, value] of Object.entries(headers)) responseHeaders.set(key, String(value));
  return new Response(payload, { status, headers: responseHeaders });
}

function emptyResponse(status, headers = {}) {
  const responseHeaders = baseHeaders();
  responseHeaders.set('cache-control', 'no-store');
  responseHeaders.set('content-length', '0');
  for (const [key, value] of Object.entries(headers)) responseHeaders.set(key, String(value));
  return new Response(null, { status, headers: responseHeaders });
}

function jsonRpcResult(id, result) {
  return jsonResponse({ jsonrpc: '2.0', id, result });
}

function jsonRpcError(id, code, message, status = 200) {
  return jsonResponse({ jsonrpc: '2.0', id, error: { code, message } }, { status });
}

function toolResult(payload) {
  // Single compact JSON encoding avoids duplicating the full payload in both
  // content[0].text and structuredContent.
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
  };
}

function toolError(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

function invalidParams(message) {
  return new RpcError(-32602, message);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function checkAllowedArgs(args, allowed) {
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) {
      throw invalidParams(`Unknown argument "${key}".`);
    }
  }
}

function normalizeReference(value) {
  return String(value).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function buildToolDefinitions(corpus) {
  const info = corpus.info;
  const categorySchema = {
    type: 'string',
    enum: [...info.categories],
    description: 'Category slug.',
  };
  const yearSchema = {
    type: 'integer',
    minimum: info.years.min,
    maximum: info.years.max,
    description: `Year (${info.years.min}-${info.years.max}).`,
  };
  const limitSchema = {
    type: 'integer',
    minimum: 1,
    maximum: SEARCH_LIMITS.maxResults,
    default: SEARCH_LIMITS.defaultResults,
    description: `Max results (1-${SEARCH_LIMITS.maxResults}).`,
  };
  const searchSchema = {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        minLength: SEARCH_LIMITS.minQueryChars,
        maxLength: SEARCH_LIMITS.maxQueryChars,
        description: 'Keywords.',
      },
      year: yearSchema,
      category: categorySchema,
      limit: limitSchema,
    },
    required: ['query'],
    additionalProperties: false,
  };

  async function runSearch(args) {
    checkAllowedArgs(args, new Set(['query', 'year', 'category', 'limit']));
    if (typeof args.query !== 'string') throw invalidParams('query must be a string.');
    if (args.year !== undefined && !Number.isInteger(args.year)) {
      throw invalidParams('year must be an integer.');
    }
    if (args.category !== undefined && typeof args.category !== 'string') {
      throw invalidParams('category must be a string.');
    }
    if (args.limit !== undefined && !Number.isInteger(args.limit)) {
      throw invalidParams('limit must be an integer.');
    }

    const searchParams = new URLSearchParams();
    searchParams.set('dataset', 'cmo');
    searchParams.set('q', args.query);
    if (args.year !== undefined) searchParams.set('year', String(args.year));
    if (args.category !== undefined) searchParams.set('category', args.category);
    if (args.limit !== undefined) searchParams.set('limit', String(args.limit));

    let params;
    try {
      params = parseSearchParams(searchParams, info);
    } catch (err) {
      if (err instanceof ApiError) throw invalidParams(err.message);
      throw err;
    }

    const { results, matching } = await corpus.search(params);
    const items = results.map(searchItem);
    const meta = {
      query: params.q,
      limit: params.limit,
      count: items.length,
      matching,
    };
    if (params.year !== null) meta.year = params.year;
    if (params.category !== null) meta.category = params.category;
    return toolResult({
      items,
      meta,
      notice: NOTICE_CMO,
    });
  }

  async function findDocumentByReference(reference) {
    const normalized = normalizeReference(reference);
    if (normalized === '') return null;
    const yearMatch = /\b(19\d{2}|20\d{2})\b/.exec(reference);
    const year = yearMatch ? Number(yearMatch[0]) : null;
    if (year !== null && (year < info.years.min || year > info.years.max)) return null;

    let offset = 0;
    for (;;) {
      const { items, total } = await corpus.list({
        year,
        category: null,
        limit: LIST_LIMITS.maxResults,
        offset,
      });
      const match = items.find((item) => normalizeReference(item.cmo_reference) === normalized);
      if (match) return corpus.getDocument(match.id);
      offset += items.length;
      if (items.length === 0 || offset >= total) return null;
    }
  }

  async function runGetCmo(args) {
    checkAllowedArgs(args, new Set(['id', 'cmo_reference', 'format', 'offset', 'max_chars']));
    const hasId = args.id !== undefined;
    const hasReference = args.cmo_reference !== undefined;
    if (!hasId && !hasReference) throw invalidParams('Provide either id or cmo_reference.');
    if (hasId && (typeof args.id !== 'string' || args.id.trim() === '')) {
      throw invalidParams('id must be a non-empty string.');
    }
    if (hasReference && (typeof args.cmo_reference !== 'string' || args.cmo_reference.trim() === '')) {
      throw invalidParams('cmo_reference must be a non-empty string.');
    }
    const format = args.format ?? 'markdown';
    if (format !== 'markdown' && format !== 'text' && format !== 'meta') {
      throw invalidParams('format must be one of "markdown", "text", or "meta".');
    }
    const offset = args.offset ?? 0;
    if (!Number.isInteger(offset) || offset < 0) {
      throw invalidParams('offset must be a non-negative integer.');
    }
    const maxChars = args.max_chars ?? GET_CMO_DEFAULT_MAX_CHARS;
    if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > GET_CMO_MAX_CHARS) {
      throw invalidParams(`max_chars must be an integer from 1 through ${GET_CMO_MAX_CHARS}.`);
    }

    let row;
    try {
      if (hasId) {
        row = await corpus.getDocument(args.id.trim());
      } else {
        row = await findDocumentByReference(args.cmo_reference.trim());
        if (!row) return toolError(`No CMO found for reference "${args.cmo_reference.trim()}".`);
      }
    } catch (err) {
      if (err instanceof ApiError) return toolError(err.message);
      throw err;
    }

    const payload = {
      id: row.id,
      cmo_reference: row.cmo_reference,
      cmo_no: row.cmo_no,
      year: row.year,
      title: row.title,
      category: row.category,
      source_url: row.source_url,
      pdf_url: pdfPathFor(row.source_url, row.year),
      url: `/api/v1/documents/${row.id}`,
      fulltext_url: `/api/fulltext/cmo/${row.id}`,
      format,
      text_length: row.plain_text.length,
      notice: NOTICE_CMO,
    };

    if (format !== 'meta') {
      const fullBody = format === 'text' ? row.plain_text : row.markdown;
      const clampedOffset = Math.min(offset, fullBody.length);
      const slice = fullBody.slice(clampedOffset, clampedOffset + maxChars);
      payload.body_length = fullBody.length;
      payload.offset = clampedOffset;
      payload.returned_chars = slice.length;
      payload.truncated = clampedOffset + slice.length < fullBody.length;
      if (payload.truncated) {
        payload.next_offset = clampedOffset + slice.length;
      }
      // Return body in its own TextContent block so newlines/quotes are not
      // double-JSON-escaped inside the metadata JSON string.
      return {
        content: [
          { type: 'text', text: JSON.stringify(payload) },
          { type: 'text', text: slice },
        ],
      };
    }

    return toolResult(payload);
  }

  async function runListCategories(args) {
    checkAllowedArgs(args, new Set(['examples']));
    const exampleLimit = args.examples ?? 0;
    if (!Number.isInteger(exampleLimit) || exampleLimit < 0 || exampleLimit > 3) {
      throw invalidParams('examples must be an integer from 0 through 3.');
    }
    const categories = [];
    for (const slug of info.categories) {
      const { items, total } = await corpus.list({
        year: null,
        category: slug,
        limit: exampleLimit > 0 ? exampleLimit : 1,
        offset: 0,
      });
      const entry = { slug, count: total };
      if (exampleLimit > 0) entry.examples = items.map(documentExample);
      categories.push(entry);
    }
    return toolResult({ categories, total: categories.length, notice: NOTICE_CMO });
  }

  async function runListYears(args) {
    checkAllowedArgs(args, new Set());
    const years = [];
    let total = 0;
    for (let year = info.years.min; year <= info.years.max; year++) {
      const { total: count } = await corpus.list({ year, category: null, limit: 1, offset: 0 });
      years.push({ year, count });
      total += count;
    }
    return toolResult({ years, total, notice: NOTICE_CMO });
  }

  const tools = [
    {
      name: 'search_cmos',
      description: 'Search CMOs by keyword.',
      inputSchema: searchSchema,
      handler: runSearch,
    },
    {
      name: 'search_ocr_text',
      description: 'Search CMO OCR text (alias of search_cmos).',
      inputSchema: searchSchema,
      handler: runSearch,
    },
    {
      name: 'get_cmo',
      description: 'Fetch CMO by id/reference (default: 4K markdown slice).',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          cmo_reference: { type: 'string' },
          format: { type: 'string', enum: ['markdown', 'text', 'meta'], default: 'markdown' },
          offset: { type: 'integer', minimum: 0, default: 0 },
          max_chars: {
            type: 'integer',
            minimum: 1,
            maximum: GET_CMO_MAX_CHARS,
            default: GET_CMO_DEFAULT_MAX_CHARS,
          },
        },
        required: [],
        anyOf: [{ required: ['id'] }, { required: ['cmo_reference'] }],
        additionalProperties: false,
      },
      handler: runGetCmo,
    },
    {
      name: 'list_categories',
      description: 'List CMO category counts.',
      inputSchema: {
        type: 'object',
        properties: {
          examples: { type: 'integer', minimum: 0, maximum: 3, default: 0 },
        },
        required: [],
        additionalProperties: false,
      },
      handler: runListCategories,
    },
    {
      name: 'list_years',
      description: 'List CMO year counts.',
      inputSchema: {
        type: 'object',
        properties: {},
        required: [],
        additionalProperties: false,
      },
      handler: runListYears,
    },
  ];

  return tools;
}

export function createMcpHandler({ corpus, log = () => {} }) {
  if (!corpus) throw new TypeError('createMcpHandler requires a corpus client.');
  const tools = buildToolDefinitions(corpus);
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

  async function dispatch(message) {
    const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
    if (hasId) {
      const id = message.id;
      const idValid = id === null || typeof id === 'string' || typeof id === 'number';
      if (!idValid) {
        return jsonRpcError(null, -32600, 'Invalid Request: id must be a string, number, or null.', 400);
      }
    }
    if (message.jsonrpc !== '2.0') {
      return jsonRpcError(
        hasId ? message.id : null,
        -32600,
        'Invalid Request: jsonrpc must be "2.0".',
        400,
      );
    }
    if (typeof message.method !== 'string' || message.method.length === 0) {
      return jsonRpcError(hasId ? message.id : null, -32600, 'Invalid Request: method is required.', 400);
    }
    if (!hasId) {
      // Notifications never get a JSON-RPC response body.
      return emptyResponse(202);
    }

    const id = message.id;
    const method = message.method;
    const rawParams = message.params;
    if (rawParams !== undefined && !isPlainObject(rawParams)) {
      return jsonRpcError(id, -32602, 'Invalid params: params must be an object.');
    }
    const params = rawParams ?? {};

    try {
      if (method === 'initialize') {
        const requested = params.protocolVersion;
        const protocolVersion =
          typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.has(requested)
            ? requested
            : DEFAULT_PROTOCOL_VERSION;
        return jsonRpcResult(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
        });
      }
      if (method === 'notifications/initialized') {
        return jsonRpcResult(id, {});
      }
      if (method === 'ping') {
        return jsonRpcResult(id, {});
      }
      if (method === 'tools/list') {
        return jsonRpcResult(id, {
          tools: tools.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        });
      }
      if (method === 'tools/call') {
        if (typeof params.name !== 'string' || params.name.length === 0) {
          throw invalidParams('Invalid params: tool name is required.');
        }
        const tool = toolsByName.get(params.name);
        if (!tool) throw invalidParams(`Unknown tool: ${params.name}.`);
        const args = params.arguments ?? {};
        if (!isPlainObject(args)) throw invalidParams('Invalid params: arguments must be an object.');
        const result = await tool.handler(args);
        return jsonRpcResult(id, result);
      }
      return jsonRpcError(id, -32601, `Method not found: ${method}.`);
    } catch (err) {
      if (err instanceof RpcError) {
        return jsonRpcError(id, err.code, err.message);
      }
      if (err instanceof ApiError) {
        return jsonRpcError(id, -32602, err.message);
      }
      log(`[mcp] unexpected error in ${method}: ${err?.stack || err}`);
      return jsonRpcError(id, -32603, 'Internal error.');
    }
  }

  return async function handleMcp(request) {
    const method = (request.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      const headers = baseHeaders();
      headers.set('access-control-allow-methods', 'POST, OPTIONS');
      headers.set(
        'access-control-allow-headers',
        'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
      );
      headers.set('access-control-max-age', '86400');
      headers.set('cache-control', 'no-store');
      headers.set('content-length', '0');
      return new Response(null, { status: 204, headers });
    }

    if (method === 'GET' || method === 'HEAD') {
      const headers = baseHeaders();
      headers.set('allow', 'POST, OPTIONS');
      headers.set('cache-control', 'no-store');
      if (method === 'HEAD') {
        headers.set('content-type', 'application/json; charset=utf-8');
        return new Response(null, { status: 405, headers });
      }
      const body = JSON.stringify({
        error: {
          code: 'method_not_allowed',
          message: 'Method not allowed. Use POST for MCP JSON-RPC requests.',
        },
      });
      headers.set('content-type', 'application/json; charset=utf-8');
      headers.set('content-length', String(byteLength(body)));
      return new Response(body, { status: 405, headers });
    }

    if (method !== 'POST') {
      return jsonResponse(
        {
          error: {
            code: 'method_not_allowed',
            message: 'Method not allowed. Use POST for MCP JSON-RPC requests.',
          },
        },
        { status: 405, headers: { allow: 'POST, OPTIONS' } },
      );
    }

    let raw;
    try {
      raw = await request.text();
    } catch {
      return jsonRpcError(null, -32700, 'Parse error: could not read request body.', 400);
    }

    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return jsonRpcError(null, -32700, 'Parse error: invalid JSON.', 400);
    }

    if (Array.isArray(message)) {
      return jsonRpcError(null, -32600, 'Invalid Request: batch requests are not supported.', 400);
    }
    if (!isPlainObject(message)) {
      return jsonRpcError(null, -32600, 'Invalid Request: expected a JSON-RPC object.', 400);
    }
    return dispatch(message);
  };
}
