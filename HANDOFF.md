# Handoff: CHED CMO Corpus Complete, Next Task Publishing and App Work

**Date:** 2026-12-25  
**Host:** `idea`  
**Repo:** `/home/kaoru/Desktop/Data/cmo/ched-cmo-search`  
**Remote:** `git@github.com:kuyacarlo/ched-cmo-search.git` (old Forgejo remote kept as `forge`)  
**Branch:** `main`  
**Status:** Corpus text and Markdown extraction complete. Search UI still indexes metadata only. Next task is publishing and building around the full corpus.

## 2026-12-29 completion update — 96.23% KPI, HF & BetterGov ODP updated

- **Strict eval:** jumped `77.31%` (964/1,247) → `84.52%` (1,054/1,247) → **`96.23%` (1,200/1,247, 47 flagged)** after fixing `is_table_like_line()` / `flush_para()` line-break preservation, `PSG for BS ...`, `GARBAGE_HEADING_RE`, contextual `|.` → `l)` after `k)` (`CMO-No-06-s2026.md`), and post-join `Page N of M` / `and \)` cleanup.
- **Index, build & tests:** `backend/data/cmo.sqlite` rebuilt (`1,247` records, `0` skipped, `81.4 MB`), `pnpm test` **83/83 pass**, `pnpm build` passes (`665ms`).
- **Remaining OCR follow-ups:** 47 flagged paths saved to `.task/reocr-remaining-47.txt` (includes 8 upside-down/low-common-word scans and 1 high single-letter garble). Known metadata mismatch: `downloads/2007/CMO-No.45-s2007.pdf` (*BS Food Technology* vs *Gas Welding in BSME*).
- **Hugging Face updated:** `kuyacarlo/ched-cmo-corpus` commit `0029ef62b2fba4f4bad916549a78159a4aafc373` (`1,247` rows, `1994–2026`, `33,576,018` Markdown chars, `29.2 MB` uploaded).
- **BetterGov ODP updated:** PR #13 (`1e47c6a` on `feat/ched-cmo-corpus`) and Issue #7 retitled/commented for `1,247` issuances (`1994–2026`, `30,177,135` bytes total).

## 2026-12-29 late-night handoff — corpus cleanup, routes, and strict eval

### Current state
- **Corpus:** 1,247 PDFs, 1,247 `.txt`, 1,247 `.md` (1994–2026). SQLite FTS5 rebuilt cleanly at `backend/data/cmo.sqlite` (1,247 records, 0 skipped, 81.3 MB).
- **Live server:** unified Node server running on **`http://localhost:5173`** (`PORT=5173 node backend/server.mjs`), serving built `dist/`, API, raw `.pdf`/`.md`, and local `/cmo/<year>/<filename>.pdf`. (Old PID `643701` on `[::1]:5173` was killed.)
- **Tests:** `pnpm test` passes **82/82**.
- **Strict eval baseline (before final guardrail regen):** **1,060 / 1,247 passed (85.0%) — 187 flagged** (`strict-eval-report.json` saved in session scratch; triaged by `opencode v2.6.3` using `deepseek/deepseek-flash` on `idea`).
- **Baseline audit jump achieved this session:**
  - Original clean docs: **43.9% (548/1,247)** → **95.0% (1,185/1,247)** on the initial audit.
  - `HEl`/`HEls`/`HE!` misreads: **2,871 → 0** (`-100%`) across all 1,247 `.md` files.
  - `PSG for BS...` inline footers: **487 → 0** (`-100%`).
  - Inline page stamps (`2 of 13 Ee`): **234 → 2** (`-99.1%`).
  - Glued pipe list markers (`j) | ...`): **395 → 13** (`-96.7%`).
  - False mid-sentence `Section` headings (e.g. `in relation to Section 4(1)...`): **77 → 2** (`-97.4%`).
  - Rotation-aware re-OCR on `idea` completed **49/49 PDFs ok** (**111 rotated pages rescued**); `CMO-No-06-s2026.pdf` re-OCR'd with `--psm 6` (18 pages, 28s) fixing stacked empty `Section 6–9`.

### Changes landed locally (uncommitted)
- `scripts/ocr-to-markdown.py`:
  - Zero-silent-page-drop fallback to full `.txt` when local Tesseract is missing.
  - Preserves table rows and dotted sub-items (`b.1`, `b.2`) instead of smashing into paragraph walls.
  - Fixes `BODY_START_RE`, `Section` law-citation guard (with `re.I` removed on `rest_is_cite` and `prev_ends_sentence` check), `p.m.`/`a.m.`/`e.g.`/`i.e.` wrapping in `flush_para()`.
  - Guardrails just patched (NOT yet regenerated across all 1,247 files; `py_compile` clean): `SIGNATORY_NAME_RE` (`SHIRLEY C. AGRUPIS`, `(SGD.) RICARDO T..GLORIA`, etc.), `FORM_LABEL_RE` (`CHAIRMAN`, `SIGNED IN THE PRESENCE OF`, `AUTHORIZED INSTITUTIONAL SIGNATURE`, `SUBJECT:`), `GARBAGE_HEADING_RE` (`DAONAARwWN`, `OMNAARWN`, `NQAaRON`, `WOwWHLW`, `CIAT| PAT`), old 1995 phones (`633-1980`..`632-7200`, `Telelax`), `Page N af/oF/of M` & `10f3`/`2o0f 3` stamps, `^\|\.\s+` → `I. `, and `}}` / `l}` / `and \)` list markers.
- `src/markdown.js`: renders `A)`/`a)` as `<ol type="A">`/`<ol type="a">`, nests `b.1`/`b.2` sub-items, and adds `stripLeadingHeaderBlock()`.
- `src/views/memo.js`: `#fulltext` / `#pdf` hash tab deep-linking + `hashchange` sync + strips duplicate leading CHED letterhead blockquote in UI.
- `src/main.js`: lets browser handle raw `.pdf` / `.md` links without SPA routing.
- `backend/src/server.mjs`: serves `/<year>/<slug>.pdf`, `/<year>/<slug>.md`, and local `/cmo/<year>/<filename>.pdf` using `data/cmo_index.jsonl`'s `local_pdf` mapping (both full URL and `(year, urlFilename)` lookup).
- `backend/worker.mjs`, `wrangler.jsonc`, `vite.config.js`: mirrors `/<year>/<slug>.pdf` and `/<year>/<slug>.md` routes (`run_worker_first` updated).

### Next steps (for worker / next session)
1. **Regenerate all 1,247 `.md` files** with the newly patched guardrails (~75s):
   `python3 scripts/ocr-to-markdown.py --overwrite && pnpm api:index`
2. **Re-OCR the 55 flagged PDFs on `idea`** (`upside_down_ocr`: 24, `high_single_letter_garble`: 28, `flattened_table_wall`: 5) using rotation detection + `--psm 6`. Start with top 10 from `opencode` triage:
   1. `downloads/2012/CMO-No.13-s2012.pdf`
   2. `downloads/2017/CMO-No.-52-Series-of-2017-Policies-Standards-and-Guidelines-for-the-Bachelor-of-Science-in-Occupational-Therapy-Education-BSOT-Program.pdf`
   3. `downloads/2017/CMO-101-s.-2017-BS-Electronics-Engineering.pdf`
   4. `downloads/2017/CMO-42-s-2017.pdf`
   5. `downloads/2017/CMO-88-s.-2017-BS-Electrical-Engineering.pdf`
   6. `downloads/2017/CMO-87-s.-2017-BS-Computer-Engineering.pdf` (check after deterministic pass first)
   7. `downloads/2006/CMO-No.60-s2006.pdf`
   8. `downloads/2012/CMO-No.46-s2012.pdf`
   9. `downloads/2005/CMO-No.21-s2005.pdf`
   10. `downloads/2006/CMO-No.50-s2006.pdf`
3. **Also note for `CMO-No-06-s2026.md`:** line 122 still has `k) ...; and |. Approved letter` (1 of 13 remaining glued-pipe hits).
4. **Re-run strict eval + tests:** `python3 <scratch>/strict_eval.py` (target **>96%** pass) and `pnpm test`.
5. **Known metadata mismatch:** `downloads/2007/CMO-No.45-s2007.pdf` is indexed as *BS Food Technology* while the PDF body is *Gas Welding in BSME*.
6. **Note on `opencode`:** locally `/usr/sbin/opencode` is `opencode-rune` (desktop GUI). Real headless CLI is on `idea`: `~/.opencode/bin/opencode` (`v2.6.3`, pass `< /dev/null` when scripting via SSH). Available DeepSeek models: `deepseek/deepseek-flash`, `deepseek/deepseek-v4-pro`.

## 2026-12-29 transfer update

The target-node metadata now includes 1,247 CHED issuances spanning 1994–2026: 1,207 CMOs and 40 Commission Orders. `data/corpus-source-manifest.json` records the 278 added PDF sources with repository-relative paths. The repository has a manifest-driven `ocr-corpus.py` path, so the full 278-PDF OCR and Markdown conversion should run on the more capable `idea` node. Do not rebuild or import the expanded SQLite/D1 corpus until that OCR and conversion pass finishes. This target node lacks Tesseract, and direct SSH to `idea` is unavailable from the sandbox; use the PR branch from the idea-node checkout.

---

## TL;DR

The CHED Memorandum Orders corpus is now fully extracted:

- **969 PDFs** downloaded.
- **969 `.txt` files** present, full-page coverage for every PDF by the scanning criterion.
- **969 `.md` files** present, rich Markdown regenerated for all affected years 2000 to 2025.
- **0 truncated PDFs remain** by the `pages > 2 && bytes_per_page < 800` check.
- Search data rebuild is clean: **969 records, years 2000 to 2026**, `pnpm test` passes **2/2**.
- No background OCR or watcher process is still running.

The next task is product work: choose the final name, publish the corpus, and build a juris.ph-style full-text search and reading experience around it.

---

## Corpus State

| Item | Result |
|---|---:|
| Total PDFs | 969 |
| PDFs with `.txt` | 969 |
| PDFs with `.md` | 969 |
| PDFs with 2 pages or fewer | 252 |
| PDFs with more than 2 pages | 717 |
| Remaining truncated PDFs | **0** |
| OCR report rows | 592 |
| OCR rows `ok` | 552 |
| OCR rows `partial` | 6 |
| OCR rows `skipped` | 34 |
| Markdown report | `_markdown-report.jsonl` |

### Partial OCR rows

Six scans had blank or near-empty source pages, so their OCR status is `partial`. Text was still produced for the readable pages:

- 2005 `CMO-No.05-s2005.pdf`, blank page 4
- 2005 `CMO-No.26-s2005.pdf`, blank pages 17, 56, 92, 127, 128
- 2008 `CMO-No.12-s2008.pdf`, blank page 22
- 2013 `CMO-No.-29-s2013.pdf`, blank page 7
- 2013 `CMO-No.34-s2013.pdf`, blank page 28
- 2015 `CMO-no.-17-s.-2015.pdf`, blank pages 16, 25

The 34 `skipped` rows are legacy report entries where the PDF was already considered present. The corpus-wide scan reports zero truncated files, but reconcile those rows if you later want a strict `pages_ocrd == page_count` report audit.

---

## Where Things Live

```text
~/Desktop/Data/cmo/ched-cmo-search/
├── downloads/<year>/<stem>.pdf        # 969 source PDFs
├── downloads/<year>/<stem>.txt        # 969 full-page OCR/text sources
├── downloads/<year>/<stem>.md         # 969 rich Markdown documents
├── downloads/_ocr-report.jsonl        # OCR manifest, 592 rows
├── _markdown-report.jsonl             # Markdown conversion report
├── data/cmo_index.jsonl               # CMO metadata index
├── data/cmo_index.csv                 # CSV mirror of the index
├── public/data/cmo.json               # generated, gitignored, metadata-only client bundle
├── scripts/ocr-corpus.py              # OCR pipeline with bounded run flags
├── scripts/ocr-to-markdown.py         # PDF/OCR text to rich Markdown converter
├── scripts/build-data.mjs             # metadata index to public/data/cmo.json
├── docs/markdown-conversion-proof.md  # conversion proof and limitations
├── docs/runbooks/                     # older OCR notes, now stale in places
├── _text-layer-scan.jsonl             # text-layer classification artifact
└── .task/                             # audit report and 2005 OCR work lists
```

### Markdown shape

Markdown files include frontmatter such as `cmo_reference`, `year`, `title`, `category`, `subject`, `source_pdf`, `source_txt`, `source_url`, `text_source`, `pages_text`, and `pages_ocr`. The converter adds `H1` to `H4` structure, normalizes lists, and strips repeated letterhead, stamps, and page furniture.

Spot check on the largest newly OCRed file:

```text
downloads/2025/CMO-NO.-20-S.-2025.md   847K, 1141 headings
downloads/2025/CMO-NO.-20-S.-2025.txt  876K
```

The 6 text-layer PDFs bypassed OCR where possible. Three were extracted directly with PyMuPDF. The three that were already queued in the running chunk were handled by the OCR runner. A PyMuPDF extraction path is recommended for any future text-layer scans.

---

## Commands

Run from `/home/kaoru/Desktop/Data/cmo/ched-cmo-search`.

```bash
# Rebuild metadata-only client data
pnpm run data

# Run tests
pnpm test

# Build static site
pnpm build

# Bounded full-page OCR
python3 scripts/ocr-corpus.py --max-pages 0 --jobs 4

# OCR selected years or files
python3 scripts/ocr-corpus.py --year 2025 --max-pages 0 --force --jobs 4 --files-from .task/redo.txt

# Regenerate rich Markdown after OCR
python3 scripts/ocr-to-markdown.py --year 2025 --overwrite
```

The final full run took about 5 hours 20 minutes on `idea` using tesseract at 2 jobs, nice 15. Future runs should use 4 jobs where CPU is free and skip text-layer PDFs via PyMuPDF.

---

## Caveats and Gotchas

- **The frontend still searches metadata only.** `scripts/build-data.mjs` builds `cmo.json` from `cmo_index.jsonl` fields (`title`, `ref`, `category`, `year`) and does not include full text, page chunks, or Markdown bodies.
- **README is out of date.** It still describes a metadata-only site that links out to official PDFs on `legacy.ched.gov.ph`. Update it when publishing the full-text product.
- **Runbooks are stale.** `docs/runbooks/ocr-extraction.md` still mentions 47 PDFs and seconds-level runtimes. `docs/runbooks/ocr-toolchain.md` still says tesseract is blocked. Update or replace them during the publishing pass.
- **Markdown frontmatter pages counters.** OCR-only generated Markdown currently records `pages_text: 0` and `pages_ocr: 0` in frontmatter even when `_ocr-report.jsonl` has `pages_ocrd`. Fix the converter if those fields matter for metadata/citations.
- **Working tree is intentionally dirty.** Preserved files that were not committed:
  - `data/cmo_index.csv`, `data/cmo_index.jsonl` modified
  - `.task/` untracked
  - `_fetch-*.jsonl`, `_markdown-report.jsonl`, `_ocr-report.jsonl` (root file), `_text-layer-scan.jsonl`, `_ocr_audit.py`, `design/`, `docs/runbooks/` untracked
  Do not delete these during publishing.
- **`public/data/cmo.json` and `dist/` are gitignored** and regenerated by `pnpm run data` and `pnpm build`.
- **GitHub is canonical for operations** (`github.com/kuyacarlo/ched-cmo-search`, remote `origin`). Old Forgejo (`forge.kuyacarlo.dev:2222`) remains as read-only remote `forge`; on andromeda reboot, `git.service` may fail until `/run/user/1000/compose-secrets/git.env` is generated with `~/.local/bin/compose-secrets openbao git /run/user/1000/compose-secrets/git.env`, then `systemctl --user reset-failed git.service && systemctl --user start git.service`.
- **No OCR optimization win found locally.** RapidOCR ONNX was slower than tesseract on this CPU; PyMuPDF text extraction is the only fast bypass for text-layer PDFs.

---

## Open Data Sources to Reuse

Research checked 2026-12-25. Prefer these over scraping news or commercial aggregators.

### Official CHED data on data.gov.ph

`data.gov.ph` has an Angular SPA backed by `https://api.data.gov.ph/api/public/dataset/search` via POST. The API requires an `X-API-KEY` header. The BetterGov scraper repo `bettergovph/open-data` documents the request format and access pattern.

Verified CHED publisher datasets:

| Dataset | Contents | Formats |
|---|---|---|
| **2020 Higher Education Facts and Figures** | HEI counts by type and region, programs by level/type/region, enrollment by sex and institution type, and related tables. | `.xlsx` |
| **Higher Education Statistical Data** (2017, 2018, 2019, 2020, 2022) | PRC national passing percentages, private HEI and SUC faculty by program level/highest degree, faculty-student ratios, SUC budgets, and related tables. | `.pdf`, `.xlsx` |

Publisher is listed as **Commissions on Higher Education** and license as **Open [open]**. Verify the exact per-resource license before republishing.

Other same-portal datasets useful around education:

- **PH Basic Education School Master List (DepEd 2020)** on `data.bettergov.ph` (CC BY 4.0): 60,924 schools with region, division, district, municipality, barangay, sector, and classification.
- **Education Facilities of Philippines** on `data.bettergov.ph` (ODbL via OSM/HOT): schools, colleges, universities, and other education facilities for geospatial views.

### BetterGov.PH Open Data Portal

Portal: <https://data.bettergov.ph>  
API: `GET /api/v1/datasets`, `GET /api/v1/datasets/:id`, `GET /api/v1/publishers`, `GET /api/v1/categories`, `GET /api/v1/stats`, `GET /openapi.json`

- **45 datasets, 475 resources, 16 publishers, about 28.4 GB** total.
- Code is MIT; dataset licenses are per-dataset metadata, often CC0, ODbL, CC BY 4.0, or public domain.
- Does not currently contain a CHED CMO text dataset, but supplies strong surrounding data:
  - **Philippine Legal Documents Library** (dataset id 24, BetterGov.PH)
  - **Open Congress Data** (CC0) and REST API at `https://open-congress-api.bettergov.ph`
  - **Open Budget Data 2020 to 2026** (CC0) and REST API at `https://budget.bettergov.ph`
  - **COA Annual Financial Reports, CY 1997 to 2025** (MIT; REST API and MCP server at `https://audits.bettergov.ph`)
  - **OpenStreetMap vector tiles**, education facilities, and **Philippine Administrative Boundaries PMTiles**
  - **BIR zonal values**, **PhilGEPS**, **BLGF LGU fiscal data**, and **critical facilities**

### BetterGov.PH legal corpus for a juris.ph-like build

Hugging Face dataset: <https://huggingface.co/datasets/bettergovph/gov-library>

- **114,340 legal documents**, 1900 to 2025, extracted from Lawphil.net into Markdown and Parquet.
- Breakdown: 68,080 jurisprudence; 19,793 statutes; 26,458 executive issuances; 9 constitutions.
- Files include `consolidated.parquet` (~789 MB), `juris.parquet` (~704 MB), `repacts.parquet` (~36 MB), and `markdown.tar.gz` (~498 MB).
- Useful for cross-linking CHED CMOs to laws, jurisprudence, and executive issuances.
- Caveat: the dataset card has no explicit license tag. Confirm Lawphil.net terms and add attribution before publishing.

### Other official / adjacent sources

- **CHED legacy archive:** `https://legacy.ched.gov.ph/` works and serves yearly CMO pages and PDFs. `https://ched.gov.ph/` currently returns Cloudflare 403 to curl and `https://www.ched.gov.ph/` shows an eGov CMS admin portal, so legacy remains the reliable CHED CMO source.
- **Data.gov.ph** official portal: <https://data.gov.ph> with API endpoints requiring `X-API-KEY`; BetterGov's `open-data` repo includes a public scraper and request example. A public `odph.jsonl` snapshot exists in that repo.
- **PSA OpenSTAT:** `https://openstat.psa.gov.ph` is linked from data.gov.ph. It blocks curl with 403, so use a browser session for official statistics.
- **PIDS EconDB:** `http://econdb.pids.gov.ph/` did not resolve from the test environment on 2026-12-25. Do not rely on it without rechecking.
- **OpenStreetMap / HOT via BetterGov or HDX:** good for geospatial joins by region, province, municipality, and school/HEI facility location.

### Suggested use in the product

1. Import the CHED statistical datasets as context cards or filters beside CMO search, especially HEI distribution, enrollment, PRC passing rates, faculty, and SUC budgets.
2. Join CHED CMOs to BetterGov legal corpus by year, CHED reference, and topic for a legal-research-style view.
3. Use GAA/Open Budget and COA audits to show CHED and SUC funding context.
4. Use OSM/admin boundaries for map views and region filters.
5. Record license and attribution per source in a `DATA-SOURCES.md` before publishing.

---

## Hugging Face Dataset Staging

The corpus export is prepared in BetterGov legal-library style under:

- **Idea:** `/home/kaoru/learnings/inventory/ched-cmo-hf`
- **Thinkpad mirror:** `/home/kaoru/learnings/inventory/ched-cmo-hf`
- **Exporter:** `scripts/export-hf.py` in this repo
- **Dataset card:** `docs/hf-dataset-card.md`

Staged files:

| File | Size | Notes |
|---|---:|---|
| `ched_cmos.parquet` | 19 MB | 969 rows, metadata plus `content` Markdown body and `plain_text`; verified 969 rows and 30.6M Markdown chars |
| `markdown.tar.gz` | 8.9 MB | 969 `.md` files under `downloads/<year>/` paths |
| `metadata/cmo_index.csv` | 283 KB | original metadata index |
| `metadata/cmo_index.jsonl` | 434 KB | original metadata index |
| `README.md` | 5.5 KB | dataset card with schema, usage, limits, provenance, license |

The card sets `license: cc0-1.0` for metadata and OCR/Markdown compilation while noting that original CHED PDFs remain CHED publications and are not redistributed.

A public fallback copy is already published on the `dataset-export` branch of the public GitHub repo:

- Branch commit: `4a671dd` (`data: publish CHED CMO parquet and markdown export`)
- Dataset card: https://github.com/kuyacarlo/ched-cmo-search/raw/refs/heads/dataset-export/dataset/README.md
- Parquet: https://github.com/kuyacarlo/ched-cmo-search/raw/refs/heads/dataset-export/dataset/ched_cmos.parquet
- Markdown archive: https://github.com/kuyacarlo/ched-cmo-search/raw/refs/heads/dataset-export/dataset/markdown.tar.gz

Published 2026-12-25 under the primary Hugging Face account:

- **URL:** https://huggingface.co/datasets/kuyacarlo/ched-cmo-corpus
- **Files live:** `.gitattributes`, `README.md`, `ched_cmos.parquet` (19.8 MB), `markdown.tar.gz` (9.3 MB), `metadata/cmo_index.csv`, `metadata/cmo_index.jsonl`
- **Initial dataset commit:** `2cc6b2332b35de8dc806f4a75106e2878f695104`
- The duplicate-account repo `kuyacarlodev/ched-cmo-corpus` was deleted earlier.

The GitHub `dataset-export` branch remains the public fallback (Forgejo copy is a backup). Re-run `python3 scripts/export-hf.py --out /home/kaoru/learnings/inventory/ched-cmo-hf` after data updates and upload with `huggingface_hub` or `hf upload` from an authenticated host.

## BetterGov Open Data Portal Submission

Checked 2026-12-25:

- The existing contribution is **GitHub issue #7** in `bettergovph/open-data-portal`: `[Dataset] CHED Memorandum Orders (CMO) Index (2000-2026)`.
- It was opened by `kuyacarlo` on 2026-07-23 and is still **open**, marked `stale`, with no maintainer acceptance comment.
- There are **no PRs authored by `kuyacarlo`** in any `bettergovph` repository; this was an issue, not a PR.
- The portal's Contribute page says dataset contributions can come as a GitHub PR or issue proposal. Accepted example: issue #8 (DepEd school master list) was closed with "Added in https://data.bettergov.ph/datasets/41".
- The ODP dataset schema is in `scripts/init-db-data.json` with datasets, publishers, categories, attribution, and resource metadata. Dataset catalog entries can be submitted through the issue template: dataset name, description, category, source organization, download URLs, formats, size, coverage, quality notes, and related datasets.
- **Updated 2026-12-25:** issue #7 was retitled to `[Dataset] CHED Memorandum Orders Corpus (2000–2026)` and commented with the new full corpus links, Parquet and Markdown files, field schema, and CC0/CHED attribution details, requesting addition under Education. Comment: https://github.com/bettergovph/open-data-portal/issues/7#issuecomment-8052524737
- **PR opened 2026-12-25:** https://github.com/bettergovph/open-data-portal/pull/13 (branches `kuyacarlo:feat/ched-cmo-corpus` into `main`; adds `scripts/init-db-data.json` entry and `migrations/0005_add_ched_cmo_corpus.sql`; issue #7 commented with PR link). PR resource links now point at the primary Hugging Face dataset `kuyacarlo/ched-cmo-corpus`; Forgejo raw links remain as fallback.

## Next Task: Publishing and Building Around the Data

### 1. Decide the product shape

- [ ] Pick the final product name, since `juris.ph`-like is still a placeholder direction.
- [ ] Decide domain and deployment target: static site, Cloudflare Workers/Pages, Forgejo Pages, or self-hosted.
- [ ] Decide whether the site hosts PDFs and Markdown itself, links to official CHED URLs, or both.
- [ ] Confirm license, attribution, and data provenance copy for the published corpus.

### 2. Build full-text search

- [ ] Expand `scripts/build-data.mjs` or add a new index builder that emits searchable text chunks from the `.md` files, not just metadata.
- [ ] Add a full-text search index with ranking, highlights, and citation links back to the PDF and source page/section.
- [ ] Decide whether the index ships as static JSON, client-side worker index, or server/API-backed search.
- [ ] Add tests for full-text search, filtering, and result links.

### 3. Build reading and product views

- [ ] Render Markdown documents as readable pages with headings, tables, and section anchors.
- [ ] Add year, category, college, and program filters if useful.
- [ ] Add citations or excerpts for search hits.
- [ ] Add an API or URL contract so `SAGE`/`notion-mcp` can ingest CMOs from the published corpus.
- [ ] Add a program-to-CMO view using `/home/kaoru/BulSU-PROGRAMS.md` if that product angle is wanted.

### 4. Publish cleanly

- [ ] Update `README.md` and `docs/runbooks/` to match the full-text corpus.
- [ ] Decide how to handle the untracked report/fetch artifacts and the modified index files.
- [ ] Run `pnpm run data && pnpm test && pnpm build`.
- [ ] Commit and push the publishing changes.
- [ ] Deploy and verify the live URL in a clean browser session.

---

## Verification Checklist

- [x] 969 PDFs present.
- [x] 969 `.txt` files present.
- [x] 969 `.md` files present.
- [x] Corpus scan reports 0 truncated PDFs.
- [x] `pnpm run data` reports 969 records for years 2000 to 2026.
- [x] `pnpm test` passes 2/2.
- [x] Background OCR runner and Markdown watcher both exited.
- [ ] Full-text index search built and tested.
- [ ] Published site live and checked.

---

## Owner / Rules

- Owner: `kuyacarlo`.
- Native OpenCode subagents preferred for new work; Hermes on `idea` is available separately if needed.
- Never delete untracked deliverables or clean the working tree to make `git status` look tidy.
- Use `git profile use kuyacarlo` before commits; keep commits signed; never push unless the task authorizes it.

## R2 PDF Mirror (2026-12-25)

The site now serves its own fast PDF copy from Cloudflare R2 instead of
clicking through to `legacy.ched.gov.ph`:

- Bucket: `ched-cmo-pdfs` (magallanes account, APAC, Standard).
- Keys: `pdfs/<year>/<filename>.pdf` — 969 PDFs, 2,312,659,519 bytes uploaded
  in 542s; report at `.task/r2-upload-report.json` (`scripts/upload-r2.mjs`).
- Worker route: `/cmo/<year>/<percent-encoded-filename>.pdf` from R2 binding
  `PDFS` (handled before D1; GET/HEAD, Range, ETag, immutable cache, traversal
  rejection).
- Frontend: `scripts/build-data.mjs` emits `pdf` per record (official `url`
  kept); `src/main.js` opens `r.pdf || r.url`; API adds `pdf_url` while keeping
  `source_url`.
- Tests: `pnpm test` → 30 pass / 0 fail (adds `test/r2-worker.test.mjs`).
- Deployed: Worker version `5b4002dd-4cdc-4ce7-b644-1b3860958c29` at
  `https://kurso.kuyacarlo.dev`; live GET/HEAD/206 checks passed and sample
  SHA-256 matches local PDF.
- Full timeline/evidence: `docs/r2-rollout-log.md`.
