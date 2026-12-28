const FIELDS = new Set([
  'code', 'title', 'lec', 'lab', 'lab_hours', 'rle_sl', 'rle_c', 'unit_hours',
  'units', 'prerequisite', 'co_requisite',
]);
const NOTE_KEYS = new Set([
  'program_slug', 'version_id', 'cmo_reference', 'term_index', 'term_label',
  'course_index', 'page', 'original_title', 'changes', 'reason',
]);
const MAX_BODY_BYTES = 32 * 1024;
const textEncoder = new TextEncoder();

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

function correctionKey(note) {
  return [note.program_slug, note.version_id, note.term_index, note.course_index].join('|');
}

function shortString(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function validValue(field, value) {
  if (value === null) return true;
  if (FIELDS.has(field) && ['lec', 'lab', 'lab_hours', 'rle_sl', 'rle_c', 'unit_hours', 'units'].includes(field)) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }
  return typeof value === 'string' && value.length <= 1000;
}

function validateNote(note) {
  if (!note || typeof note !== 'object' || Array.isArray(note)) return 'Correction note must be a JSON object.';
  if (Object.keys(note).some((key) => !NOTE_KEYS.has(key))) return 'Correction note contains an unsupported field.';
  if (!shortString(note.program_slug, 80) || !/^[a-z0-9-]+$/.test(note.program_slug)) return 'program_slug is invalid.';
  if (!shortString(note.version_id, 100) || !/^[a-z0-9-]+$/.test(note.version_id)) return 'version_id is invalid.';
  if (!shortString(note.cmo_reference, 200)) return 'cmo_reference is required.';
  if (!shortString(note.term_label, 200)) return 'term_label is required.';
  if (!Number.isInteger(note.term_index) || note.term_index < 0 || note.term_index > 100) return 'term_index is invalid.';
  if (!Number.isInteger(note.course_index) || note.course_index < 0 || note.course_index > 1000) return 'course_index is invalid.';
  if (note.page !== null && (!Number.isInteger(note.page) || note.page < 1 || note.page > 10000)) return 'page must be a positive integer or null.';
  if (typeof note.original_title !== 'string' || note.original_title.length > 500) return 'original_title is invalid.';
  if (!shortString(note.reason, 2000)) return 'reason is required and must be at most 2,000 characters.';
  if (!note.changes || typeof note.changes !== 'object' || Array.isArray(note.changes)) return 'changes must be an object.';
  const keys = Object.keys(note.changes);
  if (keys.length === 0 || keys.length > FIELDS.size) return 'changes must contain one or more supported course fields.';
  for (const key of keys) {
    if (!FIELDS.has(key)) return `Unsupported course field: ${key}.`;
    const change = note.changes[key];
    if (!change || typeof change !== 'object' || Array.isArray(change) || Object.keys(change).some((name) => name !== 'from' && name !== 'to')) {
      return `Change for ${key} must contain only from and to values.`;
    }
    if (!Object.hasOwn(change, 'from') || !Object.hasOwn(change, 'to') || !validValue(key, change.from) || !validValue(key, change.to)) {
      return `Change for ${key} has an invalid value.`;
    }
  }
  return null;
}

function parseCorrectionKey(raw) {
  let key;
  try {
    key = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const parts = key.split('|');
  if (parts.length !== 4 || !/^[a-z0-9-]{1,80}$/.test(parts[0]) || !/^[a-z0-9-]{1,100}$/.test(parts[1])) return null;
  if (!/^(0|[1-9]\d{0,2})$/.test(parts[2]) || !/^(0|[1-9]\d{0,3})$/.test(parts[3])) return null;
  return key;
}

async function matchesPassword(request, configuredPassword) {
  if (!configuredPassword) return false;
  const authorization = request.headers.get('authorization') || '';
  const match = /^Bearer ([\s\S]{1,1024})$/.exec(authorization);
  if (!match) return false;
  const [expected, supplied] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(configuredPassword)),
    crypto.subtle.digest('SHA-256', textEncoder.encode(match[1])),
  ]);
  const left = new Uint8Array(expected);
  const right = new Uint8Array(supplied);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export function createCurriculumEditsStore(db) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1 database binding is required.');
  return {
    async list() {
      const result = await db.prepare('SELECT payload FROM curriculum_edits ORDER BY updated_at DESC, id').all();
      return (result.results || []).map((row) => {
        try {
          return JSON.parse(row.payload);
        } catch {
          return null;
        }
      }).filter(Boolean);
    },
    async put(note) {
      const id = correctionKey(note);
      const payload = JSON.stringify({ ...note, id, updated_at: new Date().toISOString() });
      await db.prepare(
        'INSERT INTO curriculum_edits (id, payload, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
      ).bind(id, payload, JSON.parse(payload).updated_at).run();
      return JSON.parse(payload);
    },
    async delete(id) {
      const result = await db.prepare('DELETE FROM curriculum_edits WHERE id = ?1').bind(id).run();
      return Number(result.meta?.changes || 0) > 0;
    },
  };
}

export function createCurriculumEditsHandler({ store, password }) {
  return async function handleCurriculumEdits(request, pathname) {
    const basePath = '/api/v1/curricula/edits';
    if (pathname === basePath && request.method === 'GET') {
      if (!store) return error('curriculum_edits_unavailable', 'Shared curriculum editing storage is not configured.', 503);
      return json({ data: await store.list() });
    }

    if (pathname === basePath && request.method === 'POST') {
      if (!password) return error('curriculum_editing_not_configured', 'Shared curriculum editing is not configured yet.', 503);
      if (!(await matchesPassword(request, password))) return error('unauthorized', 'The curriculum editing password is incorrect.', 401);
      if (!store) return error('curriculum_edits_unavailable', 'Shared curriculum editing storage is not configured.', 503);
      const declaredLength = Number(request.headers.get('content-length') || 0);
      if (declaredLength > MAX_BODY_BYTES) return error('payload_too_large', 'Correction note is larger than the allowed limit.', 413);
      let note;
      try {
        const raw = await request.text();
        if (textEncoder.encode(raw).length > MAX_BODY_BYTES) return error('payload_too_large', 'Correction note is larger than the allowed limit.', 413);
        note = JSON.parse(raw);
      } catch {
        return error('invalid_json', 'Correction note must be valid JSON.', 400);
      }
      const problem = validateNote(note);
      if (problem) return error('invalid_correction', problem, 400);
      return json({ data: await store.put(note) }, 201);
    }

    const deleteMatch = /^\/api\/v1\/curricula\/edits\/([^/]+)$/.exec(pathname);
    if (deleteMatch && request.method === 'DELETE') {
      if (!password) return error('curriculum_editing_not_configured', 'Shared curriculum editing is not configured yet.', 503);
      if (!(await matchesPassword(request, password))) return error('unauthorized', 'The curriculum editing password is incorrect.', 401);
      if (!store) return error('curriculum_edits_unavailable', 'Shared curriculum editing storage is not configured.', 503);
      const id = parseCorrectionKey(deleteMatch[1]);
      if (!id) return error('invalid_correction_key', 'Correction key is invalid.', 400);
      const deleted = await store.delete(id);
      return json({ data: { id, deleted } }, deleted ? 200 : 404);
    }

    return null;
  };
}
