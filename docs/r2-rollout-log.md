# R2 mirror rollout log — 2026-12-25 (UTC)

Chronological record of moving CMO PDF links off `legacy.ched.gov.ph` and onto
our own Cloudflare R2 bucket, served from `kurso.kuyacarlo.dev/cmo/...`.

## Timeline

| Time (UTC) | Event |
| --- | --- |
| ~04:24 | Verified R2 was enabled on the `magallanes` account (`04a311dd63265e896ca15a8e8124f144`); bucket list returned empty (previously API 403 code `10042`). |
| 04:27:11 | Created bucket `ched-cmo-pdfs` (APAC location hint, Standard storage, default jurisdiction) via Cloudflare API. |
| ~04:27:38 | Uploaded a small `probe.txt` with `wrangler r2 object put --remote`; confirmed the existing Wrangler OAuth session can write R2 even though `wrangler whoami` does not list an R2 scope. |
| ~04:28 | Launched three parallel OpenCode subagents (upload, Worker/API, frontend/links). All three returned `Free usage limit reached` without changing any repo files; lead took over and implemented the work directly. |
| ~04:29–04:30 | Implemented Worker R2 PDF route, R2 binding, API `pdf_url`, frontend `pdf` field and link switch, tests, and docs updates. |
| 04:29:01 | Started `node scripts/upload-r2.mjs --concurrency 8` from `idea` (PID 77635) to upload all local PDFs under `pdfs/<year>/<filename>.pdf`. |
| ~04:30 | Ran targeted tests (`node --test test/r2-worker.test.mjs test/search.test.mjs test/e2e-build.test.mjs test/api.test.mjs`): **30 pass, 0 fail**. Ran full `pnpm test`: **30 pass, 0 fail** across 8 test files. |
| 04:38:03 | Upload completed: **969/969 files, 0 failures**, **2,312,659,519 bytes (2.15 GiB)** in **542s**. Report: `.task/r2-upload-report.json` on `idea`. |
| ~04:38 | Verified bucket via Cloudflare API: **969 unique PDF objects**, total **2,312,659,519 bytes**, all `content-type: application/pdf` and `cache-control: public, max-age=31536000, immutable`; deleted `probe.txt`. |
| ~04:39 | Built and deployed with `pnpm deploy:cf`: Worker version ID `5b4002dd-4cdc-4ce7-b644-1b3860958c29`, custom domain `kurso.kuyacarlo.dev`, bindings `DB` (D1) and `PDFS` (R2 `ched-cmo-pdfs`). |
| ~04:39 | Live verification: home 200; `/data/cmo.json` has 969 records with `pdf` paths; API search returns `pdf_url`; mirror GET matches local SHA-256; HEAD/206 Range/404/traversal/unicode-path checks passed. |

## What changed

- `wrangler.jsonc`: added `PDFS` R2 binding (`ched-cmo-pdfs`) and `/cmo/*` to
  `assets.run_worker_first`.
- `backend/worker.mjs`: `/cmo/<year>/<percent-encoded-filename>.pdf` is handled
  before D1; streams R2 objects with Range/ETag support, immutable cache headers,
  safe `Content-Disposition`, HEAD/OPTIONS/405 handling, traversal rejection,
  416 handling, and 503 when the binding is missing.
- `backend/src/app.mjs`: adds `pdf_url` to search, list, detail, and fulltext
  responses while keeping `source_url` as the official CHED URL.
- `scripts/build-data.mjs`: emits `pdf: /cmo/<year>/<encoded-filename>` per
  record while keeping official `url`. `src/main.js` opens `r.pdf || r.url`.
- `index.html`, `README.md`, `backend/README.md`: copy updated to describe the
  mirrored R2 copy and official attribution.
- `scripts/upload-r2.mjs`: idempotent parallel uploader with retries and JSON
  report.
- `test/r2-worker.test.mjs` plus updates to `test/api.test.mjs` and
  `test/e2e-build.test.mjs`.

## Verification record

- Local build mapping: 969 records, 0 missing local files for derived `pdf`
  paths.
- `pnpm test`: 30 tests, 30 pass, 0 fail (includes `test/r2-worker.test.mjs`).
- R2 API list: 969 unique keys, 2,312,659,519 bytes, metadata correct.
- Live checks against `https://kurso.kuyacarlo.dev`:
  - `GET /` → 200; page mentions fast mirrored PDF copy.
  - `GET /data/cmo.json` → 969 records; first `pdf` is
    `/cmo/2000/CMO-No.01-s2000.pdf`; percent-encoded paths present.
  - `GET /api/v1/search?dataset=cmo&q=engineering&limit=1` → item includes
    `source_url` (CHED) and `pdf_url` (`/cmo/2017/...pdf`).
  - `GET /cmo/2000/CMO-No.01-s2000.pdf` → 200, 251,932 bytes, correct headers;
    SHA-256 `287a659fee54512755f8fa1788ab605c1d13693e5a3a70912fc6fd147d4099c6`
    matches the local `downloads/2000/CMO-No.01-s2000.pdf`.
  - `HEAD` same path → 200, `content-length: 251932`.
  - `Range: bytes=0-1023` on 62,214,640-byte `CMO-No.-13-S.-2023-BInd-Tech.pdf`
    → 206, `content-range: bytes 0-1023/62214640`, 1,024 bytes returned.
  - Unicode filename path (`…–…` encoded as `%E2%80%93`) → 206 with 100 bytes
    for a 0-99 range.
  - Missing object → 404; traversal `/cmo/2025/..%2Fsecret.pdf` → 400.

## Not verified / caveats

- Clicking was verified via built data (`pdf` paths) and deployed JS logic
  (`r.pdf || r.url`), plus live endpoint checks; no full browser click test was
  recorded.
- Mirrored PDFs remain CHED publications; the mirror copy is not an official
  CHED endpoint. Attribution and official `source_url` remain in the data/API.
- Upload script re-uploads all 969 files on rerun (no diff/skip logic), and took
  ~9 minutes with concurrency 8 from `idea`.
- Repo changes were committed locally on `idea`; not pushed to Forgejo unless
  requested. Working-tree changes to `data/cmo_index.*` and untracked OCR/fetch
  artifacts predate this task and were left untouched.
