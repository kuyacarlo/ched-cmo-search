# ched-cmo-search

Fast, client-side full-text search over **CHED Memorandum Orders (CMOs)**,
covering memoranda from **2000 through 2026** (~969 records). Inspired by the
juris.ph search experience: type a query, filter by year range and category,
click a result to open a fast mirrored PDF copy served from Cloudflare R2.
The official CHED URL remains on each record as `url` / `source_url`.

The site is static (no backend required for the UI). An optional **public API**
in `backend/` exposes the CMO corpus (FTS5 search + fulltext) and a validated
wrapper around the **BetterGov Open Data Portal API** on the same origin under
`/api/v1`. It runs locally on Node.js 22 built-ins or on Cloudflare Workers +
D1 + Static Assets; see [`backend/README.md`](backend/README.md).

## Stack

- **Vite** (vanilla JS, no framework) — fastest path to a static site.
- Search scoring lives in `src/search.js` as pure functions so it can be unit
  tested in Node without a DOM.
- Data pipeline: `scripts/build-data.mjs` converts the vendored
  `data/cmo_index.jsonl` into `public/data/cmo.json` at predev/prebuild time,
  adding a mirror `pdf` path for every record.
- Backend: Node.js 22 built-ins (`node:http` + `node:sqlite` FTS5, zero extra
  runtime dependencies), or Cloudflare Workers + D1 + R2 with Workers Static
  Assets. Mirrored PDFs are served from R2 at `/cmo/<year>/<filename>.pdf`
  with Range and ETag support.

## Develop

```sh
pnpm install
pnpm dev        # builds data bundle, then vite dev server
```

To run the API during frontend development (Vite proxies `/api` to `:8787`):

```sh
pnpm api:index  # build backend/data/cmo.sqlite from the corpus + Markdown
pnpm api:dev    # http://127.0.0.1:8787
```

## Build & test

```sh
pnpm test       # frontend tests + backend API tests (fixtures, no network)
pnpm build      # data bundle + vite production build -> dist/
pnpm preview    # serve dist/ locally
```

## Backend API

Requires **Node.js >= 22.5** (for `node:sqlite`) and the Markdown corpus under
`downloads/<year>/*.md` to build the full-text index.

```sh
pnpm api:index  # data/cmo_index.jsonl + downloads/*/*.md -> backend/data/cmo.sqlite
pnpm api        # serve /api/v1, /api/v1/odp, and dist/ if built (PORT=8787)
```

- `GET /api/v1` — discovery document (datasets, limits, sources, notice).
- `GET /api/v1/search?dataset=cmo&q=&year=&category=&limit=` — juris.ph-style
  search over CMO titles/references/fulltext (1–10 results, 2–500 char query).
- `GET /api/v1/documents` and `GET /api/v1/documents/{id}` — browse/metadata.
- `GET /api/fulltext/cmo/{id}` — plain-text full document + `source_url`.
- `GET /api/v1/odp/...` — cached wrapper for BetterGov ODP (`datasets`,
  `resources`, `publishers`, `categories`, `stats`, `ping`), with parameter
  validation derived from the vendored OpenAPI schema
  (`backend/odp-openapi.json`).

Full contract, cache/error behavior, and environment variables are in
[`backend/README.md`](backend/README.md).

### Cloudflare deployment

Live at <https://kurso.kuyacarlo.dev> (Worker + D1 + Static Assets from `dist/`,
same origin for UI and `/api/*`; `ched-cmo-search.kuyacarlo.workers.dev` remains
a workers.dev alias). To redeploy or refresh the D1 corpus from a machine with
the Markdown corpus:

```sh
pnpm api:index      # backend/data/cmo.sqlite from data/ + downloads/
pnpm api:d1-sql     # chunked SQL import under D1's 100 KB statement limit
pnpm api:d1-import  # wrangler d1 execute ched-cmo-search --remote --yes --file ...
pnpm deploy:cf      # pnpm build && wrangler deploy
```

`wrangler.jsonc` pins the Cloudflare account (magallanes), D1 database IDs, R2
binding `PDFS` (`ched-cmo-pdfs`), and the custom domain; details and CI notes
are in [`backend/README.md`](backend/README.md).

Mirror the PDF corpus to R2 (keys `pdfs/<year>/<filename>.pdf`) from a machine
that has `downloads/<year>/*.pdf` and Wrangler auth:

```sh
node scripts/upload-r2.mjs --concurrency 8
```

The upload is idempotent and writes `.task/r2-upload-report.json` with counts,
bytes, timing, and failures.

## Data provenance

The record index is vendored from
[`kuyacarlo/ched-cmo-data`](https://github.com/kuyacarlo/ched-cmo-data)
(archived repo), specifically:

- `data/cmo_index.jsonl` — one JSON object per CMO
- `data/cmo_index.csv` — same data, CSV form
- `data/manifest.json` — upstream generation metadata

Fields used: `year`, `cmo_no`, `cmo_reference`, `title`, `category`, `url`,
`file_size_bytes`, `page_count`, `is_ocr_needed`, `is_corrupted`, `status`.

Official URLs point at PDFs on `https://legacy.ched.gov.ph/`; those remain in
`url`/`source_url` for attribution and provenance. The site mirrors the same
PDFs in Cloudflare R2 and serves them at `/cmo/<year>/<filename>.pdf` so result
clicks do not depend on the legacy CHED host. The mirrored PDFs remain CHED
publications; the metadata and OCR/Markdown compilation is CC0 per the HF
dataset card. Categories in the data:
`administrative_governance`, `curriculum_program`, `curriculum_college`,
`scholarship_student_services`, `faculty_development`, `research_journals`.

## Refreshing the data

The upstream repo (`github.com/kuyacarlo/ched-cmo-data`) is archived, so
`scripts/refresh-data.mjs` is the successor ingestion path. It scrapes each
year's CMO listing page on `legacy.ched.gov.ph` (`/{year}-ched-memorandum-orders/`)
for CMO PDF anchors, parses the "CMO No. X, series of YYYY – Title" link text,
and appends records not already in the index.

```sh
node scripts/refresh-data.mjs                  # current year ± 2
node scripts/refresh-data.mjs --years 2026     # specific years
node scripts/refresh-data.mjs --dry-run        # preview, write nothing
pnpm data                                      # regenerate public/data/cmo.json
```

Scraped rows get `status: "new"`, keyword-guessed `category`, and null
`file_size_bytes`/`page_count` — review them (category especially) before
treating them as curated. Existing rows are never modified.

If a successor upstream index becomes available instead, replace
`data/cmo_index.jsonl` (and `.csv`/`manifest.json` for consistency), then
`pnpm build` regenerates `public/data/cmo.json`; commit source data + code.
`public/data/cmo.json` is a build artifact and is gitignored.

The UI pins data freshness: the header shows "Index covers through YYYY"
computed from the newest record, so users can distinguish a missing CMO
(data gap) from a search miss.

## Repo layout

```
data/cmo_index.jsonl   vendored upstream index (969 rows)
downloads/<year>/*.md  local OCR/Markdown corpus (not tracked; needed by backend index)
scripts/build-data.mjs JSONL -> public/data/cmo.json (adds mirror `pdf` paths)
scripts/upload-r2.mjs   upload downloads/<year>/*.pdf to R2 bucket ched-cmo-pdfs
scripts/refresh-data.mjs scrape CHED year pages -> new JSONL rows
src/search.js          pure search/filter/scoring (unit-tested)
src/main.js            DOM wiring, rendering, filters
src/style.css          styles
index.html             app shell
vite.config.js         Vite dev proxy for /api -> backend
backend/               Node API server + FTS5 indexer + ODP wrapper + OpenAPI schema
test/search.test.mjs   frontend test suite
test/api.test.mjs      backend API/integration tests (fixture corpus + fake ODP)
test/r2-worker.test.mjs Worker R2 PDF route tests (GET/HEAD/Range/ETag/errors)
```
