# Post-MVP Roadmap

## Current state

Static, client-side full-text search over CHED Memorandum Orders and Commission Orders (1994–2026). Vite vanilla-JS app with pure search/filter functions, vendored JSONL data, node-based tests, and a `build-data` pipeline that emits `public/data/cmo.json`.

## MVP-complete

- Fuzzy + prefix + phrase scoring in `src/search.js` with year-range and category filters
- Facets, year-range computation, and result linking to official `legacy.ched.gov.ph` PDFs
- Data pipeline (`scripts/build-data.mjs`) regenerating the static bundle on predev/prebuild
- Node test suite asserting search/filter behavior on real data (`pnpm test`)
- Static build/deploy-ready output (`pnpm build` → `dist/`)

## Post-MVP roadmap

### P0 — finish/repair

- **Data refresh path for post-archive CMOs** — upstream `ched-cmo-data` is archived; define a successor/fork ingestion process or a documented manual refresh runbook, since new CMOs will silently never appear.
- **Pin data freshness in the UI** — show "index covers through YYYY" (derivable from `manifest.json`/max year) so users know whether missing CMOs are a data gap or a search miss.
- **Cover the remaining search edge cases in tests** — scoring/fuzzy paths have good coverage intent, but add explicit tests for empty queries, punctuation-heavy queries, and multi-token AND behavior against real records.

### P1 — high value

- **Result deep-linking / shareable URLs** — encode query + filters in the URL hash so a search is bookmarkable and shareable (juris.ph parity and the main practical gap).
- **Full-text PDF content search** — current search covers metadata only (`title`, `cmo_no`, etc.); PDFs are flagged `is_ocr_needed`/`is_corrupted` in the data, so an OCR/text-extraction pass would be the real value unlock.
- **Saved/recent searches** — localStorage-backed recent queries and favorites are cheap wins for repeat users.

### P2 — nice to have

- **Category-aware ranking boosts** — weight title matches over category/body to reduce noise on broad terms.
- **Citation/bibliography export** — generate a formatted citation for a CMO result (useful for students writing papers).
- **PWA/offline support** — service-worker caching of the JSON index for on-campus use with spotty connectivity.
- **Related-CMO suggestions** — same-category or same-year links on the result view.

## Non-goals

- No backend, database, or server-rendered search — the static-client architecture is the point.
- No PDF hosting or mirroring — the site links out to `legacy.ched.gov.ph` by design.
- No user accounts, saved state sync, or collaborative features.
- No natural-language/semantic search or embeddings — keep scoring deterministic and auditable.
