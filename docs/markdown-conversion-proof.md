# PDF-grounded Markdown conversion — proof and limitations

Date: 2026-12-23
Script: `scripts/ocr-to-markdown.py`

## What changed

- `scripts/ocr-to-markdown.py` now selects its text source from
  `_text-layer-scan.jsonl`:
  - **60 text-layer PDFs** are extracted in full with `pdftotext -layout`
    (27 pure text-layer, 33 with an OCR fallback for image-only pages).
  - **909 scanned PDFs** continue to use the existing `.txt` OCR source
    (first two pages only; full-document OCR is out of scope for this slice).
- The 83 image-only pages inside the 60 text-layer PDFs (mostly scanned
  letterhead page 1 and a few annex/table pages) are rendered at 300 dpi with
  `pdftoppm` and OCR'd with `tesseract`. Results are cached under
  `~/.cache/ched-cmo-markdown/` (outside the repo).
- Output Markdown now has a canonical header block built from
  `data/cmo_index.jsonl` (`cmo_reference`, letterhead, normalised
  `CMO No. XX, Series of YYYY`, `SUBJECT`) instead of raw OCR letterhead,
  stamps, and release marks.
- Body structure is converted to `H1` title, `H2` article / major division,
  `H3` section, `H4` subhead (lettered, numbered all-caps, and all-caps
  subheads), with OCR normalisation for common misreads:
  - `ARTICLE |`, `ARTICLE Il`, `ARTICLE Ill`, `ARTICLE I ]`, `ARTICLE IT`
  - `Section |.`, `Section l.`, `Section I.`
  - duplicate article numbers caused by OCR (`ACTION` -> next roman numeral)
- Repeated page headers/footers, watermarks/stamps (`OFFICIAL RELEASE`,
  `RECORDS SECTION`, `CHED Central Office`, `BAGONG PILIPINAS`), CHED address
  lines, standalone page numbers, `Page N of M`, OCR garbage lines, and
  letterhead fragments are removed. For text-layer PDFs, lines repeated on
  >=30% of pages are stripped page-by-page.
- Wrapped OCR paragraph fragments and list continuations are merged instead
  of being split into separate paragraphs.
- Frontmatter adds `subject`, `source_pdf`, `text_source`, `pages_text`,
  `pages_ocr`, `pages_total`. `_markdown-report.jsonl` records the same
  source/heading statistics.
- All 969 Markdown files were regenerated with `--overwrite`. No `.pdf` or
  `.txt` files were modified or deleted (969 each remain).

## Regression summary (all 969)

| metric | value |
|---|---|
| Markdown files produced | 969 |
| empty Markdown files | 0 |
| `text_source=ocr` | 909 |
| `text_source=pdftotext-layout` | 27 |
| `text_source=pdftotext-layout+ocr-fallback` | 33 |
| pages read from text layer | 2,007 |
| pages recovered by OCR fallback | 83 |
| docs with H2 / H3 / H4 | 901 / 353 / 141 |
| total list items | 21,974 |

## Before / after — the four inspected PDFs

Before files are the previous output; after files are the regenerated files in
`downloads/<year>/`.

| document | chars before -> after | headings before -> after | lists before -> after | text source after |
|---|---|---|---|---|
| CMO No. 46, s. 2012 | 6,467 -> 6,378 | h2 2, h3 5 -> h2 1, h3 3 | 0 -> 7 | ocr |
| CMO No. 02, s. 2000 | 3,898 -> 4,009 | h2 4, h3 3, h4 1 -> h2 3, h3 3 | 0 -> 0 | ocr |
| CMO No. 14, s. 2006 | 4,773 -> 118,239 | h2 5, h3 3 -> h2 25, h3 76, h4 17 | 0 -> 194 | pdftotext-layout+ocr-fallback (71 text + 2 OCR pages) |
| CMO No. 16, s. 2025 | 5,590 -> 162,728 | h2 4, h3 6 -> h2 24, h3 130, h4 16 | 0 -> 4 | pdftotext-layout+ocr-fallback (105 text + 1 OCR page) |

### CMO No. 46, s. 2012 — header cleanup

Before:

```
Republic of the Philippines po” Highe, OFFICE OF THE PRESIDENT & > COMMISSION ON HIGHER EDUCATION Bo EFICIAL

S RELEASE § % CHED Central Office OF

me og :

CHED MEMORANDUM ORDER @, RECORDS SECTION . No. _ 46 % oa Series of 2012 Ave, up.
```

After:

```
> **Republic of the Philippines**
> **OFFICE OF THE PRESIDENT**
> **COMMISSION ON HIGHER EDUCATION**
>
> **CMO No. 46, Series of 2012**
>
> **SUBJECT:** Policy-Standard to Enhance Quality Assurance (QA) in Philippine Higher Education through an Outcomes-Based and Typology-Based QA
```

### CMO No. 14, s. 2006 — full-document structure (previously first 2 OCR pages)

Before: 4.7 KB, 5 H2 / 3 H3, no lists, `ARTICLE` headings missing or raw.
After: 118 KB, `ARTICLE I` .. `ARTICLE IX`, `Section 1` .. `Section 11`,
`#### a. Objectives`, curriculum lists, `#### FIRST YEAR` / `#### SECOND YEAR`,
and 194 list items. The source PDF has 73 pages; 71 came from the text layer
and 2 image-only pages (including page 1) were OCR'd.

### CMO No. 16, s. 2025 — cross-reference rejection

Before: raw page 1 stamps and only 4 H2 / 6 H3.
After: 24 H2 / 130 H3 / 16 H4; `Section 6. The Commission...` and
`Section 10. and Section 11...` remain body text (wrapped cross-references)
instead of becoming false headings; article sequence is `ARTICLE I` .. `ARTICLE VII`.

### CMO No. 02, s. 2000 — OCR normalisation

Before: `ARTICLE I T — TITLES OF MASTER'S DEGREE PROGRAM`, `Republic of the
Philippines OFFICE OF THE PRESIDENT ... No. _02` in body, and a footer line
`DAP Alin San Minuel Avena Orlinas Center. Pasia City` leaked into a
paragraph.
After: `ARTICLE II — TITLES OF MASTER'S DEGREE PROGRAM`, canonical header
block, no leaked footer line, and the `master's` / `degree` paragraph split
was merged.

## Verification run

```text
$ python3 scripts/ocr-to-markdown.py --overwrite
Converted 969 documents in 7.0s -> /home/kaoru/Desktop/Data/cmo/ched-cmo-search/_markdown-report.jsonl
$ ls downloads/*/*.txt | wc -l   # 969
$ ls downloads/*/*.pdf | wc -l   # 969
$ ls downloads/*/*.md  | wc -l   # 969
```

Checks on the regenerated corpus:

- 969 report rows; 0 empty Markdown files; minimum output 1,153 chars.
- 60 text-layer PDFs (`27 + 33`), 909 OCR-only documents.
- No `OFFICIAL RELEASE` / `RECORDS SECTION` noise remains in any Markdown.
- `Page N of M` is no longer emitted as a footer line; 0 standalone page-number
  lines in the regenerated files (the remaining `Page N of M` strings are
  inline OCR body text in scanned documents, a known limitation below).

## Known limitations

1. **Scanned CMOs remain 2 pages.** 909 of 969 documents only have the
   pre-existing first-two-page `.txt` OCR text. This conversion does not
   re-OCR the remaining ~80 pages per scanned PDF; full-document OCR is a
   separate, much larger job (roughly 80k pages at 300 dpi).
2. **OCR text is not corrected in the body.** Garbled words, missing periods,
   and broken list numbering (e.g. `21.` for `2.1.`, `In accordance. with`)
   remain where the OCR source has them. Only structural/header artefacts are
   normalised.
3. **Tables are not reconstructed.** Curriculum tables in text-layer PDFs are
   flattened into paragraphs, line-per-paragraph text, and H4 all-caps
   headings (`FIRST YEAR`, `FIRST SEMESTER SECOND SEMESTER`, etc.). Column
   alignment from `pdftotext -layout` is not preserved in Markdown.
4. **Repeated-line removal is heuristic.** For text-layer PDFs, any line
   repeated on >=30% of pages is dropped unless it matches section/article
   patterns. This is intended for running headers/footers/watermarks; a
   genuinely repeated short body line could also be dropped.
5. **Table of contents headings may be duplicated.** Long text-layer
   documents can contain a TOC whose `ARTICLE` / `Section` lines are also
   emitted as headings at the end. The body headings are correct; TOC
   headings are not suppressed.
6. **Signature/date lines containing `Pasig City, Philippines` are kept** as
   body text because they are legitimate issuance dates, not page footers.
7. **`pages_*` fields are 0 for OCR-only documents.** Page counts are only
   populated when a PDF text layer (including OCR fallback) is used.
8. **OCR fallback cache is local.** `~/.cache/ched-cmo-markdown/` is not
   committed; a fresh run re-OCRs the 83 image-only pages (~3.5 minutes).
