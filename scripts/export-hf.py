#!/usr/bin/env python3
"""Export the CHED CMO corpus to a Hugging Face dataset staging directory.

Outputs:
  ched_cmos.parquet   one row per CMO with metadata, Markdown body, and plain text
  markdown.tar.gz     all downloads/<year>/<stem>.md files
  metadata/           copies of data/cmo_index.csv and data/cmo_index.jsonl
  README.md           dataset card copied from docs/hf-dataset-card.md
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import tarfile
from pathlib import Path

import pandas as pd
import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
DOWNLOADS = REPO_ROOT / "downloads"
OCR_REPORT = DOWNLOADS / "_ocr-report.jsonl"
INDEX_JSONL = REPO_ROOT / "data" / "cmo_index.jsonl"
INDEX_CSV = REPO_ROOT / "data" / "cmo_index.csv"
CARD_TEMPLATE = REPO_ROOT / "docs" / "hf-dataset-card.md"

FRONTMATTER_RE = re.compile(r"^---\n(.*?)\n---\n(.*)$", re.S)


def parse_markdown(md_path: Path) -> tuple[dict, str]:
    raw = md_path.read_text(encoding="utf-8")
    m = FRONTMATTER_RE.match(raw)
    if not m:
        return {}, raw
    meta = yaml.safe_load(m.group(1)) or {}
    return meta, m.group(2).lstrip("\n")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--out",
        type=Path,
        default=REPO_ROOT.parent / "ched-cmo-hf",
        help="output staging directory (default: ../ched-cmo-hf beside the repo)",
    )
    args = ap.parse_args()
    out: Path = args.out
    out.mkdir(parents=True, exist_ok=True)

    index = {}
    for line in INDEX_JSONL.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        index[str(rec.get("url", "")).strip()] = rec

    ocr = {}
    if OCR_REPORT.exists():
        for line in OCR_REPORT.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            rec = json.loads(line)
            ocr[str(rec.get("txt_path", "")).strip()] = rec

    rows = []
    md_paths = sorted(DOWNLOADS.glob("[0-9][0-9][0-9][0-9]/*.md"))
    for md_path in md_paths:
        meta, content = parse_markdown(md_path)
        rel_md = md_path.relative_to(REPO_ROOT).as_posix()
        rel_txt = (md_path.with_suffix(".txt")).relative_to(REPO_ROOT).as_posix()
        txt_path = md_path.with_suffix(".txt")
        plain = txt_path.read_text(encoding="utf-8") if txt_path.exists() else ""
        url = str(meta.get("source_url") or "").strip()
        idx = index.get(url, {})
        ore = ocr.get(rel_txt, {})
        year_raw = meta.get("year", md_path.parent.name)
        try:
            year = int(year_raw)
        except (TypeError, ValueError):
            year = int(md_path.parent.name)
        rows.append(
            {
                "id": f"ched-cmo:{year}:{md_path.stem}",
                "source": "ched-cmo",
                "category": meta.get("category"),
                "year": year,
                "cmo_no": str(idx.get("cmo_no", "")),
                "cmo_reference": meta.get("cmo_reference") or idx.get("cmo_reference"),
                "title": meta.get("title") or idx.get("title"),
                "subject": meta.get("subject") or meta.get("title") or idx.get("title"),
                "source_url": url or idx.get("url"),
                "path": rel_md,
                "basename": md_path.stem,
                "text_path": rel_txt,
                "text_source": meta.get("text_source"),
                "page_count": ore.get("page_count", idx.get("page_count")),
                "pages_ocrd": ore.get("pages_ocrd"),
                "ocr_status": ore.get("status"),
                "ocr_error": ore.get("error"),
                "bytes_txt": ore.get("bytes_txt"),
                "file_size_bytes": idx.get("file_size_bytes"),
                "is_ocr_needed": idx.get("is_ocr_needed"),
                "is_corrupted": idx.get("is_corrupted"),
                "download_status": idx.get("status"),
                "content": content,
                "plain_text": plain,
            }
        )

    if not rows:
        raise SystemExit("no Markdown rows found")
    expected_rows = len(rows)
    missing_url = sum(1 for r in rows if r["source_url"] not in index)
    print(f"rows={len(rows)} matched_index_urls={len(rows) - missing_url} unmatched_urls={missing_url}")
    if missing_url:
        print("warning: some rows did not match cmo_index by URL")

    df = pd.DataFrame(rows).sort_values(["year", "cmo_reference", "basename"]).reset_index(drop=True)
    parquet_path = out / "ched_cmos.parquet"
    df.to_parquet(parquet_path, index=False, compression="zstd")
    print(f"wrote {parquet_path} ({parquet_path.stat().st_size / 1_000_000:.2f} MB)")

    tar_path = out / "markdown.tar.gz"
    with tarfile.open(tar_path, "w:gz") as tar:
        for md_path in md_paths:
            arcname = md_path.relative_to(REPO_ROOT).as_posix()
            info = tar.gettarinfo(str(md_path), arcname=arcname)
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            with md_path.open("rb") as fh:
                tar.addfile(info, fh)
    print(f"wrote {tar_path} ({tar_path.stat().st_size / 1_000_000:.2f} MB) with {len(md_paths)} files")

    meta_dir = out / "metadata"
    meta_dir.mkdir(exist_ok=True)
    shutil.copy2(INDEX_CSV, meta_dir / "cmo_index.csv")
    shutil.copy2(INDEX_JSONL, meta_dir / "cmo_index.jsonl")

    card = CARD_TEMPLATE.read_text(encoding="utf-8")
    (out / "README.md").write_text(card, encoding="utf-8")
    print(f"wrote {out / 'README.md'}")

    # Read-back verification
    check = pd.read_parquet(parquet_path)
    assert len(check) == expected_rows, len(check)
    assert check["content"].str.len().min() > 0, "empty markdown content found"
    with tarfile.open(tar_path, "r:gz") as tar:
        names = [m.name for m in tar.getmembers() if m.isfile()]
    assert len(names) == expected_rows, len(names)
    print(
        f"verified parquet rows={len(check)} content_chars_total={int(check['content'].str.len().sum())} "
        f"markdown_tar_files={len(names)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
