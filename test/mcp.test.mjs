import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApiApp } from '../backend/src/app.mjs';
import { notFound } from '../backend/src/errors.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const INFO = {
  schemaVersion: 1,
  builtAt: '2026-12-25T00:00:00.000Z',
  documents: 3,
  years: { min: 2020, max: 2024 },
  categories: ['curriculum_program', 'research_journals', 'scholarship_student_services'],
  source: 'https://legacy.ched.gov.ph/',
};

const DOCS = [
  {
    id: 'doc-1',
    year: 2024,
    cmo_no: '1',
    cmo_reference: 'CMO No. 01, Series of 2024',
    title: 'Scholarship Grants for Engineering Students',
    category: 'scholarship_student_services',
    source_url: 'https://legacy.ched.gov.ph/wp-content/uploads/2024/01/CMO-No.01-s2024.pdf',
    md_path: 'downloads/2024/CMO-No.01-s2024.md',
    markdown: '# Scholarship Grants\n\nAdopts **scholarship** policies for engineering students.',
    plain_text:
      'Scholarship Grants Adopts scholarship policies for engineering students and a fellowship.',
  },
  {
    id: 'doc-2',
    year: 2024,
    cmo_no: '2',
    cmo_reference: 'CMO No. 02, Series of 2024',
    title: 'Policies and Guidelines for the Bachelor of Engineering Technology (BET) Program',
    category: 'curriculum_program',
    source_url:
      'https://legacy.ched.gov.ph/wp-content/uploads/2024/02/CMO-No.-02-Series-of-2024.pdf',
    md_path: 'downloads/2024/CMO-No.-02-Series-of-2024.md',
    markdown: '# BET\n\nSets curriculum standards for engineering technology programs.',
    plain_text:
      'Policies and Guidelines for the Bachelor of Engineering Technology Program curriculum standards and institutional reports.',
  },
  {
    id: 'doc-3',
    year: 2020,
    cmo_no: '5',
    cmo_reference: 'CMO No. 05, Series of 2020',
    title: 'Research Journal Accreditation Guidelines',
    category: 'research_journals',
    source_url: 'https://legacy.ched.gov.ph/wp-content/uploads/2020/05/CMO-No.5-s2020.pdf',
    md_path: 'downloads/2020/CMO-No.5-s2020.md',
    markdown: '# Research Journal Accreditation\n\nAccreditation policies for research journals.',
    plain_text: 'Accreditation policies for research journals and publishing research outputs.',
  },
];

function summary(doc) {
  return {
    id: doc.id,
    year: doc.year,
    cmo_no: doc.cmo_no,
    cmo_reference: doc.cmo_reference,
    title: doc.title,
    category: doc.category,
    source_url: doc.source_url,
  };
}

function createFakeCorpus() {
  return {
    info: INFO,
    async search({ tokens, year, category, limit }) {
      const matches = (mode) =>
        DOCS.filter((doc) => {
          if (year !== null && doc.year !== year) return false;
          if (category !== null && doc.category !== category) return false;
          const haystack = `${doc.cmo_reference} ${doc.title} ${doc.plain_text}`.toLowerCase();
          const testToken = (token) => haystack.includes(token);
          return mode === 'all' ? tokens.every(testToken) : tokens.some(testToken);
        })
        .slice(0, limit)
        .map((doc) => ({
          id: doc.id,
          score: 1,
          cmo_reference: doc.cmo_reference,
          cmo_no: doc.cmo_no,
          year: doc.year,
          title: doc.title,
          category: doc.category,
          snippet: doc.plain_text.slice(0, 80),
          source_url: doc.source_url,
        }));

      let matching = 'all';
      let results = matches('all');
      if (results.length === 0 && tokens.length > 1) {
        matching = 'any';
        results = matches('any');
      }
      return { results, matching };
    },
    async list({ year, category, limit, offset }) {
      const filtered = DOCS.filter((doc) => {
        if (year !== null && year !== undefined && doc.year !== year) return false;
        if (category !== null && category !== undefined && doc.category !== category) return false;
        return true;
      }).sort((a, b) => b.year - a.year || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return {
        items: filtered.slice(offset, offset + limit).map(summary),
        total: filtered.length,
      };
    },
    async getDocument(id) {
      const doc = DOCS.find((entry) => entry.id === id);
      if (!doc) throw notFound('Document not found.');
      return { ...doc };
    },
    close: () => {},
  };
}

const fakeOdp = {
  discovery: () => ({ upstream: 'https://data.bettergov.ph', schema: 'ok' }),
  async request() {
    throw new Error('unexpected ODP request in MCP tests');
  },
};

const app = createApiApp({ corpus: createFakeCorpus(), odp: fakeOdp });

let nextId = 1;

async function postMcp(body, { headers = {}, raw = false, method = 'POST' } = {}) {
  const payload = raw ? body : JSON.stringify(body);
  const request = new Request('http://localhost/mcp', {
    method,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: method === 'GET' || method === 'HEAD' ? undefined : payload,
  });
  const response = await app(request);
  const text = await response.text();
  let json = null;
  if (text !== '') {
    try {
      json = JSON.parse(text);
    } catch {}
  }
  return { res: response, text, json };
}

async function rpc(method, params, extra = {}) {
  const id = nextId++;
  return postMcp({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }), ...extra });
}

function toolCall(name, args) {
  return rpc('tools/call', { name, arguments: args });
}

function parseToolPayload(json) {
  assert.equal(json.result.structuredContent, undefined);
  assert.ok(json.result.content.length >= 1);
  assert.equal(json.result.content[0].type, 'text');
  return JSON.parse(json.result.content[0].text);
}

function parseGetCmo(json) {
  const meta = parseToolPayload(json);
  if (meta.format === 'meta') {
    assert.equal(json.result.content.length, 1);
    return { meta, body: undefined };
  }
  assert.equal(json.result.content.length, 2);
  assert.equal(json.result.content[1].type, 'text');
  return { meta, body: json.result.content[1].text };
}

test('MCP endpoint: initialize, notifications, ping, and discovery', async (t) => {
  await t.test('initialize echoes supported protocol version', async () => {
    const { res, json } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^application\/json/);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(json.jsonrpc, '2.0');
    assert.deepEqual(json.result, {
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'ched-cmo-search', version: '1.0.0' },
    });
  });

  await t.test('initialize falls back to default protocol version', async () => {
    const withOld = await rpc('initialize', { protocolVersion: '2024-11-05' });
    assert.equal(withOld.json.result.protocolVersion, '2024-11-05');

    const withUnknown = await rpc('initialize', { protocolVersion: '1999-01-01' });
    assert.equal(withUnknown.json.result.protocolVersion, '2025-06-18');

    const withNone = await rpc('initialize', {});
    assert.equal(withNone.json.result.protocolVersion, '2025-06-18');
  });

  await t.test('notifications return 202 with an empty body', async () => {
    const response = await app(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      }),
    );
    assert.equal(response.status, 202);
    assert.equal(await response.text(), '');
    assert.equal(response.headers.get('access-control-allow-origin'), '*');

    const unknownNotification = await postMcp({
      jsonrpc: '2.0',
      method: 'notifications/cancelled',
      params: { requestId: 1 },
    });
    assert.equal(unknownNotification.res.status, 202);
    assert.equal(unknownNotification.text, '');
  });

  await t.test('ping returns an empty result object', async () => {
    const { res, json } = await rpc('ping');
    assert.equal(res.status, 200);
    assert.deepEqual(json.result, {});
  });

  await t.test('discovery advertises /mcp', async () => {
    const res = await app(new Request('http://localhost/api/v1'));
    const body = await res.json();
    assert.equal(body.endpoints.mcp, '/mcp');
    assert.equal(body.endpoints.bettergov, '/api/v1/odp');
  });

  await t.test('wrangler run_worker_first includes /mcp', () => {
    const config = readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8');
    assert.match(config, /"run_worker_first"\s*:\s*\[[^\]]*"\/mcp"/);
  });
});

test('MCP endpoint: tools/list schema and names', async () => {
  const { res, json } = await rpc('tools/list');
  assert.equal(res.status, 200);
  assert.deepEqual(
    json.result.tools.map((tool) => tool.name),
    ['search_cmos', 'search_ocr_text', 'get_cmo', 'list_categories', 'list_years'],
  );

  for (const tool of json.result.tools) {
    assert.equal(typeof tool.description, 'string');
    assert.ok(tool.description.length > 20);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(typeof tool.inputSchema.properties, 'object');
    assert.ok(Array.isArray(tool.inputSchema.required));
    assert.equal(tool.inputSchema.additionalProperties, false);
  }

  const searchSchema = json.result.tools[0].inputSchema;
  assert.deepEqual(searchSchema.required, ['query']);
  assert.equal(searchSchema.properties.query.type, 'string');
  assert.equal(searchSchema.properties.query.minLength, 2);
  assert.equal(searchSchema.properties.query.maxLength, 500);
  assert.equal(searchSchema.properties.limit.type, 'integer');
  assert.equal(searchSchema.properties.limit.minimum, 1);
  assert.equal(searchSchema.properties.limit.maximum, 10);
  assert.equal(searchSchema.properties.year.minimum, 2020);
  assert.equal(searchSchema.properties.year.maximum, 2024);
  assert.deepEqual(searchSchema.properties.category.enum, INFO.categories);

  assert.deepEqual(json.result.tools[1].inputSchema, searchSchema);

  const getCmoSchema = json.result.tools[2].inputSchema;
  assert.deepEqual(getCmoSchema.required, []);
  assert.deepEqual(getCmoSchema.anyOf, [{ required: ['id'] }, { required: ['cmo_reference'] }]);
  assert.deepEqual(Object.keys(getCmoSchema.properties).sort(), [
    'cmo_reference',
    'format',
    'id',
    'max_chars',
    'offset',
  ]);

  const repeat = await rpc('tools/list');
  assert.equal(
    JSON.stringify(repeat.json.result),
    JSON.stringify(json.result),
    'tools/list result must stay byte-identical for prefix caching',
  );
});

test('MCP endpoint: tools/call search_cmos and search_ocr_text', async (t) => {
  await t.test('search_cmos returns ranked items with derived urls and meta', async () => {
    const { res, json } = await toolCall('search_cmos', { query: 'scholarship' });
    assert.equal(res.status, 200);
    assert.equal(json.error, undefined);
    assert.equal(json.result.isError, undefined);
    const structured = parseToolPayload(json);
    assert.equal(structured.items.length, 1);
    assert.deepEqual(structured.meta, {
      query: 'scholarship',
      limit: 5,
      count: 1,
      matching: 'all',
    });
    const item = structured.items[0];
    assert.equal(item.id, 'doc-1');
    assert.equal(item.cmo_reference, 'CMO No. 01, Series of 2024');
    assert.equal(item.year, 2024);
    assert.equal(item.title, 'Scholarship Grants for Engineering Students');
    assert.equal(item.category, 'scholarship_student_services');
    assert.equal(item.score, 1);
    assert.ok(item.snippet.length > 0);
    assert.equal(item.source_url, DOCS[0].source_url);
    assert.equal(item.pdf_url, '/cmo/2024/CMO-No.01-s2024.pdf');
    assert.equal(item.url, '/api/v1/documents/doc-1');
    assert.match(structured.notice, /source_url/);
  });

  await t.test('search_cmos filters by year, category, and limit', async () => {
    const { json } = await toolCall('search_cmos', {
      query: 'engineering',
      year: 2024,
      category: 'curriculum_program',
      limit: 1,
    });
    const { items, meta } = parseToolPayload(json);
    assert.equal(meta.year, 2024);
    assert.equal(meta.category, 'curriculum_program');
    assert.equal(meta.limit, 1);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'doc-2');
    assert.equal(items[0].pdf_url, '/cmo/2024/CMO-No.-02-Series-of-2024.pdf');
  });

  await t.test('search falls back to any-token matching', async () => {
    const { json } = await toolCall('search_cmos', { query: 'scholarship accreditation' });
    const { items, meta } = parseToolPayload(json);
    assert.equal(meta.matching, 'any');
    assert.deepEqual(
      items.map((item) => item.id).sort(),
      ['doc-1', 'doc-3'],
    );
  });

  await t.test('search_ocr_text searches with the same contract', async () => {
    const { res, json } = await toolCall('search_ocr_text', { query: 'research journals' });
    assert.equal(res.status, 200);
    const { items, meta } = parseToolPayload(json);
    assert.equal(meta.query, 'research journals');
    assert.equal(meta.matching, 'all');
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'doc-3');
    assert.equal(items[0].pdf_url, '/cmo/2020/CMO-No.5-s2020.pdf');
  });

  await t.test('search validation errors are JSON-RPC -32602', async () => {
    const cases = [
      [{}, 'query must be a string'],
      [{ query: 'a' }, 'at least 2 characters'],
      [{ query: 'x'.repeat(501) }, '500 characters'],
      [{ query: 'scholarship', limit: 0 }, 'limit must be an integer from 1 through 10'],
      [{ query: 'scholarship', limit: 11 }, 'limit must be an integer from 1 through 10'],
      [{ query: 'scholarship', limit: 2.5 }, 'limit must be an integer'],
      [{ query: 'scholarship', year: 1999 }, 'year must be an integer from 2020 through 2024'],
      [{ query: 'scholarship', year: '2024' }, 'year must be an integer'],
      [{ query: 'scholarship', category: 'nope' }, 'category must be one of'],
      [{ query: 'scholarship', extra: true }, 'Unknown argument "extra"'],
    ];
    for (const [args, expected] of cases) {
      const { res, json } = await toolCall('search_cmos', args);
      assert.equal(res.status, 200);
      assert.equal(json.result, undefined);
      assert.equal(json.error.code, -32602);
      assert.match(json.error.message, new RegExp(expected));
    }
  });
});

test('MCP endpoint: tools/call get_cmo', async (t) => {
  await t.test('resolves by id and returns markdown only by default', async () => {
    const { res, json } = await toolCall('get_cmo', { id: 'doc-1' });
    assert.equal(res.status, 200);
    const { meta: structured, body } = parseGetCmo(json);
    assert.equal(structured.id, 'doc-1');
    assert.equal(structured.cmo_reference, 'CMO No. 01, Series of 2024');
    assert.equal(structured.cmo_no, '1');
    assert.equal(structured.year, 2024);
    assert.equal(structured.source_url, DOCS[0].source_url);
    assert.equal(structured.pdf_url, '/cmo/2024/CMO-No.01-s2024.pdf');
    assert.equal(structured.url, '/api/v1/documents/doc-1');
    assert.equal(structured.fulltext_url, '/api/fulltext/cmo/doc-1');
    assert.equal(structured.format, 'markdown');
    assert.equal(body, DOCS[0].markdown);
    assert.equal(structured.text, undefined);
    assert.equal(structured.markdown, undefined);
    assert.equal(structured.text_length, DOCS[0].plain_text.length);
    assert.equal(structured.truncated, false);
  });

  await t.test('supports format=text, format=meta, and offset/max_chars paging', async () => {
    const textRes = await toolCall('get_cmo', { id: 'doc-1', format: 'text', offset: 0, max_chars: 20 });
    const { meta: textPayload, body: textBody } = parseGetCmo(textRes.json);
    assert.equal(textPayload.format, 'text');
    assert.equal(textPayload.markdown, undefined);
    assert.equal(textBody, DOCS[0].plain_text.slice(0, 20));
    assert.equal(textPayload.truncated, true);
    assert.equal(textPayload.next_offset, 20);

    const metaRes = await toolCall('get_cmo', { id: 'doc-1', format: 'meta' });
    const { meta: metaPayload, body: metaBody } = parseGetCmo(metaRes.json);
    assert.equal(metaPayload.format, 'meta');
    assert.equal(metaBody, undefined);
    assert.equal(metaPayload.markdown, undefined);
    assert.equal(metaPayload.text, undefined);
    assert.equal(metaPayload.text_length, DOCS[0].plain_text.length);
  });

  await t.test('resolves by exact cmo_reference', async () => {
    const { json } = await toolCall('get_cmo', { cmo_reference: 'CMO No. 02, Series of 2024' });
    assert.equal(json.result.isError, undefined);
    const structured = parseToolPayload(json);
    assert.equal(structured.id, 'doc-2');
    assert.equal(structured.title, DOCS[1].title);
    assert.equal(structured.pdf_url, '/cmo/2024/CMO-No.-02-Series-of-2024.pdf');
  });

  await t.test('returns isError result when missing', async () => {
    const missingRef = await toolCall('get_cmo', { cmo_reference: 'CMO No. 99, Series of 2024' });
    assert.equal(missingRef.res.status, 200);
    assert.equal(missingRef.json.error, undefined);
    assert.equal(missingRef.json.result.isError, true);
    assert.equal(missingRef.json.result.content[0].type, 'text');
    assert.match(missingRef.json.result.content[0].text, /No CMO found for reference/);

    const missingId = await toolCall('get_cmo', { id: 'doc-unknown' });
    assert.equal(missingId.json.result.isError, true);
    assert.match(missingId.json.result.content[0].text, /Document not found/);

    const noYearRef = await toolCall('get_cmo', { cmo_reference: 'CMO No. 01' });
    assert.equal(noYearRef.json.result.isError, true);
  });

  await t.test('validates arguments', async () => {
    for (const args of [
      {},
      { id: '' },
      { cmo_reference: '   ' },
      { id: 'doc-1', format: 'html' },
      { id: 'doc-1', offset: -1 },
      { id: 'doc-1', max_chars: 0 },
      { id: 'doc-1', max_chars: 60000 },
      { id: 'doc-1', extra: 1 },
    ]) {
      const { json } = await toolCall('get_cmo', args);
      assert.equal(json.error.code, -32602);
    }
  });
});

test('MCP endpoint: tools/call list_categories and list_years', async (t) => {
  await t.test('list_categories returns compact counts by default and optional examples', async () => {
    const { res, json } = await toolCall('list_categories', {});
    assert.equal(res.status, 200);
    const structured = parseToolPayload(json);
    assert.equal(structured.total, INFO.categories.length);
    assert.deepEqual(
      structured.categories.map((category) => category.slug),
      INFO.categories,
    );
    const scholarship = structured.categories.find(
      (category) => category.slug === 'scholarship_student_services',
    );
    assert.equal(scholarship.count, 1);
    assert.equal(scholarship.examples, undefined);

    const withExamples = await toolCall('list_categories', { examples: 2 });
    const exPayload = parseToolPayload(withExamples.json);
    const exScholarship = exPayload.categories.find(
      (category) => category.slug === 'scholarship_student_services',
    );
    assert.equal(exScholarship.examples.length, 1);
    assert.equal(exScholarship.examples[0].id, 'doc-1');
    assert.equal(exScholarship.examples[0].title, DOCS[0].title);
  });

  await t.test('list_years returns every year with counts and total', async () => {
    const { res, json } = await toolCall('list_years', {});
    assert.equal(res.status, 200);
    const structured = parseToolPayload(json);
    assert.deepEqual(structured.years, [
      { year: 2020, count: 1 },
      { year: 2021, count: 0 },
      { year: 2022, count: 0 },
      { year: 2023, count: 0 },
      { year: 2024, count: 2 },
    ]);
    assert.equal(structured.total, 3);
  });

  await t.test('rejects unexpected arguments', async () => {
    const badCategories = await toolCall('list_categories', { limit: 1 });
    assert.equal(badCategories.json.error.code, -32602);
    const badExamples = await toolCall('list_categories', { examples: 4 });
    assert.equal(badExamples.json.error.code, -32602);
    const badYears = await toolCall('list_years', { year: 2024 });
    assert.equal(badYears.json.error.code, -32602);
  });
});

test('MCP endpoint: JSON-RPC errors', async (t) => {
  await t.test('parse error -32700 on invalid JSON', async () => {
    const { res, json } = await postMcp('{not json', { raw: true });
    assert.equal(res.status, 400);
    assert.equal(json.jsonrpc, '2.0');
    assert.equal(json.id, null);
    assert.equal(json.error.code, -32700);
  });

  await t.test('invalid request -32600', async () => {
    const cases = [
      [],
      null,
      'hello',
      { jsonrpc: '1.0', id: 1, method: 'ping' },
      { jsonrpc: '2.0', id: 1 },
      { jsonrpc: '2.0', id: { bad: true }, method: 'ping' },
    ];
    for (const body of cases) {
      const { res, json } = await postMcp(JSON.stringify(body), { raw: true });
      assert.equal(res.status, 400);
      assert.equal(json.error.code, -32600);
      assert.equal(json.id === null || typeof json.id === 'number', true);
    }
  });

  await t.test('unknown method -32601', async () => {
    const { res, json } = await rpc('resources/list');
    assert.equal(res.status, 200);
    assert.equal(json.jsonrpc, '2.0');
    assert.equal(json.error.code, -32601);
    assert.match(json.error.message, /Method not found/);
  });

  await t.test('invalid params -32602', async () => {
    const arrayParams = await postMcp({
      jsonrpc: '2.0',
      id: 0,
      method: 'tools/list',
      params: [],
    });
    assert.equal(arrayParams.json.error.code, -32602);

    const unknownTool = await toolCall('delete_everything', {});
    assert.equal(unknownTool.res.status, 200);
    assert.equal(unknownTool.json.error.code, -32602);
    assert.match(unknownTool.json.error.message, /Unknown tool: delete_everything/);

    const missingName = await rpc('tools/call', { arguments: {} });
    assert.equal(missingName.json.error.code, -32602);

    const badArgs = await rpc('tools/call', { name: 'list_years', arguments: [] });
    assert.equal(badArgs.json.error.code, -32602);
  });
});

test('MCP endpoint: GET, HEAD, OPTIONS, and API regression guards', async (t) => {
  await t.test('OPTIONS /mcp is a CORS preflight', async () => {
    const res = await app(new Request('http://localhost/mcp', { method: 'OPTIONS' }));
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    assert.match(res.headers.get('access-control-allow-headers'), /Content-Type/);
    assert.match(res.headers.get('access-control-allow-headers'), /Accept/);
    assert.equal(await res.text(), '');
  });

  await t.test('GET and HEAD /mcp return 405 with Allow', async () => {
    const get = await app(
      new Request('http://localhost/mcp', {
        method: 'GET',
        headers: { accept: 'application/json, text/event-stream, text/html' },
      }),
    );
    assert.equal(get.status, 405);
    assert.equal(get.headers.get('allow'), 'POST, OPTIONS');
    assert.match(get.headers.get('content-type'), /^application\/json/);
    const body = await get.json();
    assert.equal(body.error.code, 'method_not_allowed');

    const head = await app(new Request('http://localhost/mcp', { method: 'HEAD' }));
    assert.equal(head.status, 405);
    assert.equal(head.headers.get('allow'), 'POST, OPTIONS');
    assert.equal(await head.text(), '');

    const put = await app(
      new Request('http://localhost/mcp', { method: 'PUT', body: '{}' }),
    );
    assert.equal(put.status, 405);
    assert.equal(put.headers.get('allow'), 'POST, OPTIONS');
  });

  await t.test('existing /api method guard is unchanged', async () => {
    const options = await app(new Request('http://localhost/api/v1/search', { method: 'OPTIONS' }));
    assert.equal(options.status, 204);
    assert.equal(options.headers.get('access-control-allow-methods'), 'GET, HEAD, OPTIONS');

    const post = await app(new Request('http://localhost/api/v1/search?q=research', { method: 'POST' }));
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD, OPTIONS');
    const body = await post.json();
    assert.equal(body.error.code, 'method_not_allowed');
  });
});

test('MCP endpoint: initialize request/response example', async () => {
  const response = await postMcp(
    {
      jsonrpc: '2.0',
      id: 7,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'curl', version: '1.0' },
      },
    },
    { headers: { accept: 'application/json, text/event-stream' } },
  );
  assert.equal(response.res.status, 200);
  assert.equal(response.json.id, 7);
  assert.equal(response.json.result.serverInfo.name, 'ched-cmo-search');
  assert.equal(response.res.headers.get('content-type'), 'application/json; charset=utf-8');
});
