import assert from 'node:assert/strict';
import {
  NAV_ITEMS,
  ROUTES,
  SECONDARY_NAV_ITEMS,
  buildQueryString,
  matchRoute,
  navItemFor,
  normalizePath,
  parseQuery,
  routeHref,
} from '../src/router.js';

assert.equal(normalizePath(''), '/');
assert.equal(normalizePath('/categories/'), '/categories');
assert.equal(normalizePath('full-text'), '/full-text');
assert.equal(normalizePath('///'), '/');

const expected = {
  '/': 'home',
  '/categories': 'categories',
  '/year-index': 'years',
  '/full-text': 'fulltext',
  '/public-api': 'api',
  '/mcp-server': 'mcp',
};
for (const [path, name] of Object.entries(expected)) {
  assert.deepEqual(matchRoute(path), { name, params: {} }, path);
}

assert.deepEqual(matchRoute('/2026/07'), { name: 'memo', params: { year: '2026', slug: '07' } });
assert.deepEqual(matchRoute('/2026/7/'), { name: 'memo', params: { year: '2026', slug: '7' } });
assert.deepEqual(matchRoute('/1994/1A'), { name: 'memo', params: { year: '1994', slug: '1A' } });
assert.equal(matchRoute('/memorandum-orders').name, 'not-found');
assert.equal(matchRoute('/memorandum-orders/').name, 'not-found');
assert.deepEqual(matchRoute('/cmo/37f19a8d-fb9d-5ec7-b073-659c502a0b4c'), {
  name: 'memo',
  params: { id: '37f19a8d-fb9d-5ec7-b073-659c502a0b4c' },
});
assert.deepEqual(matchRoute('/cmo/a%20b'), { name: 'memo', params: { id: 'a b' } });
assert.equal(matchRoute('/cmo/%E0%A4%A').name, 'not-found');
assert.equal(matchRoute('/nope').name, 'not-found');
assert.equal(matchRoute('/cmo').name, 'not-found');
assert.equal(matchRoute('/2026').name, 'not-found');

assert.deepEqual(parseQuery('?q=teacher+education&year=2017'), { q: 'teacher education', year: '2017' });
assert.deepEqual(parseQuery('q=a&q=b'), { q: 'a' });
assert.deepEqual(parseQuery(''), {});
assert.equal(buildQueryString({ q: 'teacher education', year: 2017, empty: '' }), '?q=teacher+education&year=2017');
assert.equal(buildQueryString({}), '');
assert.equal(routeHref('fulltext', { q: 'scholarship' }), '/full-text?q=scholarship');
assert.equal(routeHref('home'), '/');
assert.equal(routeHref('home', { year: 2020, category: 'research_journals' }), '/?year=2020&category=research_journals');

assert.equal(navItemFor('home'), null);
assert.equal(navItemFor('memo'), null);
assert.equal(navItemFor('curricula'), null);
assert.equal(navItemFor('categories').href, '/categories');
assert.equal(navItemFor('years').href, '/year-index');
assert.equal(navItemFor('fulltext'), null);
assert.equal(navItemFor('api').href, '/public-api');
assert.equal(navItemFor('mcp').href, '/mcp-server');
assert.equal(navItemFor('not-found'), null);
assert.equal(NAV_ITEMS.length, 4);
assert.deepEqual(
  NAV_ITEMS.map((item) => item.name),
  ['categories', 'years', 'api', 'mcp'],
);
assert.deepEqual(
  SECONDARY_NAV_ITEMS.map((item) => item.name),
  ['api', 'apidocs', 'mcp'],
);
assert.deepEqual(Object.keys(ROUTES), ['home', 'categories', 'years', 'fulltext', 'curricula', 'api', 'mcp']);

console.log('router.test.mjs: all assertions passed');
