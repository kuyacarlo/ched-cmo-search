# Backend API: CHED CMO corpus + BetterGov ODP wrapper

A small public API served with Node.js 22 built-ins only
(`node:http`, `node:sqlite`/FTS5, global `fetch`). It also runs on Cloudflare
Workers with D1 (SQLite) and Workers Static Assets, serving the API and the
static UI from one origin. No runtime npm dependencies are added.

It exposes three surfaces on the same origin:

1. **CHED CMO corpus** — full-text search, browse, and fulltext endpoints
   modeled on the [`juris.ph`](https://juris.ph) public API contract
   (`/api/v1` discovery doc, `/api/v1/search`, `/api/fulltext/{type}/{id}`).
2. **BetterGov Open Data Portal (ODP)** — a validated, cached wrapper around
   `https://data.bettergov.ph/api/v1`, with routes and query validation derived
   from the vendored OpenAPI 3.1 schema in `backend/odp-openapi.json`.
3. **MCP endpoint** — a stateless Streamable HTTP Model Context Protocol server
   at `POST /mcp` exposing the corpus as MCP tools (JSON-RPC 2.0).
4. **Curriculum correction overlay** — public read of Kolehiyo correction notes
   and password-gated create/update/delete operations stored in D1.

Requires **Node.js >= 22.5** for `node:sqlite`.

## Quick start

```sh
pnpm install

# Build backend/data/cmo.sqlite from data/cmo_index.jsonl + downloads/<year>/*.md
pnpm api:index

# Serve the API (and dist/ too, when a Vite build exists)
pnpm api                 # http://127.0.0.1:8787

# Development: one process for API, one for Vite (proxying /api -> :8787)
pnpm api:dev
pnpm dev
```

`vite.config.js` proxies `/api` to `http://127.0.0.1:8787` by default. Set
`API_PROXY_TARGET` if the API runs elsewhere. `pnpm build` + `pnpm api` serves
the UI and API from the same origin, matching the juris.ph production shape.

The SQLite index is generated and gitignored at `backend/data/cmo.sqlite`. The
index build needs both `data/cmo_index.jsonl` (metadata) and the Markdown corpus
under `downloads/<year>/*.md`. If the Markdown files are not present, the build
fails loudly instead of indexing metadata-only records.

## Cloudflare Workers + D1

Production runs at <https://kurso.kuyacarlo.dev> (Workers.dev alias:
`ched-cmo-search.kuyacarlo.workers.dev`). `/api/*` and `/mcp` requests go to
`backend/worker.mjs` (Worker bound to the D1 database `ched-cmo-search` as
`DB`); `/cmo/*` requests are served by the same Worker from the R2 bucket
`ched-cmo-pdfs` bound as `PDFS`; every other path is served from `dist/` by
Workers Static Assets with single-page-application fallback. `wrangler.jsonc`
pins the target account, D1 database IDs, the R2 binding, `run_worker_first`
for `/api`, `/api/*`, `/cmo/*`, and `/mcp`, and the custom domain
`kurso.kuyacarlo.dev`.

The curriculum correction table is created by the configured D1 migration. Apply
it and set the Worker secret before enabling edits:

```sh
pnpm exec wrangler d1 migrations apply ched-cmo-search --remote
pnpm exec wrangler secret put CURRICULUM_EDIT_PASSWORD
```

`GET /api/v1/curricula/edits` returns the shared correction overlay. `POST` to
that path with a JSON correction and `Authorization: Bearer <password>` saves
one. `DELETE /api/v1/curricula/edits/{correction-key}` removes it, where the
URL-encoded key joins the program slug, version ID, term index, and course index
with `|`. The password comes from the Worker secret and is never bundled into
the frontend. Corrections overlay the curriculum UI; they do not rewrite the
source extraction files.

CMO document edits use the same D1-backed overlay and password.
`GET /api/v1/document-edits` returns edit metadata and change fields without
Markdown; `GET /api/v1/document-edits/{id}` returns the full stored edit,
including Markdown. `POST /api/v1/document-edits` accepts one edit with a
Bearer editor password and stores only the submitted `changes` fields.
`DELETE /api/v1/document-edits/{id}` clears an edit and requires the same
password.

Mirrored PDFs live in R2 under keys `pdfs/<year>/<filename>.pdf`; upload them
from a machine with the local PDF corpus and Wrangler credentials:

```sh
node scripts/upload-r2.mjs --concurrency 8
```

The Worker and Node server share `src/app.mjs` (HTTP contract, parameter
validation, response shaping), `src/cmo.mjs` (limits and SQL), and `src/odp.mjs`
(schema-derived ODP wrapper). Only the corpus adapter differs:
`src/sqlite-corpus.mjs` on Node and `src/d1-corpus.mjs` on D1.

To rebuild the corpus in D1 from a machine that has the Markdown corpus
(`downloads/`) and Wrangler credentials for the account:

```sh
pnpm api:index       # build backend/data/cmo.sqlite from data + downloads/
pnpm api:d1-sql      # generate backend/data/d1-import.sql from that SQLite file
pnpm api:d1-import   # wrangler d1 execute ched-cmo-search --remote --yes --file ...
pnpm deploy:cf       # pnpm build && wrangler deploy
```

D1 rejects SQL statements over 100 KB, so `backend/d1-dump.mjs` inserts each
document with empty text columns, appends `markdown` and `plain_text` in
chunks via `UPDATE ... SET col = col || '...'`, then runs the FTS5 `rebuild`.
For the expanded 1,247-record corpus, after OCR Markdown has been generated,
this produces chunked statements below D1's 100 KB per-statement limit. The dump is gitignored and generated on demand; CI
neither needs `downloads/` nor D1, since the fixture tests exercise the D1
adapter, the dump round-trip, and the Worker entry point.

Wrangler note: the repo pins `account_id` (magallanes) and `database_id` in
`wrangler.jsonc`, so the CLI targets that account even when the default OAuth
profile lists another account first. For explicit selection use
`wrangler ... --profile magallanes`; in CI set `CLOUDFLARE_API_TOKEN` (D1 +
Workers edit) and `CLOUDFLARE_ACCOUNT_ID=04a311dd63265e896ca15a8e8124f144`.
Free-tier D1 allows 500 MB storage, 5M rows read and 100k rows written per day;
the corpus database is ~75 MB.

Importing the SQL drops and recreates `documents`, `documents_fts`, and `meta`,
so rerun `api:index`, `api:d1-sql`, and `api:d1-import` together whenever the
corpus changes.

## CMO corpus endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1` | Discovery document: datasets, limits, sources, notice. |
| `GET` | `/api/v1/search` | FTS5 search. Params: `dataset=cmo`, `q`, `year`, `category`, `limit`. |
| `GET` | `/api/v1/documents` | Browse documents. Params: `year`, `category`, `limit`, `offset`. |
| `GET` | `/api/v1/documents/{id}` | Document metadata plus Markdown body and text length. |
| `GET` | `/api/fulltext/cmo/{id}` | `{ "text": "...", "source_url": "...", "pdf_url": "..." }` in plain text (alias: `/api/v1/fulltext/cmo/{id}`). |
| `GET`/`HEAD` | `/cmo/{year}/{filename}.pdf` | Mirrored CHED PDF from R2 (supports `Range`, `If-Range`, `If-None-Match`, immutable cache). |
| `POST` | `/mcp` | Stateless MCP Streamable HTTP JSON-RPC 2.0 endpoint (see below). |

Search parameters:

- `q` is required, 2–500 characters (juris.ph limits).
- `limit` is 1–10, default 5.
- `year` must be an integer within the indexed year range (currently 1994–2026).
- `category` must be one of the indexed categories (`scholarship_student_services`,
  `curriculum_program`, `curriculum_college`, `administrative_governance`,
  `faculty_development`, `research_journals`).
- Unknown query parameters and invalid values return `400` with
  `{ "error": { "code": "...", "message": "..." } }`; examples:
  `invalid_query`, `invalid_limit`, `invalid_year`, `invalid_category`,
  `invalid_dataset`, `invalid_parameter`.

Ranking uses SQLite FTS5 `bm25()` with weights `cmo_reference=2`,
`title=6`, `plain_text=1`; scores are normalized to the top hit. Multi-word
queries require all tokens first; if that returns nothing, the API falls back to
any-token matching and reports `meta.matching: "any"` (default `"all"`).

List parameters: `limit` 1–100 (default 50), `offset` >= 0 (default 0), plus
the same `year`/`category` validation. Responses include `meta.total`.

Record IDs are deterministic UUIDv5 values derived from `source_url`
(`cmoIdFor()` in `src/ids.mjs`), so they stay stable across index rebuilds while
the source URL is unchanged.

Example:

```sh
curl -sS 'http://127.0.0.1:8787/api/v1/search?dataset=cmo&q=scholarship&year=2025&limit=3'
```

```json
{
  "items": [
    {
      "id": "…uuid…",
      "score": 1,
      "cmo_reference": "CMO No. 13, Series of 2025",
      "cmo_no": "13",
      "year": 2025,
      "title": "…",
      "category": "scholarship_student_services",
      "snippet": "…",
      "source_url": "https://legacy.ched.gov.ph/…pdf",
      "pdf_url": "/cmo/2025/…pdf",
      "url": "/api/v1/documents/…uuid…"
    }
  ],
  "meta": {
    "dataset": "cmo",
    "query": "scholarship",
    "year": 2025,
    "category": null,
    "limit": 3,
    "count": 1,
    "matching": "all"
  },
  "notice": "CHED Memorandum Orders are official CHED issuances. …"
}
```

Responses are read-only (`GET`, `HEAD`, `OPTIONS`), require no authentication,
send `Access-Control-Allow-Origin: *`, and use `Cache-Control: no-store` for
discovery/search/documents/browse, `public, max-age=86400` for fulltext, and
`public, max-age=300` for ODP discovery.

## MCP endpoint

`POST /mcp` is a stateless Model Context Protocol server over Streamable HTTP
(JSON-RPC 2.0, `Content-Type: application/json`; `Accept: application/json,
text/event-stream` is accepted). It is wired into `src/app.mjs`, so the Node
server and the Cloudflare Worker share one implementation with the REST API.
`GET`/`HEAD /mcp` return `405` with `Allow: POST, OPTIONS`; `OPTIONS /mcp`
handles CORS preflight (`POST, OPTIONS`).

Supported JSON-RPC methods: `initialize`, `notifications/initialized`
(notifications with no `id` get `202` and an empty body), `ping`, `tools/list`,
and `tools/call`. Protocol errors use JSON-RPC error codes (`-32700` parse,
`-32600` invalid request, `-32601` unknown method, `-32602` invalid params /
unknown tool); tool execution failures return an MCP result with
`isError: true` and a text message.

Tools:

| Tool | Arguments | Returns |
| --- | --- | --- |
| `search_cmos` | `query` (2–500 chars), optional `year`, `category`, `limit` (1–10) | Ranked FTS matches with `score`, `snippet`, `source_url`, `pdf_url`, `url`, plus `meta.matching`/`meta.count`. |
| `search_ocr_text` | Same as `search_cmos` | Same ranked search results, framed for OCR full-text passage lookup. |
| `get_cmo` | `id` or exact `cmo_reference` | Metadata, `markdown`, plain `text`, `text_length`, `source_url`, `pdf_url`, `fulltext_url`. Missing records return `isError: true`. |
| `list_categories` | none | Every indexed category with `slug`, `count`, and up to 3 representative CMOs. |
| `list_years` | none | Every year from `years.min` through `years.max` with `count`, plus total. |

Successful tool results include both `content: [{ type: "text", text: ... }]`
(the structured payload as JSON) and `structuredContent`. Example:

```sh
curl -sS -X POST http://127.0.0.1:8787/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_cmos","arguments":{"query":"scholarship","limit":2}}}'
```

## BetterGov ODP wrapper

All routes are under `/api/v1/odp` and map 1:1 onto the upstream OpenAPI paths:

| Method | Wrapper path | Upstream path |
| --- | --- | --- |
| `GET` | `/api/v1/odp` | Wrapper discovery document (generated from the OpenAPI schema). |
| `GET` | `/api/v1/odp/datasets` | `/api/v1/datasets` |
| `GET` | `/api/v1/odp/datasets/{id}` | `/api/v1/datasets/{id}` |
| `GET` | `/api/v1/odp/resources` | `/api/v1/resources` (`dataset_id` required) |
| `GET` | `/api/v1/odp/resources/{id}` | `/api/v1/resources/{id}` |
| `GET` | `/api/v1/odp/publishers` | `/api/v1/publishers` |
| `GET` | `/api/v1/odp/categories` | `/api/v1/categories` |
| `GET` | `/api/v1/odp/stats` | `/api/v1/stats` |
| `GET` | `/api/v1/odp/ping` | `/api/v1/ping` |

- **Schema-derived validation.** Query/path parameters, defaults, limits,
  enums, and required flags are read directly from `backend/odp-openapi.json`
  (OpenAPI 3.1.0, vendored from the live schema). Validation happens before any
  upstream request; upstream `limit` minimums are honored as documented (10–100
  for datasets/publishers, 1–100 for resources). Unknown or duplicate query
  parameters are rejected.
- **Error shape.** Errors on ODP routes follow the upstream schema:
  `{ "success": false, "error": { "code": "...", "message": "..." } }`.
  Upstream raw ZodError bodies are normalized to `INVALID_QUERY`; upstream
  `404`, `400`, and `429` bodies are passed through (including `error.details`
  and `Retry-After` on 429); network failures/timeouts become
  `502 UPSTREAM_UNAVAILABLE` / `504 UPSTREAM_TIMEOUT`.
- **Caching.** Successful `200` GET responses are cached in memory per process
  (default TTL 300s, max 200 entries, no cache for `/ping`), with in-flight
  request de-duplication. Responses include `X-Cache: HIT|MISS|BYPASS`. On
  Workers, ODP GETs are also stored in the colo Cache API keyed by full URL, so
  repeat requests across isolates in that colo return `X-Cache: HIT`.
- **Success responses** are passed through unchanged and therefore conform to
  the upstream OpenAPI response schemas (`{ success: true, data, pagination }`
  where applicable).

```sh
curl -sS 'http://127.0.0.1:8787/api/v1/odp/datasets?limit=10&search=education'
curl -sS 'http://127.0.0.1:8787/api/v1/odp/stats'
```

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | API server port (`0` picks an ephemeral port). |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in a container/reverse proxy). |
| `CMO_DB_PATH` | `backend/data/cmo.sqlite` | Read-only SQLite index built by `pnpm api:index`. |
| `STATIC_DIR` | `dist` if `dist/index.html` exists | Optional static UI directory served on non-`/api` paths. |
| `ODP_UPSTREAM_ORIGIN` | `https://data.bettergov.ph` | Upstream ODP origin (schema paths `/api/v1/...` are appended). |
| `ODP_CACHE_TTL_MS` | `300000` | ODP response cache TTL in ms; `0` disables caching. |
| `ODP_CACHE_MAX_ENTRIES` | `200` | Maximum cached ODP responses. |
| `ODP_TIMEOUT_MS` | `15000` | Upstream request timeout in ms. |

## Tests

`pnpm test` runs the existing frontend tests plus `test/api.test.mjs`, which:

- builds a temporary fixture corpus from JSONL + Markdown with `buildIndex()`;
- boots the real HTTP server on an ephemeral port;
- verifies discovery, search ranking/filters/snippets/errors, documents,
  fulltext, and static fallback behavior;
- verifies ODP routing, defaults, schema-derived validation, upstream error
  normalization, 404/429 pass-through, and cache `MISS`/`HIT`/`BYPASS` behavior
  using an injected fake `fetch` (no live network calls in tests);
- runs the same corpus queries through the D1 adapter, round-trips the generated
  D1 SQL into a fresh SQLite database, checks SQL chunking stays under D1's
  100 KB statement limit, and invokes the Worker entry point against a fake D1
  binding;
- `test/r2-worker.test.mjs` exercises the Worker `/cmo/...` PDF route against a
  fake R2 binding: full GET, HEAD, byte/suffix ranges, 416, ETag 304, traversal
  rejection, method restrictions, missing binding, and 404s;
- `test/mcp.test.mjs` covers the `/mcp` JSON-RPC endpoint against a fake corpus:
  `initialize`, notifications, `ping`, `tools/list` schemas, all five tools,
  tool errors, parse/request/method/params errors, `GET`/`HEAD`/`OPTIONS`, and
  the `/api` method-guard regression.

Manual checks against the real corpus on a machine that has `downloads/`:

```sh
pnpm api:index
pnpm api &
curl -sS 'http://127.0.0.1:8787/api/v1'
curl -sS 'http://127.0.0.1:8787/api/v1/search?q=scholarship&limit=2'
curl -sS 'http://127.0.0.1:8787/api/v1/odp/stats'
```

## Notes and limits

- CMO text is OCR/Markdown from CHED PDF issuances; it can contain errors.
  Always verify consequential claims against each record's `source_url`
  (official PDF on `legacy.ched.gov.ph`) or `pdf_url` (mirrored copy served
  from R2). Mirrored PDFs remain CHED publications.
- This is an independent service, not an official CHED or BetterGov endpoint.
- Rebuild the SQLite index after changing `data/cmo_index.jsonl` or the
  Markdown corpus. The server opens the database read-only.
- The ODP cache is per-process memory on Node, and per-isolate memory plus a
  colo Cache API layer on Workers; isolates and colos each keep their own copy
  and share the upstream rate limits.
