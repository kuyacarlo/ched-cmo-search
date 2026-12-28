import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiApp } from '../backend/src/app.mjs';

function createMemoryStore(initial = []) {
  const edits = new Map(initial.map((edit) => [edit.id, structuredClone(edit)]));
  return {
    async list() { return [...edits.values()].map((edit) => structuredClone(edit)); },
    async get(id) { return structuredClone(edits.get(id) || null); },
    async put(edit) {
      const saved = { ...structuredClone(edit), updated_at: '2026-12-28T00:00:00.000Z' };
      edits.set(edit.id, saved);
      return structuredClone(saved);
    },
    async delete(id) { return edits.delete(id); },
  };
}

function createApp(store = createMemoryStore(), password = 'secret') {
  return createApiApp({
    corpus: { info: { categories: [], years: { min: 2000, max: 2026 } } },
    odp: { discovery: () => ({}) },
    documentEdits: { store, password },
  });
}

async function request(app, path, { method = 'GET', body, token, headers: extraHeaders = {} } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  Object.assign(headers, extraHeaders);
  return app(new Request(`http://localhost${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
}

const savedEdit = {
  id: 'cmo-2025-1',
  changes: { title: 'Updated title', markdown: '# Full text', year: 2025 },
  reason: 'Corrected record',
  updated_at: '2026-12-27T00:00:00.000Z',
};

test('GET document edits strips markdown and retains other change fields', async () => {
  const app = createApp(createMemoryStore([savedEdit]));
  const response = await request(app, '/api/v1/document-edits');
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, [{
    id: savedEdit.id,
    changes: { title: 'Updated title', year: 2025 },
    reason: savedEdit.reason,
    updated_at: savedEdit.updated_at,
  }]);
});

test('HEAD document edits list returns 200', async () => {
  const response = await request(createApp(), '/api/v1/document-edits', { method: 'HEAD' });
  assert.equal(response.status, 200);
});

test('GET one document edit returns the full stored payload', async () => {
  const app = createApp(createMemoryStore([savedEdit]));
  const response = await request(app, `/api/v1/document-edits/${savedEdit.id}`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, savedEdit);
});

test('GET one missing document edit returns the standard error shape', async () => {
  const response = await request(createApp(), '/api/v1/document-edits/missing');
  assert.equal(response.status, 404);
  assert.deepEqual((await response.json()).error, {
    code: 'document_edit_not_found',
    message: 'Document edit not found.',
  });
});

test('GET and DELETE reject dot-only document IDs', async () => {
  const app = createApp();
  for (const method of ['GET', 'DELETE']) {
    const response = await request(app, '/api/v1/document-edits/%2E%2E%2E', {
      method,
      token: method === 'DELETE' ? 'secret' : undefined,
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'invalid_document_id');
  }
});

test('POST document edit rejects missing or incorrect authorization', async () => {
  const response = await request(createApp(), '/api/v1/document-edits', {
    method: 'POST',
    body: { id: 'cmo-1', changes: { title: 'Title' }, reason: 'Correction' },
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'unauthorized');
});

test('POST document edit rejects invalid edits', async () => {
  const response = await request(createApp(), '/api/v1/document-edits', {
    method: 'POST',
    token: 'secret',
    body: { id: 'cmo-1', changes: { unknown: 'value' }, reason: 'Correction' },
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_edit');
});

test('POST document edit rejects oversized declared content length', async () => {
  const response = await request(createApp(), '/api/v1/document-edits', {
    method: 'POST',
    token: 'secret',
    headers: { 'content-length': '1100001' },
  });
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, 'payload_too_large');
});

test('POST document edit rejects invalid source URLs', async () => {
  const response = await request(createApp(), '/api/v1/document-edits', {
    method: 'POST',
    token: 'secret',
    body: { id: 'cmo-1', changes: { source_url: 'https://' }, reason: 'Correction' },
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_edit');
});

test('POST document edit stores only submitted fields', async () => {
  const store = createMemoryStore();
  const response = await request(createApp(store), '/api/v1/document-edits', {
    method: 'POST',
    token: 'secret',
    body: { id: 'cmo-1', changes: { title: 'Title' }, reason: 'Correction' },
  });
  assert.equal(response.status, 201);
  assert.deepEqual((await response.json()).data.changes, { title: 'Title' });
  assert.deepEqual((await store.get('cmo-1')).changes, { title: 'Title' });
});

test('DELETE document edit rejects missing or incorrect authorization', async () => {
  const response = await request(createApp(createMemoryStore([savedEdit])), `/api/v1/document-edits/${savedEdit.id}`, {
    method: 'DELETE',
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'unauthorized');
});

test('DELETE missing document edit returns the standard error shape', async () => {
  const response = await request(createApp(), '/api/v1/document-edits/missing', {
    method: 'DELETE',
    token: 'secret',
  });
  assert.equal(response.status, 404);
  assert.deepEqual((await response.json()).error, {
    code: 'document_edit_not_found',
    message: 'Document edit not found.',
  });
});
