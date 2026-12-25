# Backend API: CHED CMO corpus + BetterGov ODP wrapper

A small, read-only public API served with Node.js 22 built-ins only
(`node:http`, `node:sqlite`/FTS5, global `fetch`). No new npm dependencies.

It exposes two surfaces on the same origin:

1. **CHED CMO corpus** — full-text search, browse, and fulltext endpoints
   modeled on the [`juris.ph`](https://juris.ph) public API contract
   (`/api/v1` discovery doc, `/api/v1/search`, `/api/fulltext/{type}/{id}`).
2. **BetterGov Open Data Portal (ODP)** — a validated, cached wrapper around
   `https://data.bettergov.ph/api/v1`, with routes and query validation derived
   from the vendored OpenAPI 3.1 schema in `backend/odp-openapi.json`.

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

## CMO corpus endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1` | Discovery document: datasets, limits, sources, notice. |
| `GET` | `/api/v1/search` | FTS5 search. Params: `dataset=cmo`, `q`, `year`, `category`, `limit`. |
| `GET` | `/api/v1/documents` | Browse documents. Params: `year`, `category`, `limit`, `offset`. |
| `GET` | `/api/v1/documents/{id}` | Document metadata plus Markdown body and text length. |
| `GET` | `/api/fulltext/cmo/{id}` | `{ "text": "...", "source_url": "..." }` in plain text (alias: `/api/v1/fulltext/cmo/{id}`). |

Search parameters:

- `q` is required, 2–500 characters (juris.ph limits).
- `limit` is 1–10, default 5.
- `year` must be an integer within the indexed year range (currently 2000–2026).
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
  request de-duplication. Responses include `X-Cache: HIT|MISS|BYPASS`.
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
  using an injected fake `fetch` (no live network calls in tests).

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
  (official PDF on `legacy.ched.gov.ph`).
- This is an independent service, not an official CHED or BetterGov endpoint.
- Rebuild the SQLite index after changing `data/cmo_index.jsonl` or the
  Markdown corpus. The server opens the database read-only.
- The ODP cache is per-process memory; multiple processes each keep their own
  cache and share the upstream rate limits.
