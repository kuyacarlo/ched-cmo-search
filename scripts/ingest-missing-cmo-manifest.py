#!/usr/bin/env python3
"""Append validated records from downloads/_missing-cmo-source-manifest.json.

The import is idempotent by final PDF URL. Commission Orders use ``order_no``
as ``cmo_no`` because the existing API/index schema requires a string number.
"""

from __future__ import annotations

import csv
import io
import json
import re
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / "data" / "corpus-source-manifest.json"
INDEX = ROOT / "data" / "cmo_index.jsonl"
CSV = ROOT / "data" / "cmo_index.csv"
CSV_FIELDS = [
    "year", "cmo_no", "cmo_reference", "title", "category", "url",
    "file_size_bytes", "page_count", "is_ocr_needed", "is_corrupted", "status",
]
CATEGORY_RULES = [
    (re.compile(r"scholarship|student|fellowship|stipend|tuition|financial assistance", re.I), "scholarship_student_services"),
    (re.compile(r"research|journal|rd&s?|innovation|publication", re.I), "research_journals"),
    (re.compile(r"faculty|teacher|professional development|training|workshop", re.I), "faculty_development"),
    (re.compile(r"curriculum|program|course|syllabus|k-12|k to 12|shs|stem|medical|nursing|pharmacy|radiologic|teacher education|boracay", re.I), "curriculum_program"),
    (re.compile(r"university|college|institution|heis|accredit|autonomy|deregulated|state university|private higher", re.I), "curriculum_college"),
]


def category(title: str) -> str:
    for pattern, value in CATEGORY_RULES:
        if pattern.search(title):
            return value
    return "administrative_governance"


def pdf_pages(path: Path) -> int | None:
    try:
        result = subprocess.run(["pdfinfo", str(path)], capture_output=True, text=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        return None
    for line in result.stdout.splitlines():
        if line.startswith("Pages:"):
            try:
                return int(line.split(":", 1)[1].strip())
            except ValueError:
                return None
    return None


def main() -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    rows = [json.loads(line) for line in INDEX.read_text(encoding="utf-8").splitlines() if line.strip()]
    known_urls = {row["url"] for row in rows}
    by_url = {row["url"]: row for row in rows}
    added = []
    missing_files = []
    for source in manifest:
        if source.get("status") != "downloaded":
            continue
        url = source.get("final_url") or source.get("source_url")
        if not url:
            continue
        pdf = Path(source["file_path"])
        if not pdf.is_absolute():
            pdf = ROOT / pdf
        if not pdf.is_file():
            missing_files.append(str(pdf))
            continue
        year = int(source["series_year"])
        local_pdf = str(pdf.relative_to(ROOT))
        source_type = source.get("source_type")
        number = source.get("cmo_no") if source_type == "national_cmo" else source.get("order_no")
        if number is None:
            raise ValueError(f"No order number for {url}")
        number_text = str(number).upper()
        ref_number = re.sub(r"^(\d)([A-Z])$", r"0\1\2", number_text)
        label = "CMO" if source_type == "national_cmo" else "CO"
        reference = f"{label} No. {ref_number.zfill(2) if ref_number.isdigit() else ref_number}, Series of {year}"
        if url in known_urls:
            by_url[url].update(
                cmo_no=number_text,
                cmo_reference=reference,
                title=source["title"],
                category=category(source["title"]),
                source_type=source_type,
                local_pdf=local_pdf,
            )
            continue
        row = {
            "year": year,
            "cmo_no": number_text,
            "cmo_reference": reference,
            "title": source["title"],
            "category": category(source["title"]),
            "url": url,
            "file_size_bytes": source.get("size_bytes", pdf.stat().st_size),
            "page_count": pdf_pages(pdf),
            "is_ocr_needed": True,
            "is_corrupted": False,
            "status": "downloaded",
            "source_type": source_type,
            "local_pdf": local_pdf,
        }
        rows.append(row)
        added.append(row)
        known_urls.add(url)

    if missing_files:
        raise FileNotFoundError("Manifest files missing:\n" + "\n".join(missing_files))

    rows.sort(key=lambda row: row["year"])
    INDEX.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")
    csv_urls = set()
    original_lines = []
    if CSV.exists():
        with CSV.open(encoding="utf-8", newline="") as raw:
            original_lines = raw.readlines()
        with CSV.open(encoding="utf-8", newline="") as fh:
            csv_urls = {row["url"] for row in csv.DictReader(fh) if row.get("url")}
    csv_additions = [row for row in rows if row["url"] not in csv_urls]
    if csv_additions:
        new_rows = io.StringIO(newline="")
        writer = csv.DictWriter(new_rows, fieldnames=CSV_FIELDS, extrasaction="ignore", lineterminator="\n")
        for row in csv_additions:
            flat = {**row, "is_ocr_needed": str(row["is_ocr_needed"]).lower(), "is_corrupted": str(row["is_corrupted"]).lower()}
            writer.writerow(flat)
        if not original_lines:
            original_lines = [",".join(CSV_FIELDS) + "\n"]
        CSV.write_text(original_lines[0] + new_rows.getvalue() + "".join(original_lines[1:]), encoding="utf-8")

    counts = Counter(row["category"] for row in rows)
    print(f"Added {len(added)} rows; total {len(rows)}; categories {dict(counts)}")
    print(f"Years {min(row['year'] for row in rows)}–{max(row['year'] for row in rows)}")

    manifest_path = ROOT / "data" / "manifest.json"
    metadata = json.loads(manifest_path.read_text(encoding="utf-8"))
    updates = dict(
        row_count=len(rows),
        year_min=min(row["year"] for row in rows),
        year_max=max(row["year"] for row in rows),
        categories=dict(counts),
        downloaded=sum(row.get("status") == "downloaded" for row in rows),
    )
    if any(metadata.get(key) != value for key, value in updates.items()):
        from datetime import datetime, timezone
        metadata.update(updates, generated_at=datetime.now(timezone.utc).isoformat())
        manifest_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
