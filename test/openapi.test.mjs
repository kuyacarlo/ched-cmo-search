import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(readFileSync(join(root, 'public', 'openapi.json'), 'utf8'));

assert.equal(spec.openapi, '3.1.0');
assert.equal(spec.info.title, 'CHED Issuances Search Public API');
assert.ok(spec.paths['/api/v1'].get);
assert.ok(spec.paths['/api/v1/search'].get);
assert.ok(spec.paths['/api/v1/documents'].get);
assert.ok(spec.paths['/api/v1/documents/{id}'].get);
assert.ok(spec.paths['/api/fulltext/cmo/{id}'].get);
assert.ok(spec.paths['/cmo/{year}/{filename}'].get);
const searchParams = spec.paths['/api/v1/search'].get.parameters.map((p) => p.name);
for (const name of ['dataset', 'q', 'year', 'category', 'limit']) {
  assert.ok(searchParams.includes(name), `missing search parameter ${name}`);
}
assert.ok(spec.components.schemas.SearchResponse);
assert.ok(spec.components.schemas.Document);

const docsHtml = readFileSync(join(root, 'public', 'api', 'docs', 'index.html'), 'utf8');
assert.match(docsHtml, /\/scalar-standalone\.js/, 'docs page must load the vendored Scalar bundle');
assert.match(docsHtml, /url:\s*'\/openapi\.json'/, 'docs page must point Scalar at /openapi.json');
assert.match(docsHtml, /createApiReference\('#app'/, 'docs page must mount Scalar fullscreen');
console.log('openapi.test.mjs: all assertions passed');
