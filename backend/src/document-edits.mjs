const EDITABLE_FIELDS = new Set(['title', 'cmo_reference', 'year', 'category', 'source_url', 'markdown']);
const MAX_BODY_BYTES = 1_100_000;
const MAX_TEXT_LENGTH = 1_000_000;
const encoder = new TextEncoder();
const DOCUMENT_ID_RE = /^[a-zA-Z0-9._:-]{1,160}$/;

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'x-content-type-options': 'nosniff',
    },
  });
}

function error(code, message, status) {
  return json({ error: { code, message } }, status);
}

async function matchesPassword(request, configuredPassword) {
  if (!configuredPassword) return false;
  const match = /^Bearer ([\s\S]{1,1024})$/.exec(request.headers.get('authorization') || '');
  if (!match) return false;
  const [expected, supplied] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(configuredPassword)),
    crypto.subtle.digest('SHA-256', encoder.encode(match[1])),
  ]);
  const left = new Uint8Array(expected);
  const right = new Uint8Array(supplied);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

function validateEdit(edit) {
  if (!edit || typeof edit !== 'object' || Array.isArray(edit)) return 'Edit must be a JSON object.';
  if (Object.keys(edit).some((key) => !['id', 'changes', 'reason'].includes(key))) return 'Edit contains an unsupported field.';
  if (typeof edit.id !== 'string' || !DOCUMENT_ID_RE.test(edit.id)) return 'Document ID is invalid.';
  if (typeof edit.reason !== 'string' || !edit.reason.trim() || edit.reason.length > 2000) return 'A reason is required (up to 2,000 characters).';
  if (!edit.changes || typeof edit.changes !== 'object' || Array.isArray(edit.changes)) return 'Changes must be an object.';
  const fields = Object.keys(edit.changes);
  if (!fields.length || fields.some((field) => !EDITABLE_FIELDS.has(field))) return 'Choose one or more supported fields to edit.';
  for (const [field, value] of Object.entries(edit.changes)) {
    if (field === 'year') {
      if (!Number.isInteger(value) || value < 1900 || value > 2200) return 'Year must be between 1900 and 2200.';
    } else if (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH) {
      return `${field} must be text within the allowed length.`;
    }
    if (['title', 'cmo_reference', 'category'].includes(field) && !String(value).trim()) return `${field} cannot be blank.`;
    if (field === 'source_url' && value) {
      if (!/^https:\/\//i.test(value)) return 'Source URL must start with https://.';
      try {
        if (!new URL(value).hostname) return 'Source URL must include a valid hostname.';
      } catch {
        return 'Source URL must include a valid hostname.';
      }
    }
  }
  return null;
}

export function createDocumentEditsStore(db) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1 database binding is required.');
  return {
    async list() {
      const result = await db.prepare('SELECT payload FROM document_edits ORDER BY updated_at DESC, id').all();
      return (result.results || []).map((row) => {
        try { return JSON.parse(row.payload); } catch { return null; }
      }).filter(Boolean);
    },
    async get(id) {
      const row = await db.prepare('SELECT payload FROM document_edits WHERE id = ?1').bind(id).first();
      if (!row) return null;
      try { return JSON.parse(row.payload); } catch { return null; }
    },
    async put(edit) {
      const updated = { ...edit, updated_at: new Date().toISOString() };
      await db.prepare(
        'INSERT INTO document_edits (id, payload, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
      ).bind(edit.id, JSON.stringify(updated), updated.updated_at).run();
      return updated;
    },
    async delete(id) {
      const result = await db.prepare('DELETE FROM document_edits WHERE id = ?1').bind(id).run();
      return Number(result.meta?.changes || 0) > 0;
    },
  };
}

export function createDocumentEditsHandler({ store, password }) {
  const basePath = '/api/v1/document-edits';
  return async function handleDocumentEdits(request, pathname) {
    if (pathname === basePath && (request.method === 'GET' || request.method === 'HEAD')) {
      if (!store) return error('document_edits_unavailable', 'Shared document editing storage is unavailable.', 503);
      const edits = await store.list();
      return json({ data: edits.map(({ changes, ...edit }) => {
        const { markdown, ...summaryChanges } = changes || {};
        return { ...edit, changes: summaryChanges };
      }) });
    }
    if (pathname === basePath && request.method === 'POST') {
      if (!password) return error('document_editing_not_configured', 'Shared document editing is not configured.', 503);
      if (!(await matchesPassword(request, password))) return error('unauthorized', 'The editor password is incorrect.', 401);
      if (!store) return error('document_edits_unavailable', 'Shared document editing storage is unavailable.', 503);
      const declaredLength = Number(request.headers.get('content-length') || 0);
      if (declaredLength > MAX_BODY_BYTES) return error('payload_too_large', 'Edit is larger than the allowed limit.', 413);
      let edit;
      try {
        const raw = await request.text();
        if (encoder.encode(raw).length > MAX_BODY_BYTES) return error('payload_too_large', 'Edit is larger than the allowed limit.', 413);
        edit = JSON.parse(raw);
      } catch {
        return error('invalid_json', 'Edit must be valid JSON.', 400);
      }
      const problem = validateEdit(edit);
      if (problem) return error('invalid_edit', problem, 400);
      return json({ data: await store.put(edit) }, 201);
    }
    const match = /^\/api\/v1\/document-edits\/([^/]+)$/.exec(pathname);
    if (match && (request.method === 'GET' || request.method === 'HEAD')) {
      if (!store) return error('document_edits_unavailable', 'Shared document editing storage is unavailable.', 503);
      let id;
      try { id = decodeURIComponent(match[1]); } catch { return error('invalid_document_id', 'Document ID is invalid.', 400); }
      if (!DOCUMENT_ID_RE.test(id) || /^\.+$/.test(id)) return error('invalid_document_id', 'Document ID is invalid.', 400);
      const edit = await store.get(id);
      return edit ? json({ data: edit }) : error('document_edit_not_found', 'Document edit not found.', 404);
    }
    if (match && request.method === 'DELETE') {
      if (!password) return error('document_editing_not_configured', 'Shared document editing is not configured.', 503);
      if (!(await matchesPassword(request, password))) return error('unauthorized', 'The editor password is incorrect.', 401);
      if (!store) return error('document_edits_unavailable', 'Shared document editing storage is unavailable.', 503);
      let id;
      try { id = decodeURIComponent(match[1]); } catch { return error('invalid_document_id', 'Document ID is invalid.', 400); }
      if (!DOCUMENT_ID_RE.test(id) || /^\.+$/.test(id)) return error('invalid_document_id', 'Document ID is invalid.', 400);
      const deleted = await store.delete(id);
      return deleted
        ? json({ data: { id, deleted: true } })
        : error('document_edit_not_found', 'Document edit not found.', 404);
    }
    return null;
  };
}
