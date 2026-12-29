import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../backend/worker.mjs';

const TEXT = new TextEncoder().encode('PDF-BYTES-0123456789');
const ETAG = '"test-etag"';
const UPLOADED = new Date('2026-12-25T04:00:00Z');

function metaFor(key) {
  return {
    key,
    size: TEXT.length,
    httpEtag: ETAG,
    uploaded: UPLOADED,
    writeHttpMetadata(headers) {
      headers.set('content-type', 'application/pdf');
      headers.set('cache-control', 'public, max-age=31536000, immutable');
    },
  };
}

function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) return null;
  let start;
  let end;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) throw new Error('bad range (10039)');
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || start < 0 || start >= size || end < start) {
    throw new Error('range not satisfiable (10039)');
  }
  return { offset: start, length: end - start + 1 };
}

function createFakeBucket(objects) {
  return {
    async head(key) {
      return key in objects ? metaFor(key) : null;
    },
    async get(key, options = {}) {
      if (!(key in objects)) return null;
      const meta = metaFor(key);
      const rangeHeader = options.range instanceof Headers ? options.range.get('range') : null;
      const range = parseRange(rangeHeader, TEXT.length);
      if (range) {
        return {
          ...meta,
          range,
          body: TEXT.slice(range.offset, range.offset + range.length),
        };
      }
      return { ...meta, range: { offset: 0, length: TEXT.length }, body: TEXT };
    },
  };
}

const KEY = 'pdfs/2024/CMO-No.01-s2024.pdf';

test('Worker serves mirrored CMO PDFs from R2', async (t) => {
  const env = { PDFS: createFakeBucket({ [KEY]: TEXT, 'pdfs/2025/CMO-–-test.pdf': TEXT }) };

  await t.test('full GET', async () => {
    const res = await worker.fetch(
      new Request(`https://worker.test/cmo/2024/CMO-No.01-s2024.pdf`),
      env,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.equal(res.headers.get('etag'), ETAG);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-disposition'), /^inline; filename="/);
    assert.equal(res.headers.get('content-length'), String(TEXT.length));
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), TEXT);
  });

  await t.test('percent-encoded unicode filename', async () => {
    const path = `/cmo/2025/${encodeURIComponent('CMO-–-test.pdf')}`;
    const res = await worker.fetch(new Request(`https://worker.test${path}`), env);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /filename\*=UTF-8''CMO-%E2%80%93-test\.pdf/);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), TEXT);
  });

  await t.test('HEAD returns metadata and no body', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf', { method: 'HEAD' }),
      env,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-length'), String(TEXT.length));
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal((await res.arrayBuffer()).byteLength, 0);
  });

  await t.test('range GET returns 206 with Content-Range', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf', {
        headers: { range: 'bytes=2-5' },
      }),
      env,
    );
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), `bytes 2-5/${TEXT.length}`);
    assert.equal(res.headers.get('content-length'), '4');
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), TEXT.slice(2, 6));
  });

  await t.test('suffix range GET', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf', {
        headers: { range: 'bytes=-3' },
      }),
      env,
    );
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), `bytes ${TEXT.length - 3}-${TEXT.length - 1}/${TEXT.length}`);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), TEXT.slice(-3));
  });

  await t.test('unsatisfiable range returns 416', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf', {
        headers: { range: 'bytes=999-1000' },
      }),
      env,
    );
    assert.equal(res.status, 416);
    assert.equal(res.headers.get('content-range'), `bytes */${TEXT.length}`);
  });

  await t.test('If-None-Match returns 304', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf', {
        headers: { 'if-none-match': ETAG },
      }),
      env,
    );
    assert.equal(res.status, 304);
    assert.equal(res.headers.get('etag'), ETAG);
    assert.equal((await res.arrayBuffer()).byteLength, 0);
  });

  await t.test('legacy /cmo/:id deep link redirects to the canonical memo page', async () => {
    const dbEnv = {
      ...env,
      DB: {
        prepare() {
          return {
            bind(id) {
              return {
                async first() {
                  return id === '6059b89a-7856-5c95-b430-e640223da25c'
                    ? { id, year: 2024, cmo_no: '5', cmo_reference: 'CMO No. 05, Series of 2024' }
                    : null;
                },
              };
            },
          };
        },
      },
    };
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/6059b89a-7856-5c95-b430-e640223da25c'),
      dbEnv,
    );
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), 'https://worker.test/2024/05');

    const missing = await worker.fetch(
      new Request('https://worker.test/cmo/unknown-id'),
      env,
    );
    assert.equal(missing.status, 302);
    assert.equal(missing.headers.get('location'), 'https://worker.test/');
  });

  await t.test('missing object returns 404', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/2024/does-not-exist.pdf'),
      env,
    );
    assert.equal(res.status, 404);
    assert.match(await res.text(), /PDF not found/);
  });

  await t.test('rejects invalid paths, traversal, and non-PDF names', async () => {
    for (const path of [
      '/cmo/2024/notes.txt',
      '/cmo/2024/..%2Fsecret.pdf',
      '/cmo/2024/%2e%2e%5csecret.pdf',
      '/cmo/abcd/CMO.pdf',
      '/cmo/2024/',
    ]) {
      const res = await worker.fetch(new Request(`https://worker.test${path}`), env);
      assert.ok(res.status === 400 || res.status === 404, `${path} -> ${res.status}`);
    }
    const extra = await worker.fetch(
      new Request('https://worker.test/cmo/2024/sub/CMO.pdf'),
      env,
    );
    assert.equal(extra.status, 404);
  });

  await t.test('method restrictions and OPTIONS', async () => {
    const post = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf', { method: 'POST' }),
      env,
    );
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD, OPTIONS');

    const options = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf', { method: 'OPTIONS' }),
      env,
    );
    assert.equal(options.status, 204);
    assert.equal(options.headers.get('access-control-allow-origin'), '*');
  });

  await t.test('missing PDFS binding returns 503', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/cmo/2024/CMO-No.01-s2024.pdf'),
      {},
    );
    assert.equal(res.status, 503);
    assert.match(await res.text(), /PDF storage is not configured/);
  });
});
