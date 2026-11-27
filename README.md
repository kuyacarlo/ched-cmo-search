# ched-cmo-search

Fast, client-side full-text search over **CHED Memorandum Orders (CMOs)**,
covering memoranda from **2000 through 2026** (~969 records). Inspired by the
juris.ph search experience: type a query, filter by year range and category,
click a result to open the official PDF hosted on `legacy.ched.gov.ph`.

No backend, no database — the entire index is a static JSON file fetched once
and searched in the browser.

## Stack

- **Vite** (vanilla JS, no framework) — fastest path to a static site.
- Search scoring lives in `src/search.js` as pure functions so it can be unit
  tested in Node without a DOM.
- Data pipeline: `scripts/build-data.mjs` converts the vendored
  `data/cmo_index.jsonl` into `public/data/cmo.json` at predev/prebuild time.

## Develop

```sh
pnpm install
pnpm dev        # builds data bundle, then vite dev server
```

## Build & test

```sh
pnpm test       # node test/search.test.mjs — search/filter assertions on real data
pnpm build      # data bundle + vite production build -> dist/
pnpm preview    # serve dist/ locally
```

## Data provenance

The record index is vendored from
[`kuyacarlo/ched-cmo-data`](https://github.com/kuyacarlo/ched-cmo-data)
(archived repo), specifically:

- `data/cmo_index.jsonl` — one JSON object per CMO
- `data/cmo_index.csv` — same data, CSV form
- `data/manifest.json` — upstream generation metadata

Fields used: `year`, `cmo_no`, `cmo_reference`, `title`, `category`, `url`,
`file_size_bytes`, `page_count`, `is_ocr_needed`, `is_corrupted`, `status`.

URLs point at PDFs on `https://legacy.ched.gov.ph/` — this site links out; it
does **not** host or mirror the documents. Categories in the data:
`administrative_governance`, `curriculum_program`, `curriculum_college`,
`scholarship_student_services`, `faculty_development`, `research_journals`.

## Refreshing the data

The upstream repo is archived, so refreshes are manual:

1. Check whether `ched-cmo-data` has been updated (it is archived — likely a
   fork or a successor repo will be needed for new CMOs).
2. If an updated `cmo_index.jsonl` is available, replace `data/cmo_index.jsonl`
   (and `.csv`/`manifest.json` for consistency).
3. `pnpm build` regenerates `public/data/cmo.json`; commit source data + code.
   `public/data/cmo.json` is a build artifact and is gitignored.

To extend coverage beyond 2026, the upstream scraper (`02.py` /
`scan_downloads.py` in ched-cmo-data) would need to be run against
`legacy.ched.gov.ph`'s yearly CMO listing pages.

## Repo layout

```
data/cmo_index.jsonl   vendored upstream index (969 rows)
scripts/build-data.mjs JSONL -> public/data/cmo.json
src/search.js          pure search/filter/scoring (unit-tested)
src/main.js            DOM wiring, rendering, filters
src/style.css          styles
index.html             app shell
test/search.test.mjs   node test suite
```
