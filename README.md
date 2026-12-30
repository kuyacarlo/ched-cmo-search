# ched-cmo-search

Web frontend for **CHED Memorandum Orders (CMOs)**, with a linked program-curriculum library, built to the Stitch mockups under `mockups/stitch/`. The dark-slate app reads the public API on the same origin: discovery stats, full-text OCR search, browse with year/category filters, a full-text document reader, category and year indexes, curriculum tables extracted from PSG CMOs, a live JSON API explorer, and an MCP setup/status page. PDF links use the fast mirrored copy served from Cloudflare R2 when the deployment provides it, falling back to the official CHED URL (`source_url`).

The API and UI ship together on one origin: Node.js 22 built-ins (`node:http` + `node:sqlite` FTS5) locally, or Cloudflare Workers + D1 + R2 + Static Assets in production (`https://kurso.kuyacarlo.dev`). See [`backend/README.md`](backend/README.md) for the full contract.

## Routes

| Route | Screen |
| --- | --- |
| `/` | Home & Browse: discovery stats, search panel, year/category chips, browse cards (`/api/v1/documents`, 8 per page, Load more, newest/oldest sort) |
| `/YYYY/NN` | Dedicated memorandum order page (e.g. `/2026/07` for CMO No. 07, Series of 2026): full-text/PDF reader, citation, and source link; aliases `/cmo/:id` and legacy `/memorandum-orders` redirect here or to Home search |
| `/categories` | Policy categories with live counts, representative CMOs, and links to filtered orders |
| `/year-index` | All series years with live counts, derived peak year, and a year spotlight (`?year=`) |
| `/full-text` | Full-text search via `/api/v1/search` (`?q=&year=&category=`), highlighted snippets, example chips, 10-result API cap note |
| `/curricula` | Kolehiyo program index, course tables by term, source CMO links, and password-protected shared correction editor (`?program=<slug>`) |
| `/public-api` | Live request explorer against `/api/v1/search`, curl/JS snippets using the current origin, copy buttons, endpoint reference |
| `/api/docs` | Fullscreen Scalar API Reference over `/openapi.json` (interactive client, code samples, schemas) |
| `/mcp-server` | MCP server status, client setup commands, and tools; probes `/mcp` with an `initialize` request |

Unknown paths render a 404 screen. Deep links work through the History API and server SPA fallback (Worker Static Assets and the Node server's `index.html` fallback).

## Frontend architecture

Vanilla JS + Vite, no framework and no new runtime dependencies.

```
index.html            document shell, fonts, Material Symbols
src/main.js           shell, theme, mobile nav, History API routing, view mounting
src/api.js            API boundary: URL builders, fetch/error parsing, normalization, PDF fallback, MCP probe
src/router.js         route matching, query parsing/building, nav mapping
src/markdown.js       escape-first Markdown -> HTML renderer, plain-text fallback, query highlighting
src/catalog.js        category labels/descriptions and number/date formatters
src/store.js          cached discovery, category/year counts, lists, documents, MCP probe
src/ui.js             DOM/copy/status helpers
src/views/*.js        one mount function per screen (home, orders, categories, years, fulltext, api, mcp, not-found)
src/style.css         dark-slate design tokens from the mockups, light theme tokens, responsive layout
src/search.js         original pure metadata search (kept intact; exercised by existing tests)
```

- **API contract.** `src/api.js` uses same-origin relative URLs; `/public-api` is the live request explorer and `/api/docs` is the fullscreen Scalar API Reference against `/openapi.json` (served as a static page from `public/api/docs/`). Search always sends `dataset=cmo`, requires `q` (2–500 chars), accepts `year`/`category`/`limit` (1–10), and has no offset. Browse uses `/api/v1/documents` (`limit` 1–100, `offset`, `meta.total`). Document text comes from `/api/v1/documents/{id}` (`markdown`), falling back to `fulltext_url` plain text when markdown is empty.
- **PDF links.** Records use `pdf_url` (mirrored copy at `/cmo/<year>/<file>.pdf`) when the deployment provides it, otherwise `source_url` (official CHED PDF on `legacy.ched.gov.ph`).
- **Numbers.** Stats, footer counts, category counts, year counts, totals, OCR character counts, and query timing all come from the API. The frontend does not hardcode record totals, year ranges, or OCR character totals.
- **Safety.** All backend text is escaped; Markdown is rendered by an escape-first parser that allows only http(s)/mailto/relative links. `src/markdown.js` and `src/api.js` are unit-tested against XSS and error payloads.
- **Theme and mobile.** Dark is the default; the header moon/sun button toggles a light token set (`data-theme="light"`, persisted in `localStorage`). Below `64rem` the primary nav collapses into a working mobile menu.
- **Deep links.** Filters, queries, years, categories, and the selected document ID are reflected in the URL and restored on load and `popstate`.

### MCP server

`POST /mcp` is a stateless Streamable HTTP MCP endpoint (JSON-RPC 2.0) for the CMO corpus, served by the same Node/Worker app as the JSON API. Tools: `search_cmos`, `search_ocr_text`, `get_cmo`, `list_categories`, `list_years`. `/mcp-server` probes it with an initialize request and shows the live server URL, client setup commands in a hover/focus popover, and the tool list. See [`backend/README.md`](backend/README.md) for protocol and tool schemas.

## Develop

```sh
pnpm install

# local API (requires downloads/<year>/*.md for the full-text index)
pnpm api:index
pnpm api:dev            # http://127.0.0.1:8787

# frontend dev server; Vite proxies /api to API_PROXY_TARGET (default http://127.0.0.1:8787)
pnpm dev                # http://127.0.0.1:5173
```

`API_PROXY_TARGET` selects another HTTP API origin, for example a staging server. `pnpm preview` proxies `/api` the same way. The built `dist/` is served by the Node backend (`pnpm api`) or by Workers Static Assets in production.

`predev`/`prebuild`/`pretest` still run `scripts/build-data.mjs` to write `public/data/cmo.json`; the current UI does not fetch that file, but the existing `test/search.test.mjs` and `test/e2e-build.test.mjs` suites still validate the legacy bundle, `src/search.js`, and derived mirror `pdf` paths.

## Build & test

```sh
pnpm test       # existing frontend + backend tests plus src/{api,router,markdown,catalog} unit tests
pnpm build      # data bundle + Vite production build -> dist/
pnpm preview    # serve dist/ locally (with /api proxy)
```

New pure-module tests:

- `test/frontend-api.test.mjs` — URL builders, response normalization, PDF fallback, error parsing, fetch boundary, MCP probe.
- `test/router.test.mjs` — route matching (including `/cmo/:id`), query helpers, nav mapping.
- `test/markdown.test.mjs` — headings, lists, blockquotes, links, code, XSS payloads, highlighting, plain-text fallback.
- `test/catalog.test.mjs` — category labels/order and formatters.

`test/r2-worker.test.mjs` covers the Worker R2 PDF route (GET/HEAD/Range/ETag/errors).

## Backend API

The backend exposes the CMO corpus and a validated BetterGov ODP wrapper on `/api/v1` (see [`backend/README.md`](backend/README.md)):

- `GET /api/v1` — discovery (dataset records/years/categories, limits, endpoints, notice).
- `GET /api/v1/search?dataset=cmo&q=&year=&category=&limit=` — FTS5 search, 1–10 results, `meta.matching` (`all`/`any`).
- `GET /api/v1/documents` and `GET /api/v1/documents/{id}` — browse list (`meta.total`) and document markdown/metadata.
- `GET /api/v1/fulltext/cmo/{id}` (alias `/api/fulltext/cmo/{id}`) — plain-text full document.
- `GET /cmo/<year>/<filename>.pdf` — mirrored CMO PDF from R2 (Range and ETag supported).
- `POST /mcp` — stateless Streamable HTTP MCP endpoint (JSON-RPC 2.0; initialize, tools/list, tools/call).
- `GET /api/v1/odp/...` — cached BetterGov Open Data Portal wrapper.

### Cloudflare deployment

Live at <https://kurso.kuyacarlo.dev> (Worker + D1 + R2 + Static Assets from `dist/`, same origin for UI, `/api/*`, and `/cmo/*`; `ched-cmo-search.kuyacarlo.workers.dev` remains a workers.dev alias).

Operations run on GitHub (`https://github.com/kuyacarlo/ched-cmo-search`): `.github/workflows/ci.yml` runs tests/build/dry-run on pushes and PRs, and `.github/workflows/deploy.yml` tests, builds, and deploys `main` to Cloudflare Workers. The deploy workflow requires repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The old Forgejo CI workflow is removed; Forgejo is only a backup remote.

To refresh the D1 corpus manually from a machine with the Markdown corpus, or to deploy locally as a fallback:

```sh
pnpm api:index      # backend/data/cmo.sqlite from data/ + downloads/
pnpm api:d1-sql     # chunked SQL import under D1's 100 KB statement limit
pnpm api:d1-import  # wrangler d1 execute ched-cmo-search --remote --yes --file ...
pnpm deploy:cf      # pnpm build && wrangler deploy
```

`wrangler.jsonc` pins the Cloudflare account (magallanes), D1 database IDs, R2 binding `PDFS` (`ched-cmo-pdfs`), and the custom domain; details and CI notes are in [`backend/README.md`](backend/README.md).

Mirror the PDF corpus to R2 (keys `pdfs/<year>/<filename>.pdf`) from a machine that has `downloads/<year>/*.pdf` and Wrangler auth:

```sh
node scripts/upload-r2.mjs --concurrency 8
```

The upload is idempotent and writes `.task/r2-upload-report.json` with counts, bytes, timing, and failures.

## Data provenance

### Curriculum library

The `/curricula` section ships the Kolehiyo reviewed snapshot under `public/curricula/`: 10 extracted programs, 579 course rows, and one tracked placeholder. Its source coverage is labeled 2015–2026; it is not a complete historical curriculum catalog. The page links each curriculum to its CHED source PDF and provides an editable Excel workbook and a standalone audit workbook.

Corrections are stored as a shared overlay in D1, separate from extracted source data. Configure once before deploying:

```sh
pnpm exec wrangler d1 migrations apply ched-cmo-search --remote
pnpm exec wrangler secret put CURRICULUM_EDIT_PASSWORD
```

The secret command prompts privately for the password. On `/curricula`, open a program, use **Suggest edit** on a row, enter the source checked value, explain the reason, and enter the editor password. Saved corrections appear to every visitor with a draft marker; remove a correction with the same password. The UI can export the current corrections as JSON for review or archiving. The overlay does not rewrite Kolehiyo's curated extraction files or the source PDFs.

### Historical CMO coverage

The metadata index contains 1,247 CHED issuances from 1994–2026: 1,207 Memorandum Orders and 40 Commission Orders. New source records are listed in `data/corpus-source-manifest.json`; local PDFs and OCR outputs under `downloads/` are not committed. OCR Markdown and the SQLite/D1 search index for these 278 added records still need to be rebuilt on the idea node before the expanded count is live. CMO No. 25 of 2026 remains an unresolved numbering gap: no source link was found in the checked CHED/CPU indexes, so it is not counted as a missing PDF.

On the OCR-capable idea node, finish the added corpus with:

```sh
python3 scripts/ocr-corpus.py --source-manifest data/corpus-source-manifest.json --max-pages 0 --jobs 4
python3 scripts/ocr-to-markdown.py
pnpm api:index
```

Then verify the local API and regenerate/import D1 and mirror PDFs following the sequencing in the handoff before deploying.

The record index is vendored from [`kuyacarlo/ched-cmo-data`](https://github.com/kuyacarlo/ched-cmo-data) (archived repo): `data/cmo_index.jsonl`, `data/cmo_index.csv`, and `data/manifest.json`. Official URLs point at PDFs on `https://legacy.ched.gov.ph/`; those remain as `source_url` for attribution. The site mirrors the same PDFs in Cloudflare R2 and serves them at `/cmo/<year>/<filename>.pdf`; mirrored PDFs remain CHED publications, and the metadata/OCR-Markdown compilation is CC0 per the HF dataset card. Categories: `administrative_governance`, `curriculum_program`, `curriculum_college`, `scholarship_student_services`, `faculty_development`, `research_journals`.

`scripts/refresh-data.mjs` scrapes year listing pages on `legacy.ched.gov.ph` and appends new records (keyword-guessed category, null size/pages) for review.

## Repo layout

```
index.html                 app shell (fonts, #app)
src/                       frontend app modules and views (see architecture above)
src/ui.js                  plain inline SVG stroke icons
src/style.css              design tokens, anti-slop accessibility rules, responsive layout
mockups/stitch/            Stitch mockup HTML + design system (visual spec)
backend/                   Node/Worker API implementation, MCP server, R2 PDF route
public/openapi.json        OpenAPI 3.1 contract rendered by Scalar
public/api/docs/index.html fullscreen Scalar API Reference page served at /api/docs
public/scalar-standalone.js  Scalar API Reference standalone bundle (MIT; see adjacent LICENSE)
public/favicon.svg         site icon
public/og-image.png        Open Graph preview image (generated; 1200x630)
design/og-card.html        source for the OG card (HTML + inline SVG illustration)
scripts/generate-og.py     render design/og-card.html -> public/og-image.png
data/                      vendored metadata index
scripts/build-data.mjs     JSONL -> public/data/cmo.json (adds mirror `pdf` paths)
scripts/upload-r2.mjs      upload downloads/<year>/*.pdf to R2 bucket ched-cmo-pdfs
scripts/refresh-data.mjs   scrape CHED year pages -> new JSONL rows
downloads/                 local OCR/Markdown/PDF corpus (not tracked; needed for api:index and R2 upload)
test/                      frontend, pure-module, backend/API, MCP, OpenAPI, and R2 Worker tests
```
