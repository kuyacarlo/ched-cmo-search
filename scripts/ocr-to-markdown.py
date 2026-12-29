#!/usr/bin/env python3
"""Convert CHED CMO text sources into structured Markdown.

Two text sources are supported:

* ``pdftotext -layout`` for PDFs that carry an embedded text layer.  Pages
  without a text layer (usually the scanned letterhead page) fall back to
  Tesseract OCR so the document preamble is not lost.
* The existing Tesseract ``.txt`` artifact for scanned PDFs.

The converter strips letterhead / stamp / watermark / footer noise, emits a
canonical header block grounded in ``data/cmo_index.jsonl`` (reference,
series, subject), and builds a varying-depth heading hierarchy:

    H1 document title
    H2 ARTICLE / major division (or Section when there are no articles)
    H3 Section (or subhead when there are no articles)
    H4 subheads inside a section

Usage:
    python3 scripts/ocr-to-markdown.py [--limit N] [--overwrite] [--report PATH]
        [--year YYYY ...] [--files-from PATH]

Bounded selectors (same shape as scripts/ocr-corpus.py): --year is repeatable
and restricts the run to ``downloads/<year>/*.txt``; --files-from takes one
basename per line (.txt or .pdf suffix, or a bare stem). Both are applied
before --limit. The report is merged by md_path, so a bounded run keeps the
entries already recorded for every other document.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DOWNLOADS_DIR = REPO_ROOT / "downloads"
INDEX_PATH = REPO_ROOT / "data" / "cmo_index.jsonl"
DEFAULT_REPORT = REPO_ROOT / "_markdown-report.jsonl"
TEXT_LAYER_SCAN = REPO_ROOT / "_text-layer-scan.jsonl"
CACHE_DIR = Path.home() / ".cache" / "ched-cmo-markdown"

TESSERACT_CMD = os.environ.get("TESSERACT_CMD") or shutil.which("tesseract") or str(
    Path.home() / ".local" / "bin" / "tesseract"
)
MIN_PAGE_CHARS = 50

# ---------------------------------------------------------------------------
# Line classification patterns
# ---------------------------------------------------------------------------

SUBJECT_RE = re.compile(r"^(?:SUBJECT|Subject)\s*[:：\-–—]\s*(.*)$")

BODY_START_RE = re.compile(
    r"^(?:"
    r"In\s+accordance|Pursuant|By\s+virtue|WHEREAS|Now,?\s+therefore|"
    r"The\s+Commission|Republic\s+Act|"
    r"Section\s|ARTICLE\b|Article\s+[IVXLC\d]"
    r")"
)

SECTION_RE = re.compile(
    r"^(?:Section|SECTION|Sec\.?|SEC\.?)\s*([0-9Il|]{1,4}[A-Za-z]?)"
    r"\s*[.,:;)\]]?\s*(.*)$"
)

ARTICLE_RE = re.compile(
    r"^(ARTICLE|Article|RULE|Rule|PART|Part|ANNEX|Annex|APPENDIX|Appendix|"
    r"SCHEDULE|Schedule)\s*([IVXLCDM|Il1il]+|[0-9]{1,2})?\s*[.:\-–—]?\s*(.*)$"
)

ARTICLE_FIX_RE = re.compile(
    r"^((?:ARTICLE|Article|RULE|Rule|PART|Part|ANNEX|Annex|APPENDIX|Appendix|SCHEDULE|Schedule)\s+)([IVXLCDM|Il1il]+)"
    r"((?:\s*\])+)\s*(.*)$"
)

ARTICLE_SPLIT_ROMAN_RE = re.compile(
    r"^((?:ARTICLE|Article|ANNEX|Annex|APPENDIX|Appendix|SCHEDULE|Schedule)\s+)([IVXLC|Il1]+)\s+([TI|])\b\s*[—\-–]?\s*(.*)$"
)

ROMAN_NUMERALS = {
    "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII",
    "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX",
}

SENTENCE_VERB_RE = re.compile(
    r"\b(?:shall|must|should|may|might|is|are|was|were|has|have|had|"
    r"aims?|means?|refers?|includes?|covers?|consists?|presents?|provides?|"
    r"contains?|shows?|lists?|describes?|specifies?|designed|leading|"
    r"implements?|graduate[sd]?)\b",
    re.I,
)

NUM_HEAD_RE = re.compile(
    r"^(\d+)[.)]\s+([A-Z][A-Z0-9 &/,\-()'”.]{2,}[.:])\s*(.*)$"
)

ROMAN_HEAD_RE = re.compile(r"^([IVXLCDM]+)[.)]\s+(.+)$")

LETTER_HEAD_RE = re.compile(r"^\(?([a-z])\)?[.)]\s+(.*)$")

LIST_PATTERNS = [
    ("num", 0, re.compile(r"^\(?(\d+)[.)]\s+(.*)$")),
    ("alpha_upper", 1, re.compile(r"^\(?([A-Z])[.)]\s+(.*)$")),
    ("alpha", 1, re.compile(r"^\(?([a-z])[.)]\s+(.*)$")),
    ("roman", 2, re.compile(r"^\(?([ivxlcdm]+)[.)]\s+(.*)$")),
    ("bullet", 0, re.compile(r"^([•·▪◦*\-]|e¢|e|¢|°|©|‘¢)\s+(.*)$")),
]

FOOTER_RE = re.compile(
    r"(?:ched\.gov\.ph|Web\s*Site\s*:|Website\s*:|Tel\.?\s*Nos|Fax\s*No|"
    r"Higher\s+Education\s+Deve\w*ment\s+Center|Education\s+Development\s+Center\s+Building|"
    r"C\.?\s*P\.?\s*Garcia\s+Ave|UP\s+Campus,?\s*Diliman|"
    r"DAP\s+[A-Z][A-Za-z]+|Ortigas\s+Cent\w*|Pasia City|San Miguel Aven\w*|"
    r"Pasig City\s*\d{0,4}\s*Philippines|"
    # Old 1995 CHED phones + modern clusters.
    r"633-1980|633-1981|633-1927|633-1925|633-1926|632-7200|Telelax|"
    r"441-1228|988-0002|441-0750|441-1254|441-1235|441-1255|441-8910|441-1171|352-1871|411-8910|"
    r"info@ched\.gov\.ph|\+63\s*2\s*\d)",
    re.I,
)

INLINE_FURNITURE_RE = re.compile(
    r"(?:\b(?:441-1228|988-0002|441-0750|441-1254|441-1235|441-1255|441-8910|441-1171|352-1871|411-8910)\b[,;\s]*)+"
    r"(?:Republic\s+of\s+the\s+Philippines.*)?$",
    re.I,
)

SIGNATORY_NAME_RE = re.compile(
    r"(?:\b(?:DPA|PH\.?\s*D\.?|ED\.?\s*D\.?|M\.?D\.?|LL\.?M\.?|CESO|LL\.?B\.?)\b|"
    r"^\s*\(?SGD\.?\)?\s+|"
    r"\b(?:PROSPERO\s+E\.?\s+DE\s+VERA|DE\s+VERA|LICUANAN|VITRIOLO|PUNO|ANGELES|VALISNO|"
    r"ESTER\s+A\.?\s+GARCIA|ESTER\s+ALBANO\s+GARCIA|ALCALA|NOLASCO|LANTICAN|BENITEZ|PADILLA|ESPINO|SYJUCO|"
    r"SHIRLEY\s+C\.?\s*AGRUPIS|RICARDO\s+T\.+\s*GLORIA|EDUARDO\s+R\.?\s*E[RB]MITA|MANUEL\s+D\.?\s*PUNZAL)\b|"
    r"^(?:HON|MON|DR)\.\s+[A-Z])",
    re.I,
)

SIGNATORY_ROLE_RE = re.compile(
    r"^(?:chair(?:man|person)?|commissioner|officer[\s\-]*in[\s\-]*charge|oic|"
    r"executive\s+director|office\s+of\s+the\s+chair)\b",
    re.I,
)

FORM_LABEL_RE = re.compile(
    r"^(?:INSTITUTION|DEPARTMENT|SCHOOL\s+YEAR|SEMESTER|POSITION|HOME\s+INSTITUTION|"
    r"DESTINATION|PERIOD\s+OF\s+TRAVEL|PURPOSE\s+OF\s+TRAVEL|ESTIMATED\s+COST|"
    r"CHARGEABLE\s+AGAINST|RECOMMENDING\s+APPROVAL|APPROVED|DEALER/SUPPLIER|"
    r"AMOUNT|TOTAL|NAME|DATE|SIGNATURE|WITNESSETH|ACKNOWLEDGMENT|CERTIFICATION|"
    r"INVOICE/O\.?R\.?\s*NO\.?|OFFICE\s+OF\s+THE\s+PRESIDENT|COMMISSION\s+ON\s+HIGHER\s+EDUCATION|"
    r"CHAIR(?:MAN|PERSON)|COMMISSIONER|OFFICER[\s\-]*IN[\s\-]*CHARGE|"
    r"SIGNED\s+IN\s+THE\s+PRESENCE\s+OF|AUTHORIZED\s+INSTITUTIONAL\s+SIGNATURE|"
    r"SUBJECT\s*:)\b",
    re.I,
)

GARBAGE_HEADING_RE = re.compile(
    r"(?:DAONAARwWN|OMNAARWN|NQAaRON|NOARON|NOARWN|NQAARON|WOwWHLW|CIAT\|\s*PAT|[A-Z]*RWN\s*=|^[_\s*.,]+SUBJECT\s*:|"
    r"([A-Za-z])\1{4,}|"
    r"\b[BCDFGHJKLMNPQRSTVWXZbcdfghjklmnpqrstvwxz]{6,}\b|"
    r"^[A-Z]{2,6}\.\s*[A-Z]{2,4}$|"
    r"\b(?:SCHSTNO|SCHNAME|SCHDIST|SCHCITY|SCCHDIST|FUNSNPLP)\b|"
    r"\b[A-Z]{16,}\b)",
    re.I,
)

STAMP_RE = re.compile(
    r"(?:OFFICIAL\s*RELEASE|CHED\s+Central\s+O(?:ff|f)ice|RECORDS\s+SEC(?:TION|ON)|"
    r"BAGONG\s+PILIPINAS|CHED\s+CENTRAL)",
    re.I,
)

LETTERHEAD_RE = re.compile(
    r"^(?:republic\s+of\s+the\s+philippines|office\s+of\s+the\s+president|"
    r"commission\s+on\s+higher\s+education|ched\s+memorandum\s+order(?:\s*\(cmo\))?)$",
    re.I,
)

HEADER_FRAGMENT_RE = re.compile(
    r"^(?:No\.?\s*[_:\s]*\d{1,3}\b|Series\s+of\s+\d{4}|"
    r"CHED\s+MEMORANDUM\s+ORDER|MEMORANDUM\s+ORDER\s+No\.?)",
    re.I,
)

PAGE_NUM_RE = re.compile(
    r"^(?:page\s*\d+(?:\s*(?:of|/)\s*\d+)?|\d{1,3}(?:\s*(?:of|/)\s*\d{1,3})?)\s*[|:=.\-–—]*\s*$", re.I
)
PAGE_OF_RE = re.compile(r"\bPage\s+\d+\s+(?:of|/)\s+\d+\b", re.I)
PAGE_OF_DANGLING_RE = re.compile(r"\bPage\s+\d+\s+of\s*$", re.I)
PAGE_OF_STRIP_RE = re.compile(r"\s*\bPage\s+\d+\s+(?:of|/)\s+\d+\b\s*", re.I)
SEP_RE = re.compile(r"^[\sxX*_\-—=~.·•]{2,}$")

HEADER_VOCAB = {
    "republic", "of", "the", "philippines", "office", "president", "commission",
    "on", "higher", "education", "ched", "memorandum", "order", "cmo", "no",
    "series", "official", "release", "central", "records", "section", "bagong",
    "pilipinas", "highe", "po", "date", "received", "copy", "forwarded", "to",
    "all", "and", "ave", "garcia", "diliman", "quezon", "city", "cp", "s",
}

SHORT_TITLE_STOPWORDS = {
    "the", "this", "these", "those", "all", "a", "an", "in", "it", "for", "to",
    "based", "pursuant", "under", "whereas", "by", "as", "at", "on", "of",
}


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def clean_line(line: str) -> str:
    return re.sub(r"[ \t\u00a0]+", " ", line.replace("\r", " ")).strip()


def is_all_caps_heading(line: str) -> bool:
    """Heuristic: short-ish line made mostly of uppercase words."""
    if not line or len(line) > 120:
        return False
    if re.search(r"\d", line):
        return False
    if len(line.split()) > 12:
        return False
    if re.search(r"[.!?;,]$", line) and len(line.split()) <= 3:
        return False
    if re.search(r"[.!?;]$", line) and len(line.split()) > 8:
        return False
    letters = [c for c in line if c.isalpha()]
    if len(letters) < 4:
        return False
    upper = sum(1 for c in letters if c.isupper())
    if upper / len(letters) < 0.85:
        return False
    # Reject roman-numeral-ish or single-token garbage.
    if len(line.split()) == 1 and len(line) <= 5:
        return False
    # Reject signatory names, generic form-field labels, and OCR column-number garbage.
    if SIGNATORY_NAME_RE.search(line):
        return False
    if GARBAGE_HEADING_RE.search(line):
        return False
    if FORM_LABEL_RE.match(line) and len(line.split()) <= 7:
        return False
    return True


def fix_roman_in_context(s: str) -> str:
    """Fix OCR-corrupted Roman numerals (e.g. Vill -> VIII, lV -> IV) only in Roman contexts."""
    def _repl_kw(m: re.Match) -> str:
        tok = m.group(3)
        if tok.isdigit():
            return m.group(0)
        norm = norm_roman(tok)
        if norm and norm != tok and norm in ROMAN_NUMERALS:
            return f"{m.group(1)}{m.group(2)}{norm}"
        return m.group(0)

    s = re.sub(
        r"\b(ARTICLE|Article|SECTION|Section|ANNEX|Annex|APPENDIX|Appendix|RULE|Rule|PART|Part)"
        r"(\s+)([IVXLCDMivxlcdm|1]{2,6}|[IVX])\b",
        _repl_kw,
        s,
    )
    m = re.match(r"^([IVXLCDMivxlcdm|1]{2,6})([.)]\s+.*)$", s)
    if m and not m.group(1).isdigit():
        tok = m.group(1)
        norm = norm_roman(tok)
        if norm and norm != tok and norm in ROMAN_NUMERALS:
            s = f"{norm}{m.group(2)}"
    return s


def norm_roman(tok: str) -> str:
    if not tok:
        return ""
    t = tok.strip()
    if re.fullmatch(r"[|Il1il]+", t):
        t = re.sub(r"[|Il1il]", "I", t)
    elif re.fullmatch(r"[IVXLCDMivxlcdm|1]+", t):
        t = re.sub(r"[l|1i]", "I", t).upper()
        if re.fullmatch(r"[IVXLCDM]+", t):
            return t
    if re.fullmatch(r"[IVXLCDM]+", t):
        return t
    return tok.strip()


def norm_section_num(tok: str) -> str:
    if not tok:
        return ""
    t = tok.strip()
    if t.upper() in ROMAN_NUMERALS and len(t) >= 2:
        return t.upper()
    if re.fullmatch(r"[Il|]+[A-Za-z]?", t):
        core = t[:-1] if t[-1].isalpha() else t
        suffix = t[-1] if t[-1].isalpha() else ""
        t = re.sub(r"[Il|]", "1", core) + suffix
    return t


def fix_article_line(s: str) -> str:
    m = re.match(r"^((?:ARTICLE|Article|ANNEX|Annex|APPENDIX|Appendix|SCHEDULE|Schedule)\s+)([Il1|]+)T\b\s*(.*)$", s)
    if m:
        tok = re.sub(r"[Il1|]", "I", m.group(2)) + "I"
        return f"{m.group(1)}{tok} {m.group(3)}".rstrip()
    m = ARTICLE_SPLIT_ROMAN_RE.match(s)
    if m:
        extra = "I" if m.group(3) in ("T", "I", "|") else m.group(3)
        tok = m.group(2) + extra
        return f"{m.group(1)}{tok} {m.group(4)}".rstrip()
    m = ARTICLE_FIX_RE.match(s)
    if not m:
        return s
    tok = m.group(2) + "I" * m.group(3).count("]")
    return f"{m.group(1)}{tok} {m.group(4)}".rstrip()


def is_garbled_text(text: str) -> bool:
    """Detect broken PDF font-encoding / missing-ToUnicode output."""
    words = re.findall(r"[A-Za-z]+", text)
    if len(words) < 60:
        return False
    singles = len(re.findall(r"\b[B-HJ-Zb-hj-z]\b", text))
    return (singles / len(words)) > 0.045


def is_table_like_line(s: str) -> bool:
    """Detect curriculum/schedule/directory table rows so they are not smashed into paragraphs."""
    if not s:
        return False
    if s.count("|") >= 2:
        return True
    if len(s) > 220:
        return False
    if re.search(r"\bTOTAL\b\s*\|?\s*\d{1,3}\s+\d{1,3}", s, re.I):
        return True
    if "|" in s and len(s.split("|")) >= 2 and re.search(r"\b(?:Lec|Lab|Units|Hours|TOTAL|Drafting|Prerequisites)\b", s, re.I):
        return True
    if re.search(r"\s\d{1,2}\s+\d{1,2}\s+\d{1,2}(?:\s|$)", s):
        return True
    if re.search(r"\s\d{1,3}(?:,\d{3})*(?:\.\d{2})\s+\d{1,3}(?:,\d{3})*(?:\.\d{2})", s):
        return True
    if re.match(r"^(?:[1-4](?:st|nd|rd|th|\"4|\*)|tt|4st)\s+year\s*[—\-–]\s*[12]", s, re.I):
        return True
    return False


def is_signatory_heading(line: str, next_line: str = "") -> bool:
    if SIGNATORY_NAME_RE.search(line) and len(line.split()) <= 10:
        return True
    if next_line and SIGNATORY_ROLE_RE.match(next_line) and len(line.split()) <= 8:
        return True
    return False


def is_noise_line(s: str) -> bool:
    if not s:
        return False
    if PAGE_NUM_RE.match(s):
        return True
    if PAGE_OF_DANGLING_RE.search(s) and len(s) < 100:
        return True
    if PAGE_OF_RE.search(s) and len(s) < 100:
        return True
    if FOOTER_RE.search(s) and len(s) < 300:
        return True
    if STAMP_RE.search(s) and len(s) < 120:
        return True
    if SEP_RE.match(s):
        return True
    if LETTERHEAD_RE.match(s) or HEADER_FRAGMENT_RE.match(s):
        return True
    alnum = sum(c.isalnum() for c in s)
    if alnum == 0:
        return True
    if len(s) <= 4 and alnum <= 2:
        return True
    toks = s.split()
    if len(toks) >= 5 and sum(len(t) for t in toks) / len(toks) < 2.6 and not re.search(r"\d", s):
        return True
    if len(toks) >= 2 and sum(len(t) for t in toks) / len(toks) < 2.0 and not re.search(r"\d", s):
        return True
    if len(s) >= 8 and (alnum / max(1, len(s))) < 0.5:
        return True
    if ("®" in s or "©" in s) and len(s) <= 24 and len(toks) <= 3:
        return True
    # Drop trailing file-path / backup / document-filename footer artifacts.
    if len(s) <= 100 and re.search(r"(?:Files\s*\(Disk\)|\(back-up\)|t/c\.CMOs|\b[a-z]+\s+needs\.\s*doc\s*$)", s, re.I):
        return True
    return False


def looks_like_header_fragment(s: str) -> bool:
    if not s or BODY_START_RE.match(s):
        return False
    toks = re.findall(r"[A-Za-z]+", s.lower())
    if not toks or len(toks) > 8:
        return False
    return all(t in HEADER_VOCAB for t in toks)


# ---------------------------------------------------------------------------
# Metadata helpers
# ---------------------------------------------------------------------------

def load_index() -> dict[tuple[str, str], dict]:
    index: dict[tuple[str, str], dict] = {}
    if not INDEX_PATH.exists():
        return index
    with INDEX_PATH.open(encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            url = str(row.get("url") or "")
            base = url.split("?", 1)[0].rsplit("/", 1)[-1]
            if base.lower().endswith(".pdf"):
                base = base[:-4]
            if base:
                index[(str(row.get("year") or ""), base)] = row
            local_pdf = str(row.get("local_pdf") or "")
            local_base = Path(local_pdf).stem if local_pdf else ""
            if local_base:
                index[(str(row.get("year") or ""), local_base)] = row
    return index


def load_text_layer_map() -> dict[str, str]:
    """Map relative PDF path -> scan verdict (e.g. 'text-layer')."""
    out: dict[str, str] = {}
    if not TEXT_LAYER_SCAN.exists():
        return out
    with TEXT_LAYER_SCAN.open(encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            pdf = row.get("pdf_path") or row.get("path")
            verdict = row.get("verdict") or row.get("classification") or row.get("status")
            if pdf and verdict:
                out[str(pdf)] = str(verdict)
    return out


def clean_ref(meta: dict, stem: str, year: str) -> str:
    ref = (meta.get("cmo_reference") or "").replace("“", "").replace("”", "").strip()
    co = re.match(r"^CO\s*(?:No\.?)?\s*([0-9]{1,3}[A-Za-z]?)", ref, re.I)
    if co:
        number = re.sub(r"^(\d)([A-Z])$", r"0\1\2", co.group(1).upper())
        return f"CO No. {number.zfill(2) if number.isdigit() else number}, Series of {year}"
    m = re.search(r"\bCMO\b[^0-9]{0,10}(\d{1,3}|[A-Z])\b", ref, re.I)
    num = m.group(1) if m else None
    if not num:
        m = re.search(r"(?:CMO[-_.\s]*)?No\.?[-_.\s]*(\d{1,3})", stem, re.I)
        num = m.group(1) if m else None
    if num:
        if num.isdigit() and len(num) == 1:
            num = num.zfill(2)
        return f"CMO No. {num}, Series of {year}"
    return ref or stem


def derive_subject(meta: dict, ocr_subject: str) -> str:
    title = (meta.get("title") or "").strip().strip("“”\"")
    ref = (meta.get("cmo_reference") or "").strip()
    if title:
        t = re.sub(
            r"^(?:CMO|CO)\s*(?:No\.?)?\s*[0-9A-Za-z]+\s*,?\s*(?:s\.?|series\s+of)\s*\d{4}\s*[,:;\-–—]*\s*",
            "",
            title,
            flags=re.I,
        )
        t = t.strip().strip("“”\"").strip(" ,;:-")
        if t and t.lower() != ref.lower() and len(t) > 3:
            return t
    if ocr_subject:
        return re.sub(r"\s+", " ", ocr_subject).strip(" .:;-")
    return ""


# ---------------------------------------------------------------------------
# PDF text-layer extraction (+ OCR fallback for empty pages)
# ---------------------------------------------------------------------------

def ocr_pdf_page(pdf_path: Path, page_no: int) -> str:
    tesseract = TESSERACT_CMD if Path(TESSERACT_CMD).exists() else shutil.which("tesseract")
    if not tesseract:
        return ""
    try:
        st = pdf_path.stat()
        key = hashlib.sha1(
            f"{pdf_path.resolve()}:{st.st_size}:{int(st.st_mtime)}:{page_no}".encode()
        ).hexdigest()
        cache_file = CACHE_DIR / f"{key}.txt"
        if cache_file.exists():
            return cache_file.read_text(encoding="utf-8", errors="replace")
        with tempfile.TemporaryDirectory(prefix="cmo-page-") as td:
            prefix = Path(td) / "page"
            r = subprocess.run(
                [
                    "pdftoppm", "-f", str(page_no), "-l", str(page_no), "-r", "300",
                    "-png", "-singlefile", str(pdf_path), str(prefix),
                ],
                capture_output=True,
                text=True,
            )
            img = prefix.with_suffix(".png")
            if r.returncode != 0 or not img.exists():
                return ""
            out = Path(td) / "out"
            r = subprocess.run([tesseract, str(img), str(out)], capture_output=True, text=True)
            txt_file = out.with_suffix(".txt")
            text = txt_file.read_text(encoding="utf-8", errors="replace") if txt_file.exists() else ""
        if text.strip():
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            cache_file.write_text(text, encoding="utf-8")
        return text
    except Exception:
        return ""


def strip_repeated_page_lines(pages: list[str]) -> list[str]:
    if len(pages) < 3:
        return pages
    counts: Counter[str] = Counter()
    for pg in pages:
        seen = set()
        for raw in pg.splitlines():
            s = clean_line(raw)
            if not s or len(s) > 100:
                continue
            key = re.sub(r"\d+", "#", s.lower())
            if key in seen:
                continue
            seen.add(key)
            counts[key] += 1
    threshold = max(3, int(len(pages) * 0.3))
    repeated = {
        k for k, c in counts.items()
        if c >= threshold
        and not SECTION_RE.match(k)
        and not ARTICLE_RE.match(k)
        and not re.match(r"^(?:\d+[.)]|[a-z][.)])\s", k)
    }
    if not repeated:
        return pages
    cleaned = []
    for pg in pages:
        kept = []
        for raw in pg.splitlines():
            s = clean_line(raw)
            key = re.sub(r"\d+", "#", s.lower()) if s else ""
            if key in repeated:
                continue
            kept.append(raw)
        cleaned.append("\n".join(kept))
    return cleaned


def extract_pdf_pages(pdf_path: Path) -> tuple[list[str], int, int] | None:
    try:
        r = subprocess.run(
            ["pdftotext", "-layout", str(pdf_path), "-"],
            capture_output=True,
            text=True,
        )
    except Exception:
        return None
    if r.returncode != 0:
        return None
    pages = r.stdout.split("\f")
    if pages and not pages[-1].strip():
        pages.pop()
    out: list[str] = []
    pages_text = 0
    pages_ocr = 0
    for idx, pg in enumerate(pages, 1):
        txt = pg.strip("\n")
        if len("".join(txt.split())) >= MIN_PAGE_CHARS and not is_garbled_text(txt):
            out.append(txt)
            pages_text += 1
        else:
            fallback = ocr_pdf_page(pdf_path, idx)
            if fallback.strip():
                out.append(fallback.strip("\n"))
                pages_ocr += 1
            else:
                out.append(txt if len("".join(txt.split())) >= MIN_PAGE_CHARS else "")
    return out, pages_text, pages_ocr


# ---------------------------------------------------------------------------
# Header parsing
# ---------------------------------------------------------------------------

PROSE_BODY_START_RE = re.compile(
    r"^(?:In\s+accordance|Pursuant|By\s+virtue|WHEREAS|Now,?\s+therefore|"
    r"The\s+Commission|Republic\s+Act)",
)


def find_body_start(lines: list[str]) -> int | None:
    limit = min(len(lines), 90)
    in_subject = False
    for i in range(limit):
        s = lines[i]
        if not s:
            if in_subject:
                k = i + 1
                while k < limit and not lines[k]:
                    k += 1
                if k < limit and not PROSE_BODY_START_RE.match(lines[k]):
                    letters_k = [c for c in lines[k] if c.isalpha()]
                    if letters_k and sum(c.isupper() for c in letters_k) / len(letters_k) >= 0.75:
                        continue
                in_subject = False
            continue
        if is_noise_line(s):
            continue
        if SUBJECT_RE.match(s):
            in_subject = True
            continue
        if in_subject:
            if PROSE_BODY_START_RE.match(s):
                return i
            continue
        if BODY_START_RE.match(s):
            # If matched line is lowercase continuation (e.g. "in accordance"),
            # step back to the preceding non-noise paragraph start instead of
            # cutting the opening words off.
            if s[0].islower():
                j = i - 1
                while j >= 0 and lines[j] and not is_noise_line(lines[j]):
                    if SUBJECT_RE.match(lines[j]) or LETTERHEAD_RE.match(lines[j]) or HEADER_FRAGMENT_RE.match(lines[j]):
                        break
                    j -= 1
                return j + 1
            return i
    return None


def extract_subject(lines: list[str]) -> str:
    for i, s in enumerate(lines[:60]):
        m = SUBJECT_RE.match(s)
        if not m:
            continue
        parts = []
        if m.group(1).strip():
            parts.append(m.group(1).strip())
        j = i + 1
        while j < len(lines) and j < i + 25:
            nxt = lines[j]
            if not nxt:
                k = j + 1
                while k < len(lines) and not lines[k]:
                    k += 1
                if k >= len(lines):
                    break
                if not is_all_caps_heading(lines[k]) and not looks_like_header_fragment(lines[k]):
                    break
                j += 1
                continue
            if PROSE_BODY_START_RE.match(nxt) or SECTION_RE.match(nxt):
                break
            if is_noise_line(nxt):
                j += 1
                continue
            if is_all_caps_heading(nxt) or (
                parts and len(nxt.split()) <= 14 and nxt[0].isupper() and not re.search(r"[.!?]$", nxt)
            ):
                parts.append(nxt.rstrip(" ."))
                j += 1
                if re.search(r"[.!?]$", nxt) and len(nxt) > 40:
                    break
            else:
                break
        return " ".join(parts).strip(" .:;-")
    return ""


# ---------------------------------------------------------------------------
# Structure detection helpers
# ---------------------------------------------------------------------------

def looks_like_short_title(s: str) -> bool:
    if not s or len(s) > 80:
        return False
    if re.search(r"[.!?;]$", s) and not is_all_caps_heading(s):
        return False
    if SECTION_RE.match(s) or ARTICLE_RE.match(fix_article_line(s)) or SUBJECT_RE.match(s):
        return False
    if re.match(r"^(?:\(?[a-zA-Z0-9]+[.)]|[-•·▪◦*]|e¢|e|¢)\s+", s):
        return False
    words = s.split()
    if len(words) > 10 or not words:
        return False
    if not s[0].isupper():
        return False
    if words[0].lower().strip(".,:;") in SHORT_TITLE_STOPWORDS:
        return False
    if SENTENCE_VERB_RE.search(s):
        return False
    return True


def is_article_heading(line: str, m: re.Match) -> bool:
    if len(line) > 130:
        return False
    if re.search(r"\b(?:under|pursuant|according|hereby|provided|shall|which|that)\b", line, re.I):
        return False
    num = (m.group(2) or "").strip()
    rest = (m.group(3) or "").strip()
    if not num and not rest:
        return False
    if num and len(num) > 6:
        return False
    if rest:
        if re.search(r"\bSection\b", rest):
            return False
        if rest[0].islower():
            return False
        if rest.split()[0].lower().strip(",.;:") in SHORT_TITLE_STOPWORDS:
            return False
        if not is_all_caps_heading(rest):
            if len(rest) > 60 or len(rest.split()) > 8:
                return False
            if SENTENCE_VERB_RE.search(rest):
                return False
    return True


def is_short_subtitle(s: str) -> bool:
    if not s or len(s) > 95 or re.search(r"[.!?;]$", s):
        return False
    words = s.split()
    if is_all_caps_heading(s):
        return len(words) <= 12
    if len(words) <= 6 and s[0].isupper():
        if not any(w.lower().strip(",;:") in {"the", "of", "in", "to", "for", "and", "or", "with"} for w in words):
            return True
    return False


def split_section(rest: str) -> tuple[str, str]:
    rest = rest.strip()
    if not rest:
        return "", ""
    m = re.match(r"^(.{1,78}?)(?:\s+[-–—]\s+|\.\s+)(.+)$", rest)
    if m:
        title = m.group(1).strip(" .:;-–—")
        body = m.group(2).strip()
        if (
            title
            and title[0].isupper()
            and title.split()[0].lower().strip(",.;:") not in SHORT_TITLE_STOPWORDS
            and not SENTENCE_VERB_RE.search(title)
        ):
            return title, body
        return "", rest
    if looks_like_short_title(rest):
        return rest.strip(" .:;-–—"), ""
    return "", rest


def split_letter_head(content: str) -> tuple[str, str]:
    if not content or not content[0].isupper():
        return "", ""
    m = re.match(r"^(.{2,70}?):\s*(.*)$", content)
    if m and len(m.group(1).split()) <= 10:
        return m.group(1).strip(), m.group(2).strip()
    m = re.match(r"^(.{2,60}?)\.\s+(.+)$", content)
    if m and len(m.group(1).split()) <= 8:
        cand = m.group(1).strip()
        if cand.count("(") != cand.count(")"):
            return "", ""
        return cand, m.group(2).strip()
    return "", ""


def join_wrapped(parts: list[str]) -> str:
    text = " ".join(p.strip() for p in parts if p.strip())
    text = re.sub(r"\s+", " ", text).strip()
    # Join hyphenated line breaks ("institu-\ntions") only when the hyphen
    # directly follows a word character and the next part starts lowercase.
    text = re.sub(r"(?<=[A-Za-z])- (?=[a-z])", "", text)
    return text


# ---------------------------------------------------------------------------
# Main conversion
# ---------------------------------------------------------------------------

def convert_document(
    raw: str,
    txt_path: Path,
    meta: dict,
    source_info: dict,
) -> tuple[str, dict]:
    stem = txt_path.stem
    year = txt_path.parent.name
    ocr_subject = extract_subject([clean_line(x) for x in raw.splitlines()[:80]])

    display_ref = clean_ref(meta, stem, year)
    subject = derive_subject(meta, ocr_subject)

    lines = [clean_line(x) for x in raw.replace("\r\n", "\n").replace("\r", "\n").split("\n")]

    body_start = find_body_start(lines)
    if body_start is None:
        body_start = 0
    lines = lines[body_start:]

    # Drop noise lines; in the first lines after the header cut also drop
    # leftover letterhead fragments.
    cleaned: list[str] = []
    for idx, s in enumerate(lines):
        if not s:
            cleaned.append("")
            continue
        if is_noise_line(s):
            continue
        if idx < 20 and looks_like_header_fragment(s):
            continue
        s = PAGE_OF_STRIP_RE.sub(" ", s).strip()
        s = INLINE_FURNITURE_RE.sub("", s).strip()
        s = re.sub(r"\b(?:OFFICIAL\s*RELEASE|RECORDS\s+SEC(?:TION|ON)|BAGONG\s+PILIPINAS|CHED\s+Central\s+O(?:ff|f)ice)\b", "", s, flags=re.I).strip()
        # Strip inline CHED running footers glued into body/table lines.
        s = re.sub(r"\s*\bPSG\s+for\s+BS\s*[A-Za-z]{2,10}(?:\s*(?:\(?Annex\s+[IVXLC0-9il|]+\)?|[Pp]age\s+\d+(?:\s+(?:of|oF|af|/)\s+\d+)?|aBiOny,?))?\s*", " ", s, flags=re.I)
        s = re.sub(r"(?:Higher\s+Education\s+Deve\w*ment\s+Center|HEDC\s+B(?:ldg|uilding)|C\.?\s*P\.?\s*Garcia\s+Ave|DAP\s+(?:Bldg|Building|Alin)|San\s+Miguel\s+Ave\w*|Ortigas\s+Cent\w*).*$", "", s, flags=re.I)
        s = re.sub(r"\b(?:441|988|352|411)-\d{4}\b[,;\s]*", "", s)
        # Strip bare inline page-number + corner stamp noise (e.g. "2 of 13 Ee", "10f3", "2o0f 3", "Page 4 oF 11g.").
        s = re.sub(r"\s*\bPage\s+\d+\s+(?:of|oF|af|/)\s+\d+[A-Za-z.]*\b\s*", " ", s, flags=re.I)
        s = re.sub(r"\s*\b\d{1,3}\s*o0?f\s*\d{1,3}(?:\s+(?:[A-Za-z]{1,2}\.?|es|Pu|Fy\.?)){0,2}\b\s*", " ", s, flags=re.I)
        # Safe corpus-wide OCR glyph fixes (CHED-specific + list markers + Roman numerals).
        s = re.sub(r"\bHE[l!1](s?)\b", r"HEI\1", s)
        s = re.sub(r"([A-Za-z0-9])®", r"\1", s)
        s = re.sub(r"\s*®\s*", " ", s)
        s = re.sub(r"\b(DE\s+VERA|JR\.?|SR\.?)\s+I[l1]{2}\b", r"\1 III", s, flags=re.I)
        s = re.sub(r"^\|+\s+(?=(?:ARTICLE|Article|SECTION|Section|ANNEX|Annex|APPENDIX|Appendix|[IVXLC]+\.))", "", s)
        s = re.sub(r"^\\\s+(?=[A-Z])", "", s)
        s = fix_roman_in_context(s)
        if re.match(r"^(?:[A-Za-z0-9]{1,3}\s+)?\(?SGD\.?\)?$", s, re.I):
            s = "(SGD.)"
        s = re.sub(r"^([A-Za-z0-9]+[.)])\s*\|\s*", r"\1 ", s)
        if re.match(r"^\|\.\s+", s):
            recent = [x for x in reversed(cleaned) if x][:4]
            if any(re.match(r"^\(?k[.)]\s", x) for x in recent):
                s = re.sub(r"^\|\.\s+", "l) ", s)
            else:
                s = re.sub(r"^\|\.\s+", "I. ", s)
        s = re.sub(r"\s*\|\s*$", "", s)
        # Fix common OCR-corrupted inline list markers ("}} ", "l} ", "and \) ").
        s = re.sub(r"\b\}\}\s+(?=[A-Z])", "j) ", s)
        s = re.sub(r"\bl\}\s+(?=[A-Z])", "l) ", s)
        s = re.sub(r"\b(and|or)\s+\\?\)\s+(?=[A-Z])", r"\1 l) ", s)
        s = re.sub(r"\s{2,}", " ", s).strip()
        if not s:
            continue
        # Split glued OCR list items like "and |. Approved" or "rites b.1 All..."
        s = re.sub(r"\s+([a-z]\.1)\s+(?=[A-Z])", r"\n\1 ", s)
        s = re.sub(r";\s*(and|or)\s+\|\.\s+(?=[A-Z])", r"; \1\nl) ", s)
        s = re.sub(r"\b(and|or)\s+\|\.\s+(?=[A-Z])", r"\1\nl) ", s)
        for part in s.split("\n"):
            part = part.strip()
            if part:
                cleaned.append(part)
    lines = cleaned
    while lines and not lines[0]:
        lines.pop(0)

    # Collapse runs of blank lines.
    compact: list[str] = []
    for s in lines:
        if not s and compact and not compact[-1]:
            continue
        compact.append(s)
    lines = compact

    has_articles = any(
        ARTICLE_RE.match(fix_article_line(s)) for s in lines if s
    )
    has_sections = any(SECTION_RE.match(s) for s in lines if s)

    blocks: list[str] = []
    heading_counts: Counter[int] = Counter()
    list_count = 0
    para: list[str] = []
    current_article = False
    current_section = False
    last_article_num = ""
    roman_next = {
        "I": "II", "II": "III", "III": "IV", "IV": "V", "V": "VI",
        "VI": "VII", "VII": "VIII", "VIII": "IX", "IX": "X", "X": "XI",
        "XI": "XII", "XII": "XIII", "XIII": "XIV", "XIV": "XV", "XV": "XVI",
        "XVI": "XVII", "XVII": "XVIII", "XVIII": "XIX", "XIX": "XX",
        "XX": "XXI",
    }

    def flush_para() -> None:
        nonlocal para
        if not para:
            return
        raw_lines = [p.strip() for p in para if p.strip()]
        para = []
        if not raw_lines:
            return
        pipe_lines = sum(1 for p in raw_lines if "|" in p)
        if pipe_lines >= 2 and len(raw_lines) >= 2:
            for p in raw_lines:
                p = re.sub(r"\s*\bPage\s+\d+\s+(?:of|oF|af|/)\s+\d+[A-Za-z.]*\b\s*", " ", p, flags=re.I).strip()
                if p:
                    blocks.append(p)
            return
        text = join_wrapped(raw_lines)
        if not text:
            return
        # Preserve line breaks on dense tabular/OCR blocks instead of smashing into huge walls.
        digits = sum(ch.isdigit() for ch in text)
        if len(raw_lines) >= 6 and (
            (len(text) >= 600 and digits >= 45)
            or (len(text) >= 1200 and text.count(".") <= max(2, len(raw_lines) // 6))
        ):
            for p in raw_lines:
                p = re.sub(r"\s*\bPage\s+\d+\s+(?:of|oF|af|/)\s+\d+[A-Za-z.]*\b\s*", " ", p, flags=re.I).strip()
                if p:
                    blocks.append(p)
            return
        # Clean page stamps, escaped list markers, and wrapped Roman OCR hits after line-joining.
        text = re.sub(r"\s*\bPage\s+\d+\s+(?:of|oF|af|/)\s+\d+[A-Za-z.]*\b\s*", " ", text, flags=re.I).strip()
        text = re.sub(r"\b(and|or)\s+\\\)\s+(?=[A-Z])", r"\1 l) ", text)
        text = fix_roman_in_context(text)
        if not text:
            return
        if text.startswith("#"):
            text = "\\" + text
        if blocks and not blocks[-1].startswith(("#", ">")):
            prev = blocks[-1]
            if (
                not re.search(r'(?<!\b[ap]\.m)(?<!\be\.g)(?<!\bi\.e)[.!?:;]["”’)]?$', prev, re.I)
                and not re.match(r"^(?:[-*]|\d+\.|[A-Za-z0-9]+\))\s", text)
                and not is_table_like_line(prev)
                and not is_table_like_line(text)
                and "|" not in prev
                and "|" not in text
                and not (prev.startswith("**") and prev.endswith("**"))
                and not SIGNATORY_ROLE_RE.match(prev)
                and not SIGNATORY_ROLE_RE.match(text)
                and prev != "(SGD.)"
                and text != "(SGD.)"
                and len(prev) < 500
                and len(prev) + len(text) < 600
            ):
                blocks[-1] = prev + " " + text
                return
        blocks.append(text)

    def add_heading(level: int, text: str) -> None:
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            return
        level = max(1, min(4, level))
        if blocks and blocks[-1].startswith("#") and blocks[-1].split(" ", 1)[1].strip().lower() == text.lower():
            return
        blocks.append("#" * level + " " + text)
        heading_counts[level] += 1

    def section_level() -> int:
        return 3 if (has_articles or current_article) else 2

    def subhead_level() -> int:
        if current_section:
            return 4
        if current_article:
            return 3
        if not heading_counts.get(2):
            return 2
        if has_sections:
            return 3
        return 2

    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        if not line:
            flush_para()
            i += 1
            continue

        if SUBJECT_RE.match(line):
            # Subject is emitted in the canonical header; drop stray copies.
            i += 1
            continue

        # --- ARTICLE / major division -------------------------------------
        fixed = fix_article_line(line)
        m = ARTICLE_RE.match(fixed)
        if m and is_article_heading(fixed, m):
            flush_para()
            kind = m.group(1).upper()
            num = norm_roman(m.group(2)) if m.group(2) else ""
            rest = (m.group(3) or "").strip().rstrip(" .:;-–—")
            if kind == "ARTICLE" and num and num == last_article_num:
                # OCR often turns "III" into "II"; recover the sequence.
                num = roman_next.get(num, num)
            if kind == "ARTICLE" and num:
                last_article_num = num
            heading = " ".join(x for x in (kind, num, rest) if x)
            i += 1
            j = i
            while j < n and not lines[j]:
                j += 1
            if j < n and is_short_subtitle(lines[j]) and not SECTION_RE.match(lines[j]):
                heading = heading + " — " + lines[j].strip(" .:;")
                i = j + 1
            current_article = True
            current_section = False
            add_heading(2, heading)
            continue

        # --- Section ------------------------------------------------------
        m = SECTION_RE.match(line)
        if m:
            secnum = norm_section_num(m.group(1))
            rest = (m.group(2) or "").strip()
            words = rest.split()
            first_word = words[0].lower().strip(",.;:") if words else ""
            j_peek = i + 1
            while j_peek < n and not lines[j_peek]:
                j_peek += 1
            next_line = lines[j_peek] if j_peek < n else ""
            next_lower = bool(next_line and next_line[0].islower())
            prev_text = para[-1] if para else (blocks[-1] if blocks and not blocks[-1].startswith(("#", ">")) else "")
            prev_continues = bool(
                prev_text
                and re.search(
                    r"\b(?:in\s+relation\s+to|pursuant\s+to|as\s+provided\s+in|"
                    r"in\s+accordance\s+with|as\s+amended\s+by|under|to|of|in|"
                    r"by|for|with|and|or|from|see|per|citing)\s*[,;:]?\s*$",
                    prev_text,
                    re.I,
                )
            )
            next_is_cite = bool(
                not rest
                and next_line
                and re.match(
                    r"^(?:\([a-z0-9]+\)\s*,?\s*(?:Article|Art\.|Section|Sec\.|Rule|of\b)|"
                    r"(?:of|under)\s+(?:R\.?\s*A\.?|Republic\s+Act|B\.?\s*P\.?|Batas\s+Pambansa|"
                    r"E\.?\s*O\.?|Executive\s+Order|P\.?\s*D\.?|CMO|the\s+\d{4}\s+Constitution))",
                    next_line,
                    re.I,
                )
            )
            rest_is_cite = bool(
                rest
                and re.match(
                    r"^(?:\([a-z0-9]+\)|of\b|under\b|in\b)",
                    rest,
                )
            )
            prev_ends_sentence = not prev_text or bool(re.search(r'[.!?;]["”’)]?$', prev_text))
            if prev_continues or next_is_cite or rest_is_cite or (
                rest
                and (
                    rest[0].islower()
                    or (
                        not prev_ends_sentence
                        and first_word in SHORT_TITLE_STOPWORDS
                        and next_lower
                        and SENTENCE_VERB_RE.search(rest)
                    )
                )
            ):
                # Likely a wrapped cross-reference ("in relation to Section 4(1),
                # Article XIV..."), not a heading.
                para.append(line)
                i += 1
                continue
            flush_para()
            sec_title, body = split_section(rest)
            i += 1
            if not rest:
                j = i
                while j < n and not lines[j]:
                    j += 1
                if j < n and looks_like_short_title(lines[j]):
                    sec_title = lines[j].strip(" .:;-–—")
                    i = j + 1
            elif sec_title and not body:
                j = i
                while j < n and not lines[j]:
                    j += 1
                if j < n and lines[j] and lines[j][0].islower():
                    body = rest
                    sec_title = ""
            head = f"Section {secnum}" + (f". {sec_title}" if sec_title else ".")
            current_section = True
            add_heading(section_level(), head)
            if body:
                body = re.sub(r"^[-–—]\s*", "", body).strip()
                if body:
                    para.append(body)
            continue

        # --- Numbered all-caps subhead ------------------------------------
        m = NUM_HEAD_RE.match(line)
        if m:
            flush_para()
            title_part = m.group(2).strip().rstrip(".:")
            rest = (m.group(3) or "").strip()
            add_heading(subhead_level(), f"{m.group(1)}. {title_part}")
            if rest:
                para.append(rest)
            i += 1
            continue

        # --- Lettered subhead (a. Objectives: ...) ------------------------
        m = LETTER_HEAD_RE.match(line)
        if m:
            title, body = split_letter_head(m.group(2).strip())
            if title:
                flush_para()
                add_heading(subhead_level(), f"{m.group(1)}. {title}")
                if body:
                    para.append(body)
                i += 1
                continue

        # --- Roman numeral heading ----------------------------------------
        m = ROMAN_HEAD_RE.match(line)
        if (
            m
            and m.group(1) in ROMAN_NUMERALS
            and len(line) <= 100
            and not re.search(r"[.!?]$", line)
        ):
            rest = m.group(2).strip()
            words = rest.split()
            if len(words) <= 10 and rest and rest[0].isupper() and (
                is_all_caps_heading(rest) or len(words) <= 5
            ):
                flush_para()
                add_heading(subhead_level() if current_section else (3 if current_article or has_sections else 2), line)
                i += 1
                continue

        # --- Table-like rows (preserve line breaks, do not smash together) -
        if is_table_like_line(line):
            flush_para()
            blocks.append(line)
            i += 1
            continue

        # --- Signatory lines (bold, never promoted to heading) ------------
        nxt_nonblank = ""
        j_sig = i + 1
        while j_sig < n and not lines[j_sig]:
            j_sig += 1
        if j_sig < n:
            nxt_nonblank = lines[j_sig]
        if is_signatory_heading(line, nxt_nonblank) and not SECTION_RE.match(line) and not ARTICLE_RE.match(line):
            flush_para()
            blocks.append(f"**{line}**")
            i += 1
            continue

        # --- All-caps heading ---------------------------------------------
        if is_all_caps_heading(line):
            flush_para()
            add_heading(subhead_level(), line)
            i += 1
            continue

        # --- Dotted sub-item labels (b.1 ..., b.2 ...) --------------------
        if re.match(r"^[A-Za-z]\.\d+\s+\S", line):
            flush_para()
            blocks.append(line)
            i += 1
            continue

        # --- Lists ---------------------------------------------------------
        matched = None
        for kind, level, pattern in LIST_PATTERNS:
            lm = pattern.match(line)
            if lm:
                matched = (kind, level, lm)
                break
        if matched:
            kind, level, lm = matched
            flush_para()
            if kind == "bullet":
                marker = lm.group(1)
                content = lm.group(2).strip()
                blocks.append("- " + content)
            else:
                marker = lm.group(1)
                content = lm.group(2).strip()
                if kind == "num":
                    blocks.append(f"{marker}. {content}")
                elif kind in ("alpha", "alpha_upper"):
                    blocks.append(f"{marker}) {content}")
                else:
                    blocks.append(f"{marker}. {content}")
            list_count += 1
            i += 1
            continue

        para.append(line)
        i += 1

    flush_para()

    # --- Assemble Markdown -------------------------------------------------
    fm = {
        "cmo_reference": meta.get("cmo_reference") or "",
        "year": str(meta.get("year") or year),
        "title": meta.get("title") or "",
        "category": meta.get("category") or "",
        "subject": subject,
        "source_url": meta.get("url") or "",
        "source_txt": str(txt_path.resolve().relative_to(REPO_ROOT)),
        "source_pdf": source_info.get("pdf_path", ""),
        "text_source": source_info.get("text_source", "ocr"),
        "pages_text": source_info.get("pages_text", 0),
        "pages_ocr": source_info.get("pages_ocr", 0),
        "pages_total": source_info.get("pages_total", 0),
    }
    fm_lines = ["---"]
    for key, value in fm.items():
        fm_lines.append(f"{key}: {json.dumps(value, ensure_ascii=False)}")
    fm_lines.append("---")

    h1 = display_ref + (f" — {subject}" if subject else "")
    header_lines = [
        "> **Republic of the Philippines**",
        "> **OFFICE OF THE PRESIDENT**",
        "> **COMMISSION ON HIGHER EDUCATION**",
        ">",
        f"> **{display_ref}**",
    ]
    if subject:
        header_lines += [">", f"> **SUBJECT:** {subject}"]

    parts = ["\n".join(fm_lines), f"# {h1}", "\n".join(header_lines)]
    parts.extend(blocks)
    md = "\n\n".join(parts).rstrip() + "\n"

    stats = {
        "headings": {"h1": 1, **{f"h{k}": v for k, v in sorted(heading_counts.items())}},
        "list_items": list_count,
        "blocks": len(blocks),
        "chars_txt": len(raw),
        "chars_md": len(md),
        "text_source": fm["text_source"],
        "pages_text": fm["pages_text"],
        "pages_ocr": fm["pages_ocr"],
        "pages_total": fm["pages_total"],
        "source_pdf": fm["source_pdf"],
        "subject": subject,
    }
    return md, stats


# ---------------------------------------------------------------------------
# Driver
# ---------------------------------------------------------------------------

def find_txt_files(
    limit: int | None = None,
    years: list[int] | None = None,
    files_from: Path | None = None,
) -> list[Path]:
    files = sorted(DOWNLOADS_DIR.glob("*/*.txt"))
    if years:
        wanted_years = {str(y) for y in years}
        files = [p for p in files if p.parent.name in wanted_years]
    if files_from:
        wanted = {
            line.strip() for line in files_from.read_text(encoding="utf-8").splitlines()
            if line.strip()
        }
        wanted_stems = {Path(w).stem for w in wanted}
        wanted_names = {Path(w).name for w in wanted}
        files = [
            p for p in files
            if p.name in wanted_names
            or p.stem in wanted
            or p.stem in wanted_stems
            or str(p.relative_to(REPO_ROOT)) in wanted
        ]
    if limit is not None:
        files = files[:limit]
    return files


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=None, help="Process only the first N files.")
    parser.add_argument("--overwrite", action="store_true", help="Overwrite existing .md files.")
    parser.add_argument(
        "--year", type=int, action="append", default=None,
        help="Only process this year (repeatable); default: every year under downloads/",
    )
    parser.add_argument(
        "--files-from", type=Path, default=None,
        help="Only process the documents listed in this file (one basename per line)",
    )
    parser.add_argument("--report", type=Path, default=DEFAULT_REPORT, help="Report JSONL path.")
    args = parser.parse_args()

    index = load_index()
    scan_map = load_text_layer_map()
    txt_files = find_txt_files(args.limit, args.year, args.files_from)

    existing: dict[str, dict] = {}
    if args.report.exists():
        with args.report.open(encoding="utf-8") as fh:
            for line in fh:
                if not line.strip():
                    continue
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if row.get("md_path"):
                    existing[row["md_path"]] = row

    results: list[dict] = []
    started = time.time()
    for txt_path in txt_files:
        md_path = txt_path.with_suffix(".md")
        rel_md = str(md_path.relative_to(REPO_ROOT))
        rel_txt = str(txt_path.relative_to(REPO_ROOT))
        pdf_path = txt_path.with_suffix(".pdf")
        rel_pdf = str(pdf_path.relative_to(REPO_ROOT))

        if md_path.exists() and md_path.stat().st_size > 0 and not args.overwrite:
            if rel_md in existing:
                results.append(existing[rel_md])
            continue

        meta = index.get((txt_path.parent.name, txt_path.stem), {})

        verdict = scan_map.get(rel_pdf, "")
        txt_raw = txt_path.read_text(encoding="utf-8", errors="replace")
        source_info: dict
        if pdf_path.exists() and verdict == "text-layer":
            extracted = extract_pdf_pages(pdf_path)
            if extracted is not None:
                pages, pages_text, pages_ocr = extracted
                dropped_pages = sum(1 for pg in pages if not pg.strip())
                pages_cleaned = strip_repeated_page_lines(pages)
                pdf_raw = "\n\n".join(pages_cleaned)
                # Never silently drop pages or lose substantial content when
                # Tesseract is unavailable locally — fall back to the full .txt OCR.
                if dropped_pages > 0 or (len(txt_raw.strip()) > 1000 and len(pdf_raw.strip()) < len(txt_raw.strip()) * 0.85):
                    raw = txt_raw
                    source_info = {
                        "text_source": "ocr",
                        "pages_text": 0,
                        "pages_ocr": 0,
                        "pages_total": len(pages),
                        "pdf_path": rel_pdf,
                    }
                else:
                    raw = pdf_raw
                    source_info = {
                        "text_source": "pdftotext-layout" + ("+ocr-fallback" if pages_ocr else ""),
                        "pages_text": pages_text,
                        "pages_ocr": pages_ocr,
                        "pages_total": len(pages),
                        "pdf_path": rel_pdf,
                    }
            else:
                raw = txt_raw
                source_info = {
                    "text_source": "ocr",
                    "pages_text": 0,
                    "pages_ocr": 0,
                    "pages_total": 0,
                    "pdf_path": rel_pdf,
                }
        else:
            raw = txt_raw
            source_info = {
                "text_source": "ocr",
                "pages_text": 0,
                "pages_ocr": 0,
                "pages_total": 0,
                "pdf_path": rel_pdf if pdf_path.exists() else "",
            }

        md, stats = convert_document(raw, txt_path, meta, source_info)
        md_path.write_text(md, encoding="utf-8")

        entry = {
            "md_path": rel_md,
            "txt_path": rel_txt,
            "pdf_path": rel_pdf,
            "cmo_reference": meta.get("cmo_reference") or "",
            "year": meta.get("year") or txt_path.parent.name,
            "title": meta.get("title") or "",
            "status": "ok",
            **stats,
        }
        results.append(entry)

    merged = dict(existing)
    for row in results:
        if row.get("md_path"):
            merged[row["md_path"]] = row
    args.report.write_text(
        "".join(
            json.dumps(merged[key], ensure_ascii=False) + "\n"
            for key in sorted(merged)
        ),
        encoding="utf-8",
    )

    elapsed = time.time() - started
    print(f"Converted {len(txt_files)} documents in {elapsed:.1f}s -> {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
