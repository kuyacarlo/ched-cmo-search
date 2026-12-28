#!/usr/bin/env python3
"""
OCR corpus script: OCR downloaded CHED CMO PDFs into per-CMO text artifacts.

Inputs
------
_fetch-report.jsonl          (repo root; written by scripts/fetch-corpus.py)
downloads/<year>/<file>.pdf   (the downloaded PDFs)

For every entry with status "ok" this script:
  1. reads the page count with `pdfinfo` (fast, no rasterization),
  2. rasterizes at most --max-pages pages with `pdftoppm`,
  3. OCRs each page image with `tesseract`,
  4. writes the concatenated text to downloads/<year>/<basename>.txt
     (deterministic path: same basename as the PDF, .txt instead of .pdf).

Outputs
-------
downloads/<year>/<basename>.txt   per-CMO OCR text
_ocr-report.jsonl                one JSON line per attempted PDF

Re-runnable: a PDF whose .txt already exists and is non-empty is skipped.

Usage
-----
    python3 scripts/ocr-corpus.py                 # bounded default: 2 pages
    python3 scripts/ocr-corpus.py --max-pages 0   # full text of every page
    python3 scripts/ocr-corpus.py --limit 5       # smoke test on 5 PDFs
    python3 scripts/ocr-corpus.py --year 2005 --max-pages 0 --force \\
        --files-from redo.txt --jobs 4            # bounded full re-OCR of 2005
    python3 scripts/ocr-corpus.py --source-manifest data/corpus-source-manifest.json \\
        --year 1994 --max-pages 0 --jobs 4        # ingest new records on a worker node

Flags that keep a run bounded: --year, --files-from, --limit, --jobs. --force
re-OCRs PDFs whose .txt already exists (default behaviour skips them). The
report is always merged by txt_path, so a bounded run keeps the pages_ocrd
facts already recorded for other PDFs.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DOWNLOADS_DIR = REPO_ROOT / "downloads"
FETCH_REPORT = REPO_ROOT / "_fetch-report.jsonl"
OCR_REPORT = DOWNLOADS_DIR / "_ocr-report.jsonl"

# Tesseract is installed for this user (no root) at ~/.local/bin/tesseract.
TESSERACT_CMD = os.environ.get(
    "TESSERACT_CMD", shutil.which("tesseract") or str(Path.home() / ".local/bin/tesseract")
)

# A page whose OCR yields less than this many stripped characters is treated as
# an OCR failure for that page (blank/unsreadable scan).
MIN_CHARS_PER_PAGE = 20


def load_fetch_report(include_skipped: bool = False, path: Path | None = None):
    """Return the fetch-report entries that name a PDF we can OCR.

    Default: entries with status == 'ok'. With include_skipped the 'skipped'
    entries count too - scripts/fetch-corpus.py marks a PDF 'skipped' when it
    was already on disk, which is exactly the case for a re-OCR run.
    """
    report_path = path or FETCH_REPORT
    if not report_path.exists():
        sys.exit(f"missing {report_path}; run scripts/fetch-corpus.py first")
    wanted = {"ok", "skipped"} if include_skipped else {"ok"}
    with open(report_path, encoding="utf-8") as f:
        entries = [json.loads(line) for line in f if line.strip()]
    return [e for e in entries if e.get("status") in wanted]


def load_source_manifest(path: Path) -> list[dict]:
    """Convert downloaded manifest entries to the OCR worker's input shape."""
    entries = json.loads(path.read_text(encoding="utf-8"))
    out = []
    for source in entries:
        if source.get("status") != "downloaded":
            continue
        local_path = Path(source.get("file_path") or "")
        if not local_path.is_absolute():
            local_path = REPO_ROOT / local_path
        source_type = source.get("source_type")
        number = source.get("cmo_no") if source_type == "national_cmo" else source.get("order_no")
        label = "CMO" if source_type == "national_cmo" else "CO"
        ref_number = str(number).upper() if number else ""
        if re.fullmatch(r"\d[A-Z]", ref_number):
            ref_number = f"0{ref_number}"
        elif ref_number.isdigit():
            ref_number = ref_number.zfill(2)
        reference = f"{label} No. {ref_number}, Series of {source['series_year']}" if ref_number else ""
        out.append({
            "year": int(source["series_year"]),
            "filename": local_path.name,
            "url": source.get("final_url") or source.get("source_url"),
            "cmo_reference": reference,
            "status": "ok",
        })
    return out


def pdf_page_count(pdf_path: Path) -> int:
    """Page count via pdfinfo (falls back to 0 on failure)."""
    result = subprocess.run(
        ["pdfinfo", str(pdf_path)], capture_output=True, text=True
    )
    if result.returncode != 0:
        return 0
    for line in result.stdout.splitlines():
        if line.startswith("Pages:"):
            try:
                return int(line.split(":", 1)[1].strip())
            except ValueError:
                return 0
    return 0


def rasterize(pdf_path: Path, out_prefix: Path, first: int, last: int) -> list:
    """Rasterize pages first..last (1-based, inclusive) as PNG; ordered paths."""
    cmd = ["pdftoppm", "-png", "-r", "300", "-f", str(first), "-l", str(last)]
    cmd += [str(pdf_path), str(out_prefix)]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"pdftoppm failed: {result.stderr.strip()[:300]}")
    return sorted(out_prefix.parent.glob(f"{out_prefix.name}-*.png"))


def ocr_image(image_path: Path) -> str:
    """OCR one page image with tesseract; return the text."""
    out_base = image_path.with_suffix("")
    subprocess.run(
        [TESSERACT_CMD, str(image_path), str(out_base)],
        capture_output=True, text=True, check=True,
    )
    txt_path = out_base.with_suffix(".txt")
    text = txt_path.read_text(encoding="utf-8") if txt_path.exists() else ""
    for ext in (".txt", ".box"):
        p = out_base.with_suffix(ext)
        if p.exists():
            p.unlink()
    return text


def prior_report_entries() -> dict:
    """Existing report entries keyed by txt_path (facts survive a re-run)."""
    prior = {}
    if OCR_REPORT.exists():
        with open(OCR_REPORT, encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                try:
                    old = json.loads(line)
                except json.JSONDecodeError:
                    continue
                prior[old.get("txt_path")] = old
    return prior


def process_pdf(entry: dict, max_pages: int, prior: dict | None = None,
                force: bool = False, chunk_pages: int = 15) -> dict:
    """OCR one PDF; return its report entry."""
    year = entry["year"]
    filename = entry["filename"]
    pdf_path = DOWNLOADS_DIR / str(year) / filename
    txt_path = (DOWNLOADS_DIR / str(year) / filename).with_suffix(".txt")

    report = {
        "url": entry.get("url"),
        "cmo_reference": entry.get("cmo_reference"),
        "year": year,
        "filename": filename,
        "pdf_path": str(pdf_path.relative_to(REPO_ROOT)),
        "txt_path": str(txt_path.relative_to(REPO_ROOT)),
        "page_count": None,
        "pages_ocrd": 0,
        "bytes_txt": 0,
        "status": "failed",
        "error": None,
        "seconds": 0.0,
        "skipped": False,
    }

    if not pdf_path.exists():
        report["error"] = "pdf missing on disk"
        return report

    # Re-runnable: skip a non-empty existing output (unless --force).
    if txt_path.exists() and txt_path.stat().st_size > 0 and not force:
        old = (prior or {}).get(str(txt_path.relative_to(REPO_ROOT)))
        page_count = pdf_page_count(pdf_path)
        report.update(
            status="skipped",
            skipped=True,
            page_count=page_count if page_count else (old or {}).get("page_count"),
            pages_ocrd=(old or {}).get("pages_ocrd", 0),
            bytes_txt=txt_path.stat().st_size,
        )
        return report

    started = time.time()
    tmp_dir = Path(tempfile.mkdtemp(prefix="ocr-cmo-"))
    try:
        page_count = pdf_page_count(pdf_path)
        report["page_count"] = page_count
        if page_count == 0:
            report["error"] = "unreadable pdf (pdfinfo reported 0 pages)"
            return report

        last_page = page_count if max_pages == 0 else min(page_count, max_pages)
        prefix = tmp_dir / "page"
        texts = []
        empty_pages = []
        pages_done = 0
        # Chunked so a 100+ page scan never holds every page image on disk at once.
        for first in range(1, last_page + 1, chunk_pages):
            last = min(first + chunk_pages - 1, last_page)
            images = rasterize(pdf_path, prefix, first, last)
            for img in images:
                page_text = ocr_image(img)
                if len(page_text.strip()) < MIN_CHARS_PER_PAGE:
                    empty_pages.append(img.name)
                texts.append(page_text)
                pages_done += 1
                img.unlink(missing_ok=True)

        combined = "\n\n".join(t.strip() for t in texts if t.strip())
        txt_path.parent.mkdir(parents=True, exist_ok=True)
        txt_path.write_text(combined, encoding="utf-8")

        report["pages_ocrd"] = pages_done
        report["bytes_txt"] = len(combined.encode("utf-8"))
        if not combined.strip():
            report["status"] = "failed"
            report["error"] = "empty OCR output"
        elif empty_pages:
            report["status"] = "partial"
            report["error"] = f"near-empty pages: {', '.join(empty_pages[:5])}"
        else:
            report["status"] = "ok"
    except Exception as exc:  # noqa: BLE001 - one bad PDF must not kill the run
        report["status"] = "failed"
        report["error"] = f"{type(exc).__name__}: {exc}"
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        report["seconds"] = round(time.time() - started, 2)
    return report


def write_report(reports: list) -> None:
    """Merge this run's entries into _ocr-report.jsonl, keyed by txt_path.

    A --limit or partial run must not drop the lines recorded by earlier runs,
    so previous entries for PDFs not touched this time are preserved.
    """
    merged = {}
    if OCR_REPORT.exists():
        with open(OCR_REPORT, encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                try:
                    old = json.loads(line)
                except json.JSONDecodeError:
                    continue
                merged[old.get("txt_path")] = old
    for rep in reports:
        merged[rep["txt_path"]] = rep
    ordered = sorted(merged.values(), key=lambda r: (r.get("year") or 0, r.get("filename") or ""))
    with open(OCR_REPORT, "w", encoding="utf-8") as f:
        for rep in ordered:
            f.write(json.dumps(rep) + "\n")


def main() -> int:
    ap = argparse.ArgumentParser(
        description="OCR downloaded CHED CMO PDFs into per-CMO text artifacts."
    )
    ap.add_argument(
        "--max-pages", type=int, default=2,
        help="pages to OCR per PDF; 0 = all pages (default: 2)",
    )
    ap.add_argument("--limit", type=int, default=0, help="stop after N PDFs (0 = all)")
    ap.add_argument(
        "--year", type=int, action="append", default=None,
        help="only process this year (repeatable); default: every year in the report",
    )
    ap.add_argument(
        "--files-from", type=Path, default=None,
        help="only process the PDF basenames listed in this file (one per line)",
    )
    ap.add_argument(
        "--force", action="store_true",
        help="re-OCR PDFs whose .txt already exists and is non-empty",
    )
    ap.add_argument(
        "--jobs", type=int, default=1,
        help="PDFs processed in parallel (default: 1)",
    )
    ap.add_argument(
        "--chunk-pages", type=int, default=15,
        help="pages rasterized per batch to bound temp disk (default: 15)",
    )
    ap.add_argument(
        "--fetch-report", type=Path, default=None,
        help="fetch report to read entries from (default: _fetch-report.jsonl)",
    )
    ap.add_argument(
        "--source-manifest", type=Path, default=None,
        help="manifest of newly downloaded PDFs; entries with status=downloaded are OCR'd",
    )
    ap.add_argument(
        "--include-skipped", action="store_true",
        help="also process fetch entries with status 'skipped' (PDF already on disk)",
    )
    args = ap.parse_args()

    if not Path(TESSERACT_CMD).exists() and not shutil.which(TESSERACT_CMD):
        sys.exit(f"tesseract not found at {TESSERACT_CMD}")

    entries = (
        load_source_manifest(args.source_manifest)
        if args.source_manifest
        else load_fetch_report(args.include_skipped, args.fetch_report)
    )
    if args.year:
        years = set(args.year)
        entries = [e for e in entries if e.get("year") in years]
    if args.files_from:
        wanted = {
            line.strip() for line in args.files_from.read_text(encoding="utf-8").splitlines()
            if line.strip()
        }
        entries = [e for e in entries if e["filename"] in wanted]
    if args.limit:
        entries = entries[: args.limit]

    prior = prior_report_entries()

    print(f"OCR {len(entries)} PDFs (max_pages={args.max_pages or 'all'}, "
          f"force={args.force}, jobs={args.jobs}) using {TESSERACT_CMD}")
    started = time.time()
    reports = [None] * len(entries)

    def finish(i: int, rep: dict) -> None:
        reports[i] = rep
        flag = rep["status"]
        if rep["error"]:
            flag += f" ({rep['error'][:80]})"
        print(f"  [{i + 1}/{len(entries)}] {rep['year']}/{rep['filename']}: {flag} "
              f"{rep['pages_ocrd']}p {rep['bytes_txt']}B {rep['seconds']}s", flush=True)

    jobs = max(1, args.jobs)
    if jobs == 1:
        for i, entry in enumerate(entries):
            finish(i, process_pdf(entry, args.max_pages, prior, args.force, args.chunk_pages))
    else:
        with ThreadPoolExecutor(max_workers=jobs) as pool:
            futures = {
                pool.submit(process_pdf, entry, args.max_pages, prior, args.force,
                            args.chunk_pages): i
                for i, entry in enumerate(entries)
            }
            for fut in as_completed(futures):
                i = futures[fut]
                try:
                    rep = fut.result()
                except Exception as exc:  # noqa: BLE001 - keep the run alive
                    entry = entries[i]
                    rep = {
                        "url": entry.get("url"),
                        "cmo_reference": entry.get("cmo_reference"),
                        "year": entry.get("year"),
                        "filename": entry.get("filename"),
                        "pdf_path": None,
                        "txt_path": None,
                        "page_count": None,
                        "pages_ocrd": 0,
                        "bytes_txt": 0,
                        "status": "failed",
                        "error": f"{type(exc).__name__}: {exc}",
                        "seconds": 0.0,
                        "skipped": False,
                    }
                finish(i, rep)

    # Merge into the existing report: a bounded (year/limit/files) run must not
    # drop the pages_ocrd facts recorded for every other PDF.
    write_report(reports)

    elapsed = round(time.time() - started, 1)
    counts = {}
    for rep in reports:
        counts[rep["status"]] = counts.get(rep["status"], 0) + 1
    print(f"\nDone in {elapsed}s -> {OCR_REPORT.relative_to(REPO_ROOT)}")
    print("  " + ", ".join(f"{k}: {v}" for k, v in sorted(counts.items())))
    return 0 if counts.get("failed", 0) == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
