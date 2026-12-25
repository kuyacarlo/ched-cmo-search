# Handoff: CHED CMO Corpus Complete, Next Task Publishing and App Work

**Date:** 2026-12-25  
**Host:** `idea`  
**Repo:** `/home/kaoru/Desktop/Data/cmo/ched-cmo-search`  
**Remote:** `ssh://git@forge.kuyacarlo.dev:2222/kuyacarlo/ched-cmo-search.git`  
**Branch:** `main`  
**Status:** Corpus text and Markdown extraction complete. Search UI still indexes metadata only. Next task is publishing and building around the full corpus.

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
- **Forgejo pushes** use `forge.kuyacarlo.dev:2222`. On andromeda reboot, `git.service` may fail until `/run/user/1000/compose-secrets/git.env` is generated with `~/.local/bin/compose-secrets openbao git /run/user/1000/compose-secrets/git.env`, then `systemctl --user reset-failed git.service && systemctl --user start git.service`.
- **No OCR optimization win found locally.** RapidOCR ONNX was slower than tesseract on this CPU; PyMuPDF text extraction is the only fast bypass for text-layer PDFs.

---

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
