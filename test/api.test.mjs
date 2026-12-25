import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { buildIndex } from '../backend/build-index.mjs';
import { D1_MAX_STATEMENT_BYTES, buildD1Sql, sqlTextChunks } from '../backend/d1-dump.mjs';
import { parseListParams, parseSearchParams } from '../backend/src/cmo.mjs';
import { createD1Corpus, loadD1CorpusInfo } from '../backend/src/d1-corpus.mjs';
import { cmoIdFor } from '../backend/src/ids.mjs';
import { markdownToPlainText, parseFrontmatter } from '../backend/src/markdown.mjs';
import { compileOdpRoutes } from '../backend/src/odp.mjs';
import { loadOdpSchema } from '../backend/src/odp-schema.mjs';
import { createApiServer } from '../backend/src/server.mjs';
import worker from '../backend/worker.mjs';

const UUID_V5_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const FIXTURE_DOCS = [
  {
    year: 2024,
    cmo_no: '1',
    cmo_reference: 'CMO No. 01, Series of 2024',
    title: 'Scholarship Grants for Engineering Students',
    category: 'scholarship_student_services',
    url: 'https://legacy.ched.gov.ph/wp-content/uploads/2024/01/CMO-No.01-s2024.pdf',
    mdFile: 'downloads/2024/CMO-No.01-s2024.md',
    body: '# Scholarship Grants\n\nThe Commission on Higher Education adopts **scholarship** and student assistance policies for engineering students. A fellowship may be granted under this order.',
  },
  {
    year: 2024,
    cmo_no: '2',
    cmo_reference: 'CMO No. 02, Series of 2024',
    title:
      'Policies and Guidelines for the Bachelor of Engineering Technology (BET) Program',
    category: 'curriculum_program',
    url: 'https://legacy.ched.gov.ph/wp-content/uploads/2024/02/CMO-No.-02-Series-of-2024.pdf',
    mdFile: 'downloads/2024/CMO-No.-02-Series-of-2024.md',
    body: '# Bachelor of Engineering Technology\n\nThis order sets curriculum standards for engineering technology programs and requires scholarship reports from institutions.',
  },
  {
    year: 2020,
    cmo_no: '5',
    cmo_reference: 'CMO No. 05, Series of 2020',
    title: 'Research Journal Accreditation Guidelines',
    category: 'research_journals',
    url: 'https://legacy.ched.gov.ph/wp-content/uploads/2020/05/CMO-No.5-s2020.pdf',
    mdFile: 'downloads/2020/CMO-No.5-s2020.md',
    body: '# Research Journal Accreditation\n\nPolicies for accrediting research journals and publishing research outputs.',
  },
];

function writeFixture(root) {
  mkdirSync(join(root, 'data'), { recursive: true });
  const lines = [];

  for (const doc of FIXTURE_DOCS) {
    const record = {
      year: doc.year,
      cmo_no: doc.cmo_no,
      cmo_reference: doc.cmo_reference,
      title: doc.title,
      category: doc.category,
      url: doc.url,
      file_size_bytes: 1024,
      page_count: 2,
      is_ocr_needed: false,
      is_corrupted: false,
      status: 'downloaded',
    };
    lines.push(JSON.stringify(record));

    const mdPath = join(root, doc.mdFile);
    mkdirSync(dirname(mdPath), { recursive: true });
    const frontmatter = [
      '---',
      `cmo_reference: ${JSON.stringify(doc.cmo_reference)}`,
      `year: ${JSON.stringify(String(doc.year))}`,
      `title: ${JSON.stringify(doc.title)}`,
      `category: ${JSON.stringify(doc.category)}`,
      `source_url: ${JSON.stringify(doc.url)}`,
      '---',
      '',
      doc.body,
      '',
    ].join('\n');
    writeFileSync(mdPath, frontmatter);
  }

  writeFileSync(join(root, 'data', 'cmo_index.jsonl'), `${lines.join('\n')}\n`);
}

function fixtureResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function createFakeOdpFetch() {
  const calls = [];

  async function fetchImpl(url, init) {
    calls.push({ url, init });
    const parsed = new URL(url);
    const trigger = parsed.searchParams.get('search');

    if (trigger === 'zod') {
      return fixtureResponse(
        {
          success: false,
          error: { name: 'ZodError', message: 'Too small: expected number to be >=10' },
        },
        400,
      );
    }
    if (trigger === 'rate-limit') {
      return fixtureResponse(
        {
          success: false,
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Too many requests. Please try again later.',
            details: { limit: 60, windowMs: 60000, retryAfter: 42 },
          },
        },
        429,
        { 'retry-after': '42' },
      );
    }
    if (trigger === 'network') {
      throw new TypeError('fetch failed');
    }
    if (trigger === 'timeout') {
      const error = new Error('The operation was aborted due to timeout');
      error.name = 'TimeoutError';
      throw error;
    }
    if (trigger === 'boom') {
      return fixtureResponse(
        { success: false, error: { name: 'Error', message: 'Internal failure' } },
        500,
      );
    }
    if (trigger === 'bad-json') {
      return new Response('<html>not json</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }

    const path = parsed.pathname;
    if (path === '/api/v1/ping') {
      return fixtureResponse({
        success: true,
        data: { status: 'ok', timestamp: '2026-12-25T00:00:00.000Z' },
      });
    }
    if (path === '/api/v1/datasets') {
      return fixtureResponse({
        success: true,
        data: [{ id: 41, name: 'PH Basic Education School Master List (DepEd 2020)' }],
        pagination: {
          total: 1,
          limit: Number(parsed.searchParams.get('limit')),
          offset: Number(parsed.searchParams.get('offset')),
          has_more: false,
          current_page: 1,
          total_pages: 1,
        },
      });
    }
    if (path === '/api/v1/datasets/999') {
      return fixtureResponse(
        { success: false, error: { code: 'NOT_FOUND', message: 'Dataset not found' } },
        404,
      );
    }
    if (path === '/api/v1/datasets/41') {
      return fixtureResponse({
        success: true,
        data: {
          id: 41,
          name: 'PH Basic Education School Master List (DepEd 2020)',
          publisher: { id: 30, name: 'Department of Education' },
          category: { id: 5, name: 'Education' },
          resource_count: 1,
        },
      });
    }
    if (path === '/api/v1/resources') {
      return fixtureResponse({
        success: true,
        data: [
          {
            id: 556,
            dataset_id: 41,
            name: 'basic_education_institutions.csv',
            mime_type: 'text/csv',
          },
        ],
        pagination: {
          total: 1,
          limit: Number(parsed.searchParams.get('limit')),
          offset: Number(parsed.searchParams.get('offset')),
          has_more: false,
          current_page: 1,
          total_pages: 1,
        },
      });
    }
    if (path === '/api/v1/resources/556') {
      return fixtureResponse({
        success: true,
        data: {
          id: 556,
          dataset_id: 41,
          name: 'basic_education_institutions.csv',
          mime_type: 'text/csv',
        },
      });
    }
    if (path === '/api/v1/publishers') {
      return fixtureResponse({
        success: true,
        data: [{ id: 30, name: 'Department of Education' }],
        pagination: {
          total: 1,
          limit: Number(parsed.searchParams.get('limit')),
          offset: Number(parsed.searchParams.get('offset')),
          has_more: false,
          current_page: 1,
          total_pages: 1,
        },
      });
    }
    if (path === '/api/v1/categories') {
      return fixtureResponse({
        success: true,
        data: [{ id: 5, name: 'Education', description: 'Education statistics', dataset_count: 2 }],
      });
    }
    if (path === '/api/v1/stats') {
      return fixtureResponse({
        success: true,
        data: {
          total_datasets: 45,
          total_resources: 475,
          total_publishers: 16,
          total_categories: 13,
          total_size_bytes: 28389643278,
        },
      });
    }

    return fixtureResponse(
      { success: false, error: { code: 'NOT_FOUND', message: 'Not found' } },
      404,
    );
  }

  return { calls, fetchImpl };
}

async function getJson(base, path, options = {}) {
  const res = await fetch(`${base}${path}`, options);
  const text = await res.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { res, body, text };
}

test('markdown helpers strip frontmatter and render plain text', () => {
  const parsed = parseFrontmatter(
    [
      '---',
      'cmo_reference: "CMO No. 01, Series of 2024"',
      'year: "2024"',
      'source_url: "https://example.test/cmo.pdf"',
      '---',
      '',
      '# Title',
      '',
      'A **bold** claim with [a link](https://example.test).',
    ].join('\n'),
  );
  assert.equal(parsed.data.cmo_reference, 'CMO No. 01, Series of 2024');
  assert.equal(parsed.data.year, '2024');
  assert.ok(parsed.body.includes('# Title'));
  assert.equal(
    markdownToPlainText(parsed.body),
    'Title\n\nA bold claim with a link.',
  );
});

test('document ids are deterministic UUIDv5 values', () => {
  const url = FIXTURE_DOCS[0].url;
  const id = cmoIdFor(url);
  assert.match(id, UUID_V5_RE);
  assert.equal(cmoIdFor(url), id);
  assert.notEqual(cmoIdFor(FIXTURE_DOCS[1].url), id);
});

test('ODP routes and validation are derived from the vendored OpenAPI schema', () => {
  const schema = loadOdpSchema();
  const routes = compileOdpRoutes(schema);
  assert.equal(routes.length, 8);
  for (const route of routes) {
    assert.ok(route.template.startsWith('/api/v1/odp/'));
    assert.ok(route.upstreamPath.startsWith('/api/v1/'));
  }
  const datasets = routes.find((route) => route.template === '/api/v1/odp/datasets');
  assert.equal(datasets.querySpecs.get('limit').schema.minimum, 10);
  assert.equal(datasets.querySpecs.get('limit').schema.maximum, 100);
  assert.equal(datasets.querySpecs.get('sort').schema.default, 'latest_version_date');
  const resources = routes.find((route) => route.template === '/api/v1/odp/resources');
  assert.equal(resources.querySpecs.get('dataset_id').required, true);
});

function createFakeD1(sqliteDb) {
  return {
    prepare(sql) {
      const make = (params) => ({
        async all() {
          return { success: true, results: sqliteDb.prepare(sql).all(...params) };
        },
        async first() {
          return sqliteDb.prepare(sql).get(...params) ?? null;
        },
      });
      return {
        ...make([]),
        bind(...params) {
          return make(params);
        },
      };
    },
  };
}

test('CMO and BetterGov ODP API', async (t) => {
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'cmo-api-test-'));
  let app;

  t.after(async () => {
    if (app) await app.close();
    rmSync(fixtureRoot, { recursive: true, force: true });
  });

  writeFixture(fixtureRoot);
  const stats = buildIndex({ rootDir: fixtureRoot });
  assert.equal(stats.count, 3);
  assert.equal(stats.skipped, 0);

  const fake = createFakeOdpFetch();
  app = createApiServer({
    dbPath: join(fixtureRoot, 'backend', 'data', 'cmo.sqlite'),
    odp: {
      origin: 'https://odp.test',
      fetchImpl: fake.fetchImpl,
      cacheTtlMs: 60_000,
      cacheMaxEntries: 50,
      timeoutMs: 2000,
    },
  });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${address.port}`;

  await t.test('static /api/docs page is not intercepted by the API', async () => {
    const staticDir = mkdtempSync(join(tmpdir(), 'cmo-static-test-'));
    mkdirSync(join(staticDir, 'api', 'docs'), { recursive: true });
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(
      join(staticDir, 'api', 'docs', 'index.html'),
      '<!doctype html><title>API reference</title>',
    );
    const docsServer = createApiServer({
      dbPath: join(fixtureRoot, 'backend', 'data', 'cmo.sqlite'),
      staticDir,
      odp: {
        origin: 'https://odp.test',
        fetchImpl: fake.fetchImpl,
      },
    });
    try {
      const address = await docsServer.listen({ port: 0, host: '127.0.0.1' });
      const base = `http://127.0.0.1:${address.port}`;
      for (const path of ['/api/docs', '/api/docs/']) {
        const res = await fetch(`${base}${path}`);
        assert.equal(res.status, 200, path);
        assert.match(await res.text(), /<title>API reference<\/title>/, path);
      }
      const unknown = await fetch(`${base}/api/v1/nope`);
      assert.equal(unknown.status, 404);
      assert.match(unknown.headers.get('content-type'), /^application\/json/);
    } finally {
      await docsServer.close();
      rmSync(staticDir, { recursive: true, force: true });
    }
  });

  await t.test('discovery document', async () => {
    const { res, body } = await getJson(base, '/api/v1');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^application\/json/);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

    assert.equal(body.name, 'CHED CMO Search Public API');
    assert.equal(body.version, '1');
    assert.equal(body.authentication, 'none');
    assert.deepEqual(body.datasets, ['cmo']);
    assert.equal(body.dataset_details.cmo.records, 3);
    assert.deepEqual(body.dataset_details.cmo.years, { min: 2020, max: 2024 });
    assert.deepEqual(body.dataset_details.cmo.categories, [
      'curriculum_program',
      'research_journals',
      'scholarship_student_services',
    ]);
    assert.equal(body.limits.results_per_request, 10);
    assert.equal(body.limits.query_characters, 500);
    assert.equal(body.limits.list_results_per_request, 100);
    assert.equal(body.endpoints.fulltext, '/api/fulltext/cmo/{id}');
    assert.equal(body.upstream.base, '/api/v1/odp');
    assert.match(body.notice, /source_url/);

    const trailing = await getJson(base, '/api/v1/');
    assert.equal(trailing.res.status, 200);
    assert.deepEqual(trailing.body, body);
  });

  await t.test('search ranking, filters, snippets, and limits', async () => {
    const { res, body } = await getJson(base, '/api/v1/search?dataset=cmo&q=scholarship');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(body.items.length, 2);
    assert.equal(body.items[0].title, FIXTURE_DOCS[0].title, 'title match must outrank body match');
    for (const item of body.items) {
      assert.match(item.id, UUID_V5_RE);
      assert.ok(item.score > 0 && item.score <= 1);
      assert.equal(item.source_url.startsWith('https://legacy.ched.gov.ph/'), true);
      assert.equal(item.url, `/api/v1/documents/${item.id}`);
      assert.ok(item.pdf_url.startsWith('/cmo/'));
      assert.ok(item.pdf_url.endsWith('.pdf'));
      assert.ok(item.snippet.length > 0);
    }
    assert.equal(body.items[0].id, cmoIdFor(FIXTURE_DOCS[0].url));
    assert.equal(body.items[0].cmo_reference, FIXTURE_DOCS[0].cmo_reference);
    assert.equal(body.items[0].year, 2024);
    assert.equal(body.items[0].category, 'scholarship_student_services');
    assert.equal(body.items[0].pdf_url, '/cmo/2024/CMO-No.01-s2024.pdf');
    assert.match(body.items[0].snippet, /scholarship/i);
    assert.deepEqual(body.meta, {
      dataset: 'cmo',
      query: 'scholarship',
      year: null,
      category: null,
      limit: 5,
      count: 2,
      matching: 'all',
    });
    assert.match(body.notice, /source_url/);

    const bodyOnly = await getJson(base, '/api/v1/search?q=fellowship');
    assert.equal(bodyOnly.res.status, 200);
    assert.equal(bodyOnly.body.items.length, 1);
    assert.equal(bodyOnly.body.items[0].id, cmoIdFor(FIXTURE_DOCS[0].url));
    assert.match(bodyOnly.body.items[0].snippet, /fellowship/i);

    const uppercase = await getJson(base, '/api/v1/search?q=SCHOLARSHIP');
    assert.equal(uppercase.body.items.length, 2);

    const anyFallback = await getJson(base, '/api/v1/search?q=engineering%20research');
    assert.equal(anyFallback.res.status, 200);
    assert.equal(anyFallback.body.meta.matching, 'any');
    assert.equal(anyFallback.body.items.length, 3);
    assert.equal(
      new Set(anyFallback.body.items.map((item) => item.id)).size,
      3,
    );
    for (let i = 1; i < anyFallback.body.items.length; i++) {
      assert.ok(anyFallback.body.items[i - 1].score >= anyFallback.body.items[i].score);
    }

    const byYear = await getJson(base, '/api/v1/search?q=research&year=2020');
    assert.equal(byYear.body.items.length, 1);
    assert.equal(byYear.body.items[0].year, 2020);
    assert.equal(byYear.body.meta.year, 2020);

    const emptyYear = await getJson(base, '/api/v1/search?q=research&year=2024');
    assert.equal(emptyYear.body.items.length, 0);
    assert.equal(emptyYear.body.meta.count, 0);

    const byCategory = await getJson(
      base,
      '/api/v1/search?q=engineering&category=curriculum_program',
    );
    assert.equal(byCategory.body.items.length, 1);
    assert.equal(byCategory.body.items[0].category, 'curriculum_program');

    const combined = await getJson(
      base,
      '/api/v1/search?q=engineering&year=2024&category=curriculum_program',
    );
    assert.equal(combined.body.items.length, 1);
    assert.equal(combined.body.items[0].year, 2024);
    assert.equal(combined.body.meta.category, 'curriculum_program');

    const limited = await getJson(base, '/api/v1/search?q=scholarship&limit=1');
    assert.equal(limited.body.items.length, 1);
    assert.equal(limited.body.meta.limit, 1);

    const maxLimited = await getJson(base, '/api/v1/search?q=scholarship&limit=10');
    assert.equal(maxLimited.res.status, 200);
    assert.equal(maxLimited.body.meta.limit, 10);

    const ftsChars = await getJson(
      base,
      `/api/v1/search?q=${encodeURIComponent('scholarship") OR ("1')}`,
    );
    assert.equal(ftsChars.res.status, 200);
    assert.ok(Array.isArray(ftsChars.body.items));
  });

  await t.test('search parameter validation', async () => {
    const cases = [
      ['/api/v1/search', 'invalid_query', /at least 2 characters/],
      ['/api/v1/search?q=a', 'invalid_query', /at least 2 characters/],
      ['/api/v1/search?q=%20%20', 'invalid_query', /at least 2 characters/],
      ['/api/v1/search?q=%21%21', 'invalid_query', /searchable word/],
      [`/api/v1/search?q=${'a'.repeat(501)}`, 'invalid_query', /500 characters or fewer/],
      ['/api/v1/search?q=research&limit=0', 'invalid_limit', /from 1 through 10/],
      ['/api/v1/search?q=research&limit=11', 'invalid_limit', /from 1 through 10/],
      ['/api/v1/search?q=research&limit=abc', 'invalid_limit', /from 1 through 10/],
      ['/api/v1/search?q=research&dataset=jurisprudence', 'invalid_dataset', /must be "cmo"/],
      ['/api/v1/search?q=research&year=1999', 'invalid_year', /2020 through 2024/],
      ['/api/v1/search?q=research&year=2025', 'invalid_year', /2020 through 2024/],
      ['/api/v1/search?q=research&year=abcd', 'invalid_year', /2020 through 2024/],
      ['/api/v1/search?q=research&category=nope', 'invalid_category', /scholarship_student_services/],
      ['/api/v1/search?q=research&foo=1', 'invalid_parameter', /Unknown query parameter "foo"/],
    ];

    for (const [path, code, message] of cases) {
      const { res, body } = await getJson(base, path);
      assert.equal(res.status, 400, `${path} status`);
      assert.equal(body.error.code, code, `${path} code`);
      assert.match(body.error.message, message, `${path} message`);
      assert.equal(body.success, undefined);
    }
  });

  await t.test('documents list, detail, and fulltext', async () => {
    const list = await getJson(base, '/api/v1/documents');
    assert.equal(list.res.status, 200);
    assert.equal(list.body.items.length, 3);
    assert.equal(list.body.meta.total, 3);
    assert.equal(list.body.meta.count, 3);
    assert.equal(list.body.meta.limit, 50);
    assert.equal(list.body.meta.offset, 0);
    for (const item of list.body.items) {
      assert.equal(item.url, `/api/v1/documents/${item.id}`);
      assert.ok(item.pdf_url.startsWith('/cmo/'));
      assert.ok(item.title);
    }
    assert.ok(
      list.body.items.every(
        (item, index, items) => index === 0 || items[index - 1].year >= item.year,
      ),
    );

    const filtered = await getJson(
      base,
      '/api/v1/documents?year=2024&category=curriculum_program&limit=10&offset=0',
    );
    assert.equal(filtered.res.status, 200);
    assert.equal(filtered.body.items.length, 1);
    assert.equal(filtered.body.items[0].title, FIXTURE_DOCS[1].title);
    assert.equal(filtered.body.meta.total, 1);

    const paged = await getJson(base, '/api/v1/documents?limit=1&offset=1');
    assert.equal(paged.body.items.length, 1);
    assert.equal(paged.body.meta.total, 3);
    assert.equal(paged.body.meta.count, 1);
    assert.equal(paged.body.meta.offset, 1);

    for (const [path, code] of [
      ['/api/v1/documents?limit=0', 'invalid_limit'],
      ['/api/v1/documents?limit=101', 'invalid_limit'],
      ['/api/v1/documents?offset=-1', 'invalid_offset'],
      ['/api/v1/documents?offset=1.5', 'invalid_offset'],
      ['/api/v1/documents?year=1999', 'invalid_year'],
      ['/api/v1/documents?category=nope', 'invalid_category'],
      ['/api/v1/documents?foo=1', 'invalid_parameter'],
    ]) {
      const { res, body } = await getJson(base, path);
      assert.equal(res.status, 400, path);
      assert.equal(body.error.code, code, path);
    }

    const docId = list.body.items.find((item) => item.year === 2020).id;
    const detail = await getJson(base, `/api/v1/documents/${docId}`);
    assert.equal(detail.res.status, 200);
    assert.equal(detail.body.id, docId);
    assert.equal(detail.body.cmo_reference, FIXTURE_DOCS[2].cmo_reference);
    assert.equal(detail.body.url, `/api/v1/documents/${docId}`);
    assert.equal(detail.body.pdf_url, '/cmo/2020/CMO-No.5-s2020.pdf');
    assert.equal(detail.body.fulltext_url, `/api/fulltext/cmo/${docId}`);
    assert.ok(detail.body.text_length > 0);
    assert.match(detail.body.markdown, /# Research Journal Accreditation/);
    assert.equal(detail.body.plain_text, undefined);
    assert.equal(detail.body.md_path, undefined);
    assert.match(detail.body.notice, /source_url/);

    const fulltext = await getJson(base, `/api/fulltext/cmo/${docId}`);
    assert.equal(fulltext.res.status, 200);
    assert.equal(fulltext.res.headers.get('cache-control'), 'public, max-age=86400');
    assert.equal(fulltext.res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(Object.keys(fulltext.body).sort(), ['pdf_url', 'source_url', 'text']);
    assert.match(fulltext.body.text, /accrediting research journals/);
    assert.ok(!fulltext.body.text.includes('---'));
    assert.equal(fulltext.body.source_url, FIXTURE_DOCS[2].url);
    assert.equal(fulltext.body.pdf_url, '/cmo/2020/CMO-No.5-s2020.pdf');

    const v1Fulltext = await getJson(base, `/api/v1/fulltext/cmo/${docId}`);
    assert.deepEqual(v1Fulltext.body, fulltext.body);

    for (const path of [
      '/api/v1/documents/00000000-0000-5000-8000-000000000000',
      '/api/v1/documents/nope',
      '/api/fulltext/cmo/nope',
    ]) {
      const { res, body } = await getJson(base, path);
      assert.equal(res.status, 404, path);
      assert.equal(body.error.code, 'not_found', path);
    }
  });

  await t.test('ODP discovery, routing, defaults, and cache', async () => {
    const discovery = await getJson(base, '/api/v1/odp');
    assert.equal(discovery.res.status, 200);
    assert.match(discovery.body.name, /BetterGov Open Data Portal/);
    assert.equal(discovery.body.upstream, 'https://odp.test/api/v1');
    assert.equal(discovery.body.schema, 'https://odp.test/openapi.json');
    assert.equal(discovery.body.cache.ttl_seconds, 60);
    assert.equal(discovery.body.cache.max_entries, 50);
    assert.equal(discovery.body.endpoints.length, 8);
    const datasetsEndpoint = discovery.body.endpoints.find(
      (endpoint) => endpoint.path === '/api/v1/odp/datasets',
    );
    const limitParam = datasetsEndpoint.parameters.find((parameter) => parameter.name === 'limit');
    assert.equal(limitParam.schema.minimum, 10);
    assert.equal(limitParam.schema.maximum, 100);
    const resourcesEndpoint = discovery.body.endpoints.find(
      (endpoint) => endpoint.path === '/api/v1/odp/resources',
    );
    assert.equal(
      resourcesEndpoint.parameters.find((parameter) => parameter.name === 'dataset_id').required,
      true,
    );

    const pingCallsBefore = fake.calls.length;
    const ping1 = await getJson(base, '/api/v1/odp/ping');
    const ping2 = await getJson(base, '/api/v1/odp/ping');
    assert.equal(ping1.res.status, 200);
    assert.equal(ping1.res.headers.get('x-cache'), 'BYPASS');
    assert.equal(ping2.res.headers.get('x-cache'), 'BYPASS');
    assert.equal(fake.calls.length, pingCallsBefore + 2);
    assert.deepEqual(ping1.body, {
      success: true,
      data: { status: 'ok', timestamp: '2026-12-25T00:00:00.000Z' },
    });

    const callsBefore = fake.calls.length;
    const first = await getJson(base, '/api/v1/odp/datasets?limit=10');
    assert.equal(first.res.status, 200);
    assert.equal(first.res.headers.get('x-cache'), 'MISS');
    assert.equal(
      fake.calls.at(-1).url,
      'https://odp.test/api/v1/datasets?limit=10&offset=0&sort=latest_version_date&dir=desc',
    );
    assert.equal(fake.calls.length, callsBefore + 1);
    assert.equal(fake.calls.at(-1).init.method, 'GET');
    assert.match(fake.calls.at(-1).init.headers['user-agent'], /ched-cmo-search-api/);

    const second = await getJson(base, '/api/v1/odp/datasets?limit=10');
    assert.equal(second.res.status, 200);
    assert.equal(second.res.headers.get('x-cache'), 'HIT');
    assert.equal(fake.calls.length, callsBefore + 1);
    assert.deepEqual(second.body, first.body);

    const alias = await getJson(
      base,
      '/api/v1/odp/datasets?limit=10&offset=0&sort=latest_version_date&dir=desc',
    );
    assert.equal(alias.res.headers.get('x-cache'), 'HIT');
    assert.equal(fake.calls.length, callsBefore + 1);

    const otherLimit = await getJson(base, '/api/v1/odp/datasets?limit=20');
    assert.equal(otherLimit.res.headers.get('x-cache'), 'MISS');
    assert.equal(
      fake.calls.at(-1).url,
      'https://odp.test/api/v1/datasets?limit=20&offset=0&sort=latest_version_date&dir=desc',
    );

    const resources = await getJson(base, '/api/v1/odp/resources?dataset_id=41&limit=2');
    assert.equal(resources.res.status, 200);
    assert.equal(resources.body.data[0].id, 556);
    assert.equal(
      fake.calls.at(-1).url,
      'https://odp.test/api/v1/resources?limit=2&offset=0&dataset_id=41',
    );

    const publishers = await getJson(base, '/api/v1/odp/publishers?limit=10');
    assert.equal(publishers.body.data[0].name, 'Department of Education');
    const categories = await getJson(base, '/api/v1/odp/categories');
    assert.equal(categories.body.data[0].name, 'Education');
    const stats = await getJson(base, '/api/v1/odp/stats');
    assert.equal(stats.body.data.total_datasets, 45);
    const resource = await getJson(base, '/api/v1/odp/resources/556');
    assert.equal(resource.body.data.id, 556);

    const dataset1 = await getJson(base, '/api/v1/odp/datasets/41');
    assert.equal(dataset1.res.headers.get('x-cache'), 'MISS');
    assert.equal(dataset1.body.data.publisher.name, 'Department of Education');
    const dataset2 = await getJson(base, '/api/v1/odp/datasets/41');
    assert.equal(dataset2.res.headers.get('x-cache'), 'HIT');
  });

  await t.test('ODP validation happens before calling upstream', async () => {
    const callsBefore = fake.calls.length;
    const cases = [
      ['/api/v1/odp/datasets?limit=5', 'INVALID_QUERY', 'limit must be at least 10.'],
      ['/api/v1/odp/datasets?limit=101', 'INVALID_QUERY', 'limit must be at most 100.'],
      ['/api/v1/odp/datasets?limit=abc', 'INVALID_QUERY', 'limit must be an integer.'],
      ['/api/v1/odp/datasets?offset=-1', 'INVALID_QUERY', 'offset must be at least 0.'],
      [
        '/api/v1/odp/datasets?sort=bogus',
        'INVALID_QUERY',
        'sort must be one of: name, latest_version_date, size_bytes.',
      ],
      ['/api/v1/odp/datasets?dir=sideways', 'INVALID_QUERY', 'dir must be one of: asc, desc.'],
      [
        '/api/v1/odp/datasets?limit=10&limit=20',
        'INVALID_QUERY',
        'Query parameter "limit" may only be provided once.',
      ],
      ['/api/v1/odp/datasets?bogus=1', 'INVALID_QUERY', 'Unknown query parameter "bogus".'],
      ['/api/v1/odp/datasets?category_id=0', 'INVALID_QUERY', 'category_id must be greater than 0.'],
      ['/api/v1/odp/datasets?category_id=x', 'INVALID_QUERY', 'category_id must be an integer.'],
      ['/api/v1/odp/resources?limit=10', 'INVALID_QUERY', 'dataset_id is required.'],
      ['/api/v1/odp/datasets/abc', 'INVALID_PARAMETER', 'id must be an integer.'],
      ['/api/v1/odp/datasets/0', 'INVALID_PARAMETER', 'id must be greater than 0.'],
      ['/api/v1/odp/resources/abc', 'INVALID_PARAMETER', 'id must be an integer.'],
    ];

    for (const [path, code, message] of cases) {
      const { res, body } = await getJson(base, path);
      assert.equal(res.status, 400, path);
      assert.equal(body.success, false, path);
      assert.equal(body.error.code, code, path);
      assert.equal(body.error.message, message, path);
    }
    assert.equal(fake.calls.length, callsBefore, 'invalid ODP requests must not hit upstream');
  });

  await t.test('ODP upstream failures are normalized', async () => {
    const missing1 = await getJson(base, '/api/v1/odp/datasets/999');
    const missing2 = await getJson(base, '/api/v1/odp/datasets/999');
    assert.equal(missing1.res.status, 404);
    assert.equal(missing2.res.status, 404);
    assert.deepEqual(missing1.body, {
      success: false,
      error: { code: 'NOT_FOUND', message: 'Dataset not found' },
    });

    const zod = await getJson(base, '/api/v1/odp/publishers?search=zod');
    assert.equal(zod.res.status, 400);
    assert.deepEqual(zod.body, {
      success: false,
      error: {
        code: 'INVALID_QUERY',
        message: 'BetterGov ODP API rejected the query parameters.',
      },
    });
    assert.ok(!zod.text.includes('ZodError'));

    const network = await getJson(base, '/api/v1/odp/publishers?search=network');
    assert.equal(network.res.status, 502);
    assert.equal(network.body.error.code, 'UPSTREAM_UNAVAILABLE');

    const timeout = await getJson(base, '/api/v1/odp/publishers?search=timeout');
    assert.equal(timeout.res.status, 504);
    assert.equal(timeout.body.error.code, 'UPSTREAM_TIMEOUT');
    assert.match(timeout.body.error.message, /did not respond within 2s/);

    const boom = await getJson(base, '/api/v1/odp/publishers?search=boom');
    assert.equal(boom.res.status, 502);
    assert.equal(boom.body.error.code, 'UPSTREAM_ERROR');
    assert.match(boom.body.error.message, /HTTP 500/);

    const badJson = await getJson(base, '/api/v1/odp/publishers?search=bad-json');
    assert.equal(badJson.res.status, 502);
    assert.equal(badJson.body.error.code, 'UPSTREAM_INVALID_RESPONSE');

    const rateLimited = await getJson(base, '/api/v1/odp/categories?search=rate-limit');
    assert.equal(rateLimited.res.status, 429);
    assert.equal(rateLimited.res.headers.get('retry-after'), '42');
    assert.equal(rateLimited.res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(rateLimited.body, {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
        details: { limit: 60, windowMs: 60000, retryAfter: 42 },
      },
    });
  });

  await t.test('unknown routes, methods, CORS, and HEAD', async () => {
    const unknownCmo = await getJson(base, '/api/v1/nope');
    assert.equal(unknownCmo.res.status, 404);
    assert.deepEqual(unknownCmo.body, {
      error: { code: 'not_found', message: 'Route not found.' },
    });

    const unknownOdp = await getJson(base, '/api/v1/odp/nope');
    assert.equal(unknownOdp.res.status, 404);
    assert.deepEqual(unknownOdp.body, {
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found.' },
    });

    const preflightRes = await fetch(`${base}/api/v1/search`, { method: 'OPTIONS' });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(preflightRes.headers.get('access-control-allow-methods'), 'GET, HEAD, OPTIONS');
    assert.equal(preflightRes.headers.get('access-control-allow-headers'), 'Content-Type');

    const post = await getJson(base, '/api/v1/search?q=research', { method: 'POST' });
    assert.equal(post.res.status, 405);
    assert.equal(post.res.headers.get('allow'), 'GET, HEAD, OPTIONS');
    assert.equal(post.body.error.code, 'method_not_allowed');

    const postOdp = await getJson(base, '/api/v1/odp/datasets', { method: 'POST' });
    assert.equal(postOdp.res.status, 405);
    assert.equal(postOdp.body.success, false);

    const headRes = await fetch(`${base}/api/v1`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(await headRes.text(), '');
    assert.match(headRes.headers.get('content-type'), /^application\/json/);

    const staticMissing = await getJson(base, '/');
    assert.equal(staticMissing.res.status, 404);
    assert.match(staticMissing.text, /Not found/);
  });

  await t.test('D1 adapter runs the same corpus queries', async () => {
    const dbFile = join(fixtureRoot, 'backend', 'data', 'cmo.sqlite');
    const sqliteDb = new DatabaseSync(dbFile, { readOnly: true });
    const fakeD1 = createFakeD1(sqliteDb);

    try {
      const info = await loadD1CorpusInfo(fakeD1);
      assert.deepEqual(info, app.corpus.info);
      const d1Corpus = createD1Corpus(fakeD1, info);

      const searchParams = parseSearchParams(
        new URLSearchParams('q=scholarship&year=2024&limit=5'),
        info,
      );
      const found = await d1Corpus.search(searchParams);
      assert.equal(found.matching, 'all');
      assert.equal(found.results.length, 2);
      assert.equal(found.results[0].title, FIXTURE_DOCS[0].title);
      assert.equal(found.results[0].id, cmoIdFor(FIXTURE_DOCS[0].url));
      assert.match(found.results[0].snippet, /scholarship/i);
      assert.equal(found.results[0].score, 1);

      const anyParams = parseSearchParams(new URLSearchParams('q=engineering%20research'), info);
      const any = await d1Corpus.search(anyParams);
      assert.equal(any.matching, 'any');
      assert.equal(any.results.length, 3);

      const listParams = parseListParams(
        new URLSearchParams('year=2024&category=curriculum_program'),
        info,
      );
      const listed = await d1Corpus.list(listParams);
      assert.equal(listed.total, 1);
      assert.equal(listed.items[0].title, FIXTURE_DOCS[1].title);

      const docId = cmoIdFor(FIXTURE_DOCS[2].url);
      const document = await d1Corpus.getDocument(docId);
      assert.equal(document.cmo_reference, FIXTURE_DOCS[2].cmo_reference);
      assert.match(document.markdown, /# Research Journal Accreditation/);
      assert.match(document.plain_text, /accrediting research journals/);

      await assert.rejects(
        () => d1Corpus.getDocument('00000000-0000-5000-8000-000000000000'),
        (err) => err.status === 404 && err.code === 'not_found',
      );
    } finally {
      sqliteDb.close();
    }
  });

  await t.test('D1 SQL dump rebuilds an equivalent corpus', () => {
    const dbFile = join(fixtureRoot, 'backend', 'data', 'cmo.sqlite');
    const dump = buildD1Sql(dbFile);
    assert.equal(dump.count, 3);
    assert.ok(dump.statements > 20);
    assert.ok(dump.maxStatementBytes <= D1_MAX_STATEMENT_BYTES);
    assert.match(dump.sql, /INSERT INTO documents_fts\(documents_fts\) VALUES\('rebuild'\)/);

    const memory = new DatabaseSync(':memory:');
    try {
      memory.exec(dump.sql);
      assert.equal(memory.prepare('SELECT COUNT(*) AS n FROM documents').get().n, 3);
      assert.equal(memory.prepare('SELECT COUNT(*) AS n FROM meta').get().n, 8);
      const hits = memory
        .prepare(
          `SELECT d.id, d.title FROM documents_fts
           JOIN documents d ON d.rowid = documents_fts.rowid
           WHERE documents_fts MATCH '"scholarship"'
           ORDER BY bm25(documents_fts, 2.0, 6.0, 1.0)
           LIMIT 5`,
        )
        .all();
      assert.equal(hits[0].id, cmoIdFor(FIXTURE_DOCS[0].url));
      const docId = cmoIdFor(FIXTURE_DOCS[2].url);
      const row = memory
        .prepare('SELECT markdown, plain_text FROM documents WHERE id = ?')
        .get(docId);
      assert.match(row.markdown, /# Research Journal Accreditation/);
      assert.match(row.plain_text, /accrediting research journals/);
    } finally {
      memory.close();
    }
  });

  await t.test('Worker serves API routes from D1 and 404s non-API paths', async () => {
    const dbFile = join(fixtureRoot, 'backend', 'data', 'cmo.sqlite');
    const sqliteDb = new DatabaseSync(dbFile, { readOnly: true });
    const env = { DB: createFakeD1(sqliteDb) };
    try {
      const discovery = await worker.fetch(new Request('https://worker.test/api/v1'), env);
      assert.equal(discovery.status, 200);
      assert.equal(discovery.headers.get('access-control-allow-origin'), '*');
      const discoveryBody = await discovery.json();
      assert.equal(discoveryBody.dataset_details.cmo.records, 3);

      const search = await worker.fetch(
        new Request('https://worker.test/api/v1/search?dataset=cmo&q=scholarship&limit=5'),
        env,
      );
      assert.equal(search.status, 200);
      const searchBody = await search.json();
      assert.equal(searchBody.items.length, 2);
      assert.equal(searchBody.items[0].id, cmoIdFor(FIXTURE_DOCS[0].url));

      const docId = cmoIdFor(FIXTURE_DOCS[2].url);
      const fulltext = await worker.fetch(
        new Request(`https://worker.test/api/fulltext/cmo/${docId}`),
        env,
      );
      assert.equal(fulltext.status, 200);
      assert.equal(fulltext.headers.get('cache-control'), 'public, max-age=86400');
      const fulltextBody = await fulltext.json();
      assert.match(fulltextBody.text, /accrediting research journals/);

      const missing = await worker.fetch(new Request('https://worker.test/not-api'), env);
      assert.equal(missing.status, 404);
    } finally {
      sqliteDb.close();
    }
  });
});

test('D1 SQL chunks stay under the statement limit and preserve text', () => {
  const text = `${"'".repeat(13)}aé😀\n`.repeat(2500);
  const chunks = [...sqlTextChunks(text, 1000)];
  assert.ok(chunks.length > 1);
  assert.equal(chunks.join(''), text);
  const encoder = new TextEncoder();
  const originalBytes = encoder.encode(text).length;
  let chunkBytes = 0;
  for (const chunk of chunks) {
    chunkBytes += encoder.encode(chunk).length;
    const statement = `UPDATE documents SET markdown = markdown || '${chunk.replaceAll(
      "'",
      "''",
    )}' WHERE rowid = 1`;
    assert.ok(Buffer.byteLength(statement, 'utf8') <= 1000 + 120);
  }
  assert.equal(chunkBytes, originalBytes);
});
