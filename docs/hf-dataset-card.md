---
license: cc0-1.0
language:
- en
pretty_name: CHED Memorandum Orders Corpus (Philippines, 1994-2026)
tags:
- philippines
- ched
- higher-education
- memorandum-orders
- legal-documents
- ocr
- markdown
task_categories:
- text-retrieval
- question-answering
size_categories:
- 1K<n<10K
configs:
- config_name: default
  data_files:
  - split: train
    path: ched_cmos.parquet
---

# CHED Memorandum Orders Corpus (Philippines, 1994-2026)

A reproducible, full-text corpus of **Commission on Higher Education (CHED) Memorandum Orders (CMOs)** and Commission Orders from 1994 through 2026.

This dataset contains **1,247 CHED issuances** (1,207 CMOs and 40 Commission Orders) from the official CHED legacy archive, with OCR text and structured rich Markdown. It is designed for full-text search, legal and policy research, curriculum analysis, and building tools inspired by legal-search sites such as juris.ph.

PDF binaries are **not redistributed** in this dataset. Each record links back to the official CHED PDF URL.

## Highlights

- **1,247 issuance records** covering **1994-2026** (1,207 CMOs and 40 Commission Orders)
- **1,247 full-page OCR/text files** and **1,247 rich Markdown documents**
- **96.23% (1,200 / 1,247)** passing the repository's strict automated quality eval (table/paragraph line breaks preserved, `HEI` OCR misreads and `PSG for BS` footers cleaned, `k)`/`l)` list continuity fixed)
- Markdown frontmatter with CMO reference, year, title, category, subject, source URL, and source paths
- Heuristic topic categories:
  - `administrative_governance`
  - `curriculum_program`
  - `curriculum_college`
  - `scholarship_student_services`
  - `faculty_development`
  - `research_journals`
- Plain-text and Markdown content included in Parquet for search and application use

## Files

| File | Description |
|---|---|
| `ched_cmos.parquet` | One row per CMO with metadata, Markdown body, and plain text |
| `markdown.tar.gz` | All 1,247 Markdown files under `downloads/<year>/` paths |
| `metadata/cmo_index.csv` | Original CMO metadata index |
| `metadata/cmo_index.jsonl` | Original CMO metadata index in JSON Lines |

## Schema

| Column | Type | Description |
|---|---|---|
| `id` | string | Unique identifier `ched-cmo:<year>:<basename>` |
| `source` | string | Always `ched-cmo` |
| `category` | string | Heuristic category assigned by the scraper |
| `year` | int | CMO year |
| `cmo_no` | string | CMO number within the year |
| `cmo_reference` | string | Normalized CMO reference |
| `title` | string | CMO title |
| `subject` | string | Subject/title |
| `source_url` | string | Official CHED PDF URL |
| `path` | string | Relative Markdown path |
| `basename` | string | Filename stem |
| `text_path` | string | Relative `.txt` path |
| `text_source` | string | `ocr` or text-layer extraction method |
| `page_count` | int | Total PDF pages where recorded |
| `pages_ocrd` | int | Pages OCR'd where recorded |
| `ocr_status` | string | `ok`, `partial`, `skipped`, or null |
| `ocr_error` | string | OCR error or blank-page note |
| `bytes_txt` | int | Plain text size in bytes |
| `file_size_bytes` | int | Source PDF size in bytes |
| `is_ocr_needed` | bool | Original scraper OCR flag |
| `is_corrupted` | bool | Original scraper corruption flag |
| `download_status` | string | Original index download status |
| `content` | string | Markdown body without frontmatter |
| `plain_text` | string | Full plain-text OCR/text body |

## Usage

```python
import pandas as pd

df = pd.read_parquet("ched_cmos.parquet")
print(len(df), df["year"].min(), df["year"].max())

# Filter by year and category
procurement = df[(df["year"] >= 2020) & (df["category"] == "administrative_governance")]

# Search content
hits = df[df["content"].str.contains("guidelines", case=False, na=False)]

# Read one CMO
doc = df.iloc[0]
print(doc["cmo_reference"], doc["title"])
print(doc["content"][:1000])
```

```bash
tar -xzf markdown.tar.gz
```

## Data Quality and Limitations

- Categories are **heuristic**, not an official CHED taxonomy.
- 47 of 1,247 documents remain flagged by the strict eval (including 8 with upside-down/low-common-word OCR scans, 1 high single-letter garble, and residual garbage headings/pipe artifacts) and are queued for optional rotation-aware re-OCR.
- Known metadata mismatch: `downloads/2007/CMO-No.45-s2007.pdf` is indexed as *BS Food Technology* while the PDF body concerns *Gas Welding in BSME*.
- Six legacy OCR entries are marked `partial` because the source PDFs contain blank or near-empty pages.
- OCR text may contain recognition errors, especially in tables and scanned annexes.
- The Markdown frontmatter currently records `pages_text: 0` and `pages_ocr: 0` for OCR-only files even when `_ocr-report.jsonl` has `pages_ocrd`. Use the Parquet columns for page counts.
- Some source PDFs are damaged or have odd page metadata; verify against the official PDF when precision matters.
- PDF binaries are not included.

## Coverage Note (2026)

This export includes all **1,247 CHED issuances** spanning **1994–2026** (1,207 CMOs and 40 Commission Orders), including the 278 historical and 2026 PDFs reconciled and OCR'd since the original 969-record snapshot. National CMO No. 25 of 2026 remains unresolved in checked CHED/CPU indexes; treat it as a numbering gap until an official national issuance is located. Regional orders remain separate from national CMOs.

## Data Source and Provenance

- **Original documents:** Commission on Higher Education (CHED), Republic of the Philippines, via the official legacy archive at `https://legacy.ched.gov.ph/{year}-ched-memorandum-orders/`.
- **Metadata and corpus compilation:** `kuyacarlo/ched-cmo-search` and `kuyacarlo/ched-cmo-data`.
- **OCR and Markdown:** Tesseract OCR plus the repository's `ocr-corpus.py` and `ocr-to-markdown.py` pipelines.
- **Related BetterGov.PH datasets:** Philippine Legal Documents Library (`bettergovph/gov-library`), CHED higher-education statistics on `data.gov.ph`, BetterGov Open Data Portal, and BetterGov Open Budget.

## License and Attribution

The metadata and OCR/Markdown compilation in this dataset are released under **CC0 1.0**. The original CHED Memorandum Orders remain publications of the Commission on Higher Education. Attribute CHED as the source of the original documents. If you are republishing or redistributing the corpus, review applicable Philippine government document and reuse terms, and report any OCR errors or source issues.

## Related Links

- Repository: https://github.com/kuyacarlo/ched-cmo-search
- Original metadata index: https://github.com/kuyacarlo/ched-cmo-data
- BetterGov ODP dataset request: https://github.com/bettergovph/open-data-portal/issues/7
