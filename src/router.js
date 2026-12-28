// Client-side route matching and URL helpers. Pure, unit-tested.

export const ROUTES = Object.freeze({
  home: '/',
  orders: '/memorandum-orders',
  categories: '/categories',
  years: '/year-index',
  fulltext: '/full-text',
  curricula: '/curricula',
  api: '/public-api',
  mcp: '/mcp-server',
});

export const NAV_ITEMS = Object.freeze([
  { name: 'orders', label: 'Memorandum Orders', href: '/memorandum-orders', matches: ['home', 'orders'] },
  { name: 'curricula', label: 'Curricula', href: '/curricula', matches: ['curricula'] },
  { name: 'categories', label: 'Categories', href: '/categories', matches: ['categories'] },
  { name: 'years', label: 'Year Index', href: '/year-index', matches: ['years'] },
  { name: 'fulltext', label: 'Full Text', href: '/full-text', matches: ['fulltext'] },
]);

export const SECONDARY_NAV_ITEMS = Object.freeze([
  { name: 'api', label: 'Public API', href: '/public-api', matches: ['api'] },
  { name: 'apidocs', label: 'API Docs', href: '/api/docs', matches: [], external: true },
  { name: 'mcp', label: 'MCP Server', href: '/mcp-server', matches: ['mcp'] },
]);

const STATIC_PATHS = new Map(
  Object.entries({
    '/': 'home',
    '/memorandum-orders': 'orders',
    '/categories': 'categories',
    '/year-index': 'years',
    '/full-text': 'fulltext',
    '/curricula': 'curricula',
    '/public-api': 'api',
    '/mcp-server': 'mcp',
  }),
);

export function normalizePath(pathname) {
  if (!pathname) return '/';
  let path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
}

export function matchRoute(pathname) {
  const path = normalizePath(pathname);
  const staticName = STATIC_PATHS.get(path);
  if (staticName) return { name: staticName, params: {} };
  const cmoMatch = /^\/cmo\/([^/]+)$/.exec(path);
  if (cmoMatch) {
    let id;
    try {
      id = decodeURIComponent(cmoMatch[1]);
    } catch {
      return { name: 'not-found', params: {} };
    }
    return { name: 'orders', params: { id } };
  }
  return { name: 'not-found', params: {} };
}

export function parseQuery(search = '') {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const out = {};
  for (const [key, value] of params) {
    if (!(key in out)) out[key] = value;
  }
  return out;
}

export function buildQueryString(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function routeHref(name, query = {}) {
  const path = ROUTES[name] || '/';
  return `${path}${buildQueryString(query)}`;
}

export function navItemFor(routeName) {
  return NAV_ITEMS.find((item) => item.matches.includes(routeName)) || null;
}
