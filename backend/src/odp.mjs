// BetterGov Open Data Portal (ODP) wrapper.
//
// Every route and query parameter is derived from the vendored OpenAPI 3.1
// document (backend/odp-openapi.json). Responses from the upstream API are
// passed through unchanged when they already match the schema; validation
// errors and upstream failures are normalized to the schema's ErrorResponse:
//   { "success": false, "error": { "code": "...", "message": "..." } }
import { ApiError, badRequest } from './errors.mjs';

export const ODP_PREFIX = '/api/v1/odp';

export const ODP_NOTICE =
  'Data comes from the BetterGov Open Data Portal. Verify datasets, licenses, and attribution with the upstream publisher before reuse.';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function compileOdpRoutes(schema) {
  const routes = [];

  for (const [upstreamPath, methods] of Object.entries(schema.paths || {})) {
    const operation = methods?.get;
    if (!operation) continue;

    const subpath = upstreamPath.replace(/^\/api\/v1(?=\/|$)/, '');
    const template = ODP_PREFIX + subpath;
    const paramNames = [];
    let regexSource = '';
    let cursor = 0;
    let match;
    const token = /\{([^}]+)\}/g;

    while ((match = token.exec(template)) !== null) {
      regexSource += escapeRegex(template.slice(cursor, match.index));
      regexSource += '([^/]+)';
      paramNames.push(match[1]);
      cursor = match.index + match[0].length;
    }
    regexSource += escapeRegex(template.slice(cursor));

    const querySpecs = new Map();
    const pathSpecs = new Map();
    for (const parameter of operation.parameters || []) {
      if (parameter.in === 'query') querySpecs.set(parameter.name, parameter);
      else if (parameter.in === 'path') pathSpecs.set(parameter.name, parameter);
    }

    routes.push({
      template,
      upstreamPath,
      regex: new RegExp(`^${regexSource}$`),
      paramNames,
      querySpecs,
      pathSpecs,
      summary: operation.summary || '',
      cacheable: !/\/ping$/.test(upstreamPath),
    });
  }

  return routes;
}

function matchRoute(routes, pathname) {
  for (const route of routes) {
    const match = pathname.match(route.regex);
    if (!match) continue;
    const params = {};
    for (let i = 0; i < route.paramNames.length; i++) {
      try {
        params[route.paramNames[i]] = decodeURIComponent(match[i + 1]);
      } catch {
        throw badRequest('INVALID_PARAMETER', 'Path parameter is not valid URL encoding.');
      }
    }
    return { route, params };
  }
  return null;
}

function integerValue(name, raw, schema, location) {
  const code = location === 'path' ? 'INVALID_PARAMETER' : 'INVALID_QUERY';
  if (!/^-?\d+$/.test(raw)) {
    throw badRequest(code, `${name} must be an integer.`);
  }

  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw badRequest(code, `${name} is out of range.`);
  }

  const min = typeof schema.minimum === 'number' ? schema.minimum : undefined;
  const minExclusive =
    typeof schema.exclusiveMinimum === 'number'
      ? schema.exclusiveMinimum
      : schema.exclusiveMinimum === true
        ? min
        : undefined;
  if (minExclusive !== undefined) {
    if (value <= minExclusive) {
      throw badRequest(code, `${name} must be greater than ${minExclusive}.`);
    }
  } else if (min !== undefined && value < min) {
    throw badRequest(code, `${name} must be at least ${min}.`);
  }

  const max = typeof schema.maximum === 'number' ? schema.maximum : undefined;
  const maxExclusive =
    typeof schema.exclusiveMaximum === 'number'
      ? schema.exclusiveMaximum
      : schema.exclusiveMaximum === true
        ? max
        : undefined;
  if (maxExclusive !== undefined) {
    if (value >= maxExclusive) {
      throw badRequest(code, `${name} must be less than ${maxExclusive}.`);
    }
  } else if (max !== undefined && value > max) {
    throw badRequest(code, `${name} must be at most ${max}.`);
  }

  return value;
}

function validateParameter(name, raw, schema, location) {
  const code = location === 'path' ? 'INVALID_PARAMETER' : 'INVALID_QUERY';

  if (schema.type === 'integer') {
    return String(integerValue(name, raw, schema, location));
  }

  if (schema.type === 'string') {
    if (Array.isArray(schema.enum) && !schema.enum.includes(raw)) {
      throw badRequest(code, `${name} must be one of: ${schema.enum.join(', ')}.`);
    }
    return raw;
  }

  return raw;
}

function validateRequest(route, rawParams, searchParams) {
  const pathValues = {};
  for (const name of route.paramNames) {
    const raw = rawParams[name];
    if (raw === undefined || raw === '') {
      throw badRequest('INVALID_PARAMETER', `${name} is required.`);
    }
    const spec = route.pathSpecs.get(name);
    pathValues[name] = spec
      ? validateParameter(name, raw, spec.schema || {}, 'path')
      : raw;
  }

  const seen = new Set();
  for (const key of searchParams.keys()) {
    if (!route.querySpecs.has(key)) {
      throw badRequest('INVALID_QUERY', `Unknown query parameter "${key}".`);
    }
    if (seen.has(key)) {
      throw badRequest('INVALID_QUERY', `Query parameter "${key}" may only be provided once.`);
    }
    seen.add(key);
  }

  const query = new URLSearchParams();
  for (const [name, spec] of route.querySpecs) {
    const schema = spec.schema || {};
    if (searchParams.has(name)) {
      query.set(name, validateParameter(name, searchParams.get(name), schema, 'query'));
    } else if (spec.required) {
      throw badRequest('INVALID_QUERY', `${name} is required.`);
    } else if (Object.prototype.hasOwnProperty.call(schema, 'default')) {
      query.set(name, String(schema.default));
    }
  }

  let upstreamPath = route.upstreamPath;
  for (const name of route.paramNames) {
    upstreamPath = upstreamPath.replace(
      `{${name}}`,
      encodeURIComponent(pathValues[name]),
    );
  }

  return { upstreamPath, query };
}

function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, value: null };
  }
}

function upstreamError(status, text, headers) {
  const parsed = parseJson(text);
  const retryAfter = headers?.get?.('retry-after') || undefined;
  const responseHeaders = retryAfter ? { 'retry-after': retryAfter } : undefined;

  if (
    parsed.ok &&
    parsed.value?.success === false &&
    parsed.value.error &&
    typeof parsed.value.error === 'object'
  ) {
    const { error } = parsed.value;
    if (typeof error.code === 'string' && typeof error.message === 'string') {
      if (status === 400 || status === 404 || status === 429) {
        const extra = error.details !== undefined ? { details: error.details } : undefined;
        return new ApiError(status, error.code, error.message, extra, responseHeaders);
      }
    } else if (status === 400) {
      // Upstream leaks raw ZodError objects. Normalize them to a clean error.
      return new ApiError(
        400,
        'INVALID_QUERY',
        'BetterGov ODP API rejected the query parameters.',
      );
    }
  }

  return new ApiError(
    502,
    'UPSTREAM_ERROR',
    `BetterGov ODP API returned HTTP ${status}.`,
  );
}

export function createOdpClient({
  schema,
  origin = 'https://data.bettergov.ph',
  cacheTtlMs = 5 * 60 * 1000,
  cacheMaxEntries = 200,
  timeoutMs = 15000,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  userAgent = 'ched-cmo-search-api/0.1',
} = {}) {
  if (!schema || typeof schema !== 'object' || !schema.paths) {
    throw new TypeError('createOdpClient requires the BetterGov ODP OpenAPI schema.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchImpl must be a function');
  }

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new TypeError(`Invalid BetterGov ODP origin: ${origin}`);
  }
  if (parsedOrigin.search || parsedOrigin.hash) {
    throw new TypeError('BetterGov ODP origin must not contain a query string or hash.');
  }
  const baseOrigin = parsedOrigin.origin + parsedOrigin.pathname.replace(/\/+$/, '');
  if (!Number.isFinite(cacheTtlMs) || cacheTtlMs < 0) {
    throw new TypeError('cacheTtlMs must be a non-negative number.');
  }
  if (!Number.isInteger(cacheMaxEntries) || cacheMaxEntries < 0) {
    throw new TypeError('cacheMaxEntries must be a non-negative integer.');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('timeoutMs must be a positive number.');
  }

  const routes = compileOdpRoutes(schema);
  const cache = new Map();
  const inflight = new Map();

  function getCached(key) {
    const entry = cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now()) {
      cache.delete(key);
      return null;
    }
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }

  function setCached(key, value) {
    if (cacheTtlMs <= 0 || cacheMaxEntries === 0) return;
    cache.delete(key);
    cache.set(key, { ...value, expiresAt: now() + cacheTtlMs });
    while (cache.size > cacheMaxEntries) {
      cache.delete(cache.keys().next().value);
    }
  }

  async function performFetch(upstreamUrl) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    let response;
    let text;
    try {
      response = await fetchImpl(upstreamUrl, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'user-agent': userAgent,
        },
        signal: controller.signal,
        redirect: 'follow',
      });
      text = await response.text();
    } catch (error) {
      if (timedOut || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new ApiError(
          504,
          'UPSTREAM_TIMEOUT',
          `BetterGov ODP API did not respond within ${Math.round(timeoutMs / 1000)}s.`,
        );
      }
      if (response) {
        throw new ApiError(
          502,
          'UPSTREAM_UNAVAILABLE',
          'BetterGov ODP API response could not be read.',
        );
      }
      throw new ApiError(
        502,
        'UPSTREAM_UNAVAILABLE',
        'BetterGov ODP API is unavailable.',
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status !== 200) {
      throw upstreamError(response.status, text, response.headers);
    }

    const parsed = parseJson(text);
    if (!parsed.ok || parsed.value === null || typeof parsed.value !== 'object') {
      throw new ApiError(
        502,
        'UPSTREAM_INVALID_RESPONSE',
        'BetterGov ODP API returned invalid JSON.',
      );
    }
    if (parsed.value.success === false) {
      const error = parsed.value.error;
      if (error && typeof error.code === 'string' && typeof error.message === 'string') {
        throw new ApiError(502, 'UPSTREAM_ERROR', error.message);
      }
      throw new ApiError(
        502,
        'UPSTREAM_INVALID_RESPONSE',
        'BetterGov ODP API returned an unexpected error envelope.',
      );
    }

    return {
      status: 200,
      body: text,
      contentType: response.headers?.get?.('content-type') || 'application/json; charset=utf-8',
      cacheable: true,
    };
  }

  async function request(pathname, searchParams) {
    const matched = matchRoute(routes, pathname);
    if (!matched) return null;

    const { route, params } = matched;
    const { upstreamPath, query } = validateRequest(route, params, searchParams);
    const queryString = query.toString();
    const upstreamUrl = `${baseOrigin}${upstreamPath}${queryString ? `?${queryString}` : ''}`;
    const cacheable = route.cacheable && cacheTtlMs > 0;

    if (cacheable) {
      const hit = getCached(upstreamUrl);
      if (hit) {
        return {
          status: hit.status,
          body: hit.body,
          contentType: hit.contentType,
          cache: 'HIT',
        };
      }
    }

    let pending = inflight.get(upstreamUrl);
    if (!pending) {
      pending = performFetch(upstreamUrl)
        .then((result) => {
          if (result.cacheable && cacheable) {
            setCached(upstreamUrl, {
              status: result.status,
              body: result.body,
              contentType: result.contentType,
            });
          }
          return result;
        })
        .finally(() => {
          inflight.delete(upstreamUrl);
        });
      inflight.set(upstreamUrl, pending);
    }

    const result = await pending;
    return {
      status: result.status,
      body: result.body,
      contentType: result.contentType,
      cache: cacheable ? 'MISS' : 'BYPASS',
    };
  }

  function discovery() {
    return {
      name: 'BetterGov Open Data Portal API (wrapper)',
      version: schema.info?.version || '1.0.0',
      authentication: 'none',
      upstream: `${baseOrigin}/api/v1`,
      schema: `${baseOrigin}/openapi.json`,
      cache: {
        ttl_seconds: Math.round(cacheTtlMs / 1000),
        max_entries: cacheMaxEntries,
      },
      endpoints: routes.map((route) => ({
        method: 'GET',
        path: route.template,
        upstream_path: route.upstreamPath,
        summary: route.summary,
        parameters: [...route.pathSpecs.values(), ...route.querySpecs.values()].map(
          (parameter) => ({
            name: parameter.name,
            in: parameter.in,
            required: Boolean(parameter.required),
            description: parameter.description || '',
            schema: parameter.schema || {},
          }),
        ),
      })),
      notice: ODP_NOTICE,
    };
  }

  return {
    origin: baseOrigin,
    schemaUrl: `${baseOrigin}/openapi.json`,
    cacheTtlSeconds: Math.round(cacheTtlMs / 1000),
    request,
    discovery,
  };
}
