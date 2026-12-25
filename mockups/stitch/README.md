# Stitch mockups — CHED CMO Search

Exported from Google Stitch project `13867490940966272494` on 2026-12-25 via MCP
`download_file` (one HTML file per screen). Files are verbatim Stitch output.
`design-system.json` is the trimmed `list_design_systems` manifest for the project's
single design system ("Design System", `version: 1`, `components: null`): identity,
tokens (colors, type, spacing, radius, surface), and the 3.5 KB `designMd` spec.

All seven screens are static Tailwind-CDN prototypes that share one shell and one
design system. SQLite/API/MCP access does not exist inside the mockups; every
dynamic behavior is small inline vanilla JS over canned data.

## Screen index

| File | `<title>` | H1 | Nav active | Lines |
| --- | --- | --- | --- | --- |
| `home.html` | CHED — Memorandum Orders, Searchable & Free | CHED memorandum orders, on the open web. | Memorandum Orders | 611 |
| `orders.html` | CHED — Memorandum Orders & Reader | Memorandum Orders & Full-Text Reader | Memorandum Orders | 434 |
| `categories.html` | CHED — Policy Categories | CHED policies, organized by domain. | Categories | 353 |
| `years.html` | CHED — Year Index (2000–2026) | Memorandum Orders by series year. | Year Index | 365 |
| `fulltext.html` | CHED — Full-Text OCR Search | Search inside every CMO page. | Full Text | 323 |
| `api.html` | CHED — Public JSON API | CHED policy data, built to be reused. | API | 446 |
| `mcp.html` | CHED — MCP for AI Clients | CHED policy research, inside your AI. | MCP | 296 |

## Global visual system

Dark mode only. `<html lang="en" class="dark">`; Tailwind config sets
`darkMode: 'class'`. A theme-toggle button exists in the header but has no
handler and no light-theme styles exist.

Design system (authoritative copy in `design-system.json` `designMd`):

- Background `#0f172a` (`bg-surface`), panels `#1e293b` (`bg-surface-container`),
  active/hover panel `#263348` (`bg-surface-container-high`), disclaimer strip and
  footer `#0b1120` (`bg-surface-dim`), borders `#334155` (`border-border`),
  inner divider `#1e293b` (`border-subtle`).
- Text: headings `#ffffff` (`on-surface`), body `#94a3b8` (`on-surface-variant`),
  muted `#64748b` (`text-muted`).
- Accents: blue `#2563eb` (`accent-blue`, on `#ffffff`); amber `#f59e0b` (`accent`,
  used only for the `BETA` pill, on `#0f172a`); primary CTA is white `#ffffff`
  with `#0f172a` text, hover `#e2e8f0`.
- Fonts: `Source Serif 4` (`font-display`, h1 + card titles), `Inter`
  (`font-headline`/`font-title`/`font-body`/`font-label`), `JetBrains Mono`
  (`font-mono`, refs, counts, eyebrows, code). Loaded from Google Fonts:
  Inter 400/500/600/700, JetBrains Mono 400/500, Source Serif 4 400/600/700
  (with italic + optical size).
- Type scale: `display-lg` 52/1.1 700 (`display-lg-mobile` 34/1.15),
  `headline-lg` 30/1.2 700, `headline-md` 22/1.25 600, `headline-sm` 18/1.3 600,
  `title-serif` 17/1.35 600, `title-lg` 16/1.35 600, `body-md` 15/1.6 400,
  `body-sm` 13/1.5 400, `label-sm` 12/1.4 500, `mono-sm` 12/1.4 500.
- Eyebrow labels: `font-mono text-mono-sm uppercase tracking-wider
  text-on-surface-variant` (a few eyebrows omit `tracking-wider`).
- Shape: radius tokens `sm 4px`, `DEFAULT 6px`, `md 8px`, `lg 12px`, `xl 16px`,
  `2xl 20px`, `full 9999px`. Filter chips (`year-chip`) are `rounded-md`; category
  pills, example chips, badges, avatar-like pills are `rounded-full`; cards are
  `rounded-xl` (hero/search panels `rounded-2xl`).
- Spacing: tokens `unit 8 / xs 4 / sm 8 / md 16 / lg 24 / xl 32` px; Tailwind uses
  default numeric gaps too. Content column `max-w-7xl mx-auto px-6`; small copy
  `max-w-prose`; cards `p-4`/`p-5`/`p-6`; sections `py-8`–`py-16`.
- Flat surfaces, 1 px borders, no shadows, no gradients. Hover state on cards and
  links is `hover:border-accent-blue` or text colour change; transitions are
  `transition-colors` (150 ms `ease-out` token).
- Numbers: `tabular-nums`; years and refs always `font-mono`.
- Icons: Material Symbols Outlined ligatures in `<span
  class="material-symbols-outlined">` (Google Fonts CDN), sized with the type
  tokens. Inline `<style>` defines `.material-symbols-outlined { display:
  inline-block; width: 1em; height: 1em; line-height: 1 !important;
  box-sizing: content-box; overflow: hidden; white-space: nowrap; direction:
  ltr; vertical-align: middle; }` and `[hidden] { display: none !important; }`.
  Icons in use: `account_balance`, `north_east`, `dark_mode`, `verified`,
  `manage_search`, `search`, `arrow_forward`, `library_books`, `calendar_today`,
  `calendar_month`, `expand_more`, `content_copy`, `document_scanner`,
  `database`, `category`, `description`, and the text glyphs `>_` and `→`.
- Scripts loaded by every screen: Tailwind CDN
  `https://cdn.tailwindcss.com?plugins=forms,container-queries`, an inline
  `#tailwind-config` script that is byte-identical across all seven files (tokens
  below), and one inline IIFE per screen (see "Client-side behaviour").
- Shared tokens declared in `#tailwind-config`: the colours, fonts, font sizes,
  radii, spacing, `transitionDuration` (`fast 150ms`, `standard 250ms`) and
  `transitionTimingFunction` (`fast ease-out`, `standard ease-in-out`) listed above.

## Shared chrome (identical in all 7 files)

1. **Top disclaimer strip** — `border-b border-border bg-surface-dim`, `h-8`,
   `text-label-sm`. Left: **"Independent project — not official"** (brighter
   `text-on-surface font-medium`) `•` **"CHED by Karlo is an independent higher
   education policy research service, not a government website."** Right
   (`hidden sm:flex`, `gap-4`, links to `#`): "legacy.ched.gov.ph source",
   "Official PDF archive".
2. **Sticky header** — `sticky top-0 z-40 border-b border-border bg-surface`,
   inner `h-16`, `max-w-7xl px-6`, flex between.
   - Brand link to home (`../03356cef3a93415891a3175ac6b60c9c/index.html`):
     `account_balance` icon in a `7x7` `rounded bg-accent-blue` tile, wordmark
     **CHED**, muted "by Karlo", amber `BETA` pill (`font-mono uppercase
     tracking-wider text-mono-sm`).
   - Nav (`hidden lg:flex items-center gap-5 text-body-sm font-label`), 6 links in
     this order: **Memorandum Orders**, **Categories**, **Year Index**,
     **Full Text**, **API**, **MCP**. Active item: `text-on-surface font-medium
     border-b-2 border-accent-blue py-5`; others `text-on-surface-variant
     hover:text-on-surface py-5`.
   - Right cluster: white pill CTA **"Source records"** + `north_east` icon,
     `rounded-full px-4 py-2`, `href="https://legacy.ched.gov.ph" target="_blank"
     rel="noopener noreferrer"`; then a `w-8 h-8 rounded-full border
     border-border bg-surface-container` icon button `aria-label="Toggle theme"`
     with `dark_mode` (no JS).
   - No mobile menu is implemented (nav simply hidden below `lg`).
3. **Footer** — `border-t border-border bg-surface-dim`, `py-10`, flex between.
   Left: bold **CHED** + `by Karlo · 969 Memorandum Orders (2000–2026) · 4.71M OCR
   characters`. Right: `Sourced from legacy.ched.gov.ph · Released to the Public
   Domain`.
4. **Page shell** — `<div class="min-h-screen flex flex-col bg-surface">`,
   `<main class="flex-1">`, sections `max-w-7xl mx-auto px-6`.

## Screens

### 1. `home.html` — "CHED — Memorandum Orders, Searchable & Free"

- **Hero** (`pt-12 pb-10`): pill (`verified` icon, blue) **"Free & open access —
  no account required"**. 12-col grid: left `lg:col-span-7` h1 "CHED memorandum
  orders, on the open web." + body "Search Commission on Higher Education
  Memorandum Orders by number, title, subject, issue, or plain-language
  question."; right `lg:col-span-5` a 3-cell stat card (`divide-x`, `rounded-xl`):
  **MEMORANDUM ORDERS / 969 / 2000–2026**, **CATEGORIES / 6 / policy areas**,
  **OCR TEXT / 4.71M / characters readable**.
- **Search panel** (`rounded-2xl bg-surface-container p-6 lg:p-8`, 12-col): left
  `col-span-4` with 40 px `manage_search` tile, eyebrow **START YOUR RESEARCH**,
  h2 **"What would you like to look into?"**, copy "Use everyday language, a CMO
  number, policy topic, or program name." Right `col-span-8`: search field
  `#home-search-input` (icon `search`; placeholder `Search CMO 46 s.2012, "teacher
  education", or "scholarship"`) + white button `#home-search-btn` "Search
  `arrow_forward`"; below, two fake select rows (divs, not `<select>`):
  `library_books` **BROWSING / Memorandum Orders** and `calendar_today` **YEAR /
  Any year** (`#home-year-label`), both with `expand_more`; helper copy `Try
  "teacher education," "scholarship," "Curriculum program," or "CMO No. 46,
  Series of 2012."`
- **Browse section**: eyebrow **LEGAL LIBRARY**, h2 **Browse memorandum orders**,
  copy "Search source-linked CHED records and open any result for its full OCR
  text, official PDF, citation details, and agent-readable MCP resource."
  Segmented tab control: active button "Memorandum Orders" + link "Categories"
  (`../categories/Categories.html`). Sort chip "Sort: **Newest first**" with
  `expand_more` (static). Filter card (`rounded-xl`) with two rows:
  - **YEAR** `button.year-chip[data-year]` for 2000, 2004, 2007, 2012, 2017, 2025,
    2026 (no counts).
  - **CATEGORY** `button.cat-chip[data-cat]` with counts:
    Administrative governance (363), Curriculum program (292), Curriculum college
    (231), Scholarship and student services (67), Faculty development (14),
    Research journals (2).
  - Results row: `#home-results-count` **"18 results"**, `#home-reset-filters`
    hidden button "Clear filters", right link "Browse all records".
  - Card grid `grid-cols-1 md:grid-cols-2 lg:grid-cols-4`, **8** articles. Card:
    mono ref chip (`CMO No. 02, s. 2000`) + year chip top right; category pill;
    serif h3 title; `line-clamp-3` excerpt; footer `OCR · PDF` + "Open
    `arrow_forward`" (both link to `../memorandum-orders/MemorandumOrders.html`).
    Cards shown (newest-first ordering is claimed but cards are listed 2000 →
    2017): CMO 02 s.2000 (Curriculum program), CMO 10 s.2001 (Scholarship and
    student services), CMO 30 s.2004, CMO 26 s.2007, CMO 52 s.2007, CMO 56 s.2007,
    CMO 74 s.2017, CMO 75 s.2017 (last four Curriculum program).
  - Centered pill button **Load more** (no handler).
- **JS** (`#home-search-btn`, Enter, chips): toggles `data-year`/`data-cat` chips
  (single-select, click again to clear), hides cards that don't match
  year/category/substring, sets count to `"N matching results"` when filtered
  else `"18 results"`, shows/hides "Clear filters", writes `#home-year-label` to
  the active year or "Any year". Card count is read from `main
  section:nth-of-type(3) .grid article`.

### 2. `orders.html` — "CHED — Memorandum Orders & Reader"

- **Page band** (`border-b bg-surface-dim`, `py-6`): eyebrow **LEGAL LIBRARY ·
  969 RECORDS**, h1 **Memorandum Orders & Full-Text Reader**; right-side search
  field `lg:w-[460px]` (placeholder `Filter by CMO number, "teacher education", or
  keyword...`) + white "Search" button (no handler). Filter row: **YEAR**
  (`All` active + 2000, 2004, 2007, 2012, 2017, 2025, 2026, `rounded-md`, mono),
  a `|` divider, **CATEGORY** (`Curriculum program (292)`, `Administrative
  governance (363)`, `Scholarship (67)`, `rounded-full`). All filter buttons are
  static (no JS).
- **Two-pane body** `grid grid-cols-1 lg:grid-cols-12 gap-6 items-start`:
  - Left `lg:col-span-5`: status row **"Showing 6 of 969 memorandum orders"** /
    **"Sort: Newest first"**; 6 list cards (`article`, mono ref, category, serif
    h2 title, footer badge). Active card: `border-2 border-accent-blue
    bg-surface-container-high`, badge `Reading now` (blue, `rounded-sm`); other
    cards `border border-border bg-surface-container`, badge `OCR · PDF`. Order:
    CMO 30 s.2004 (active), CMO 75 s.2017, CMO 74 s.2017, CMO 46 s.2012, CMO 26
    s.2007, CMO 02 s.2000.
  - Right `lg:col-span-7`: reader panel (`rounded-xl overflow-hidden`). Header
    block (`bg-surface-dim`, `p-6`): blue ref chip **CMO No. 30, Series of 2004**
    + category chip; buttons **Cite CMO** (`#cite-cmo-btn`, `content_copy`) and
    white **Official PDF** (`north_east`, links to `https://legacy.ched.gov.ph`);
    serif h2 `#reader-title`; 4-column meta grid: **PROMULGATED**
    (`#reader-date` September 13, 2004), **ISSUING BODY** (CHED En Banc), **OCR
    COVERAGE** (`#reader-chars` 28,410 chars), **SOURCE**
    (`legacy.ched.gov.ph`, underline accent). Body (`p-6 lg:p-8`, serif
    `font-display text-body-md`): OCR notice bar **"Full-text OCR extracted from
    official CHED Memorandum Order PDF. Verified against legacy.ched.gov.ph
    index."** with right-aligned mono **OCR v2.4**; then document text: h3
    `ARTICLE I — STATEMENT OF POLICIES`, `ARTICLE II — AUTHORITY TO OPERATE`,
    `ARTICLE III — PROGRAM SPECIFICATIONS`, paragraphs prefixed by bold `Section
    1.` … `Section 4. Degree Names.` (BEEd/BSEd, 174 units: 63 GE, 51 ProfEd, 60
    specialization).
- **JS**: "Cite CMO" copies `Commission on Higher Education (CHED). <title>.
  <date>.` and swaps label to "Copied" for 1.5 s. Clicking a list card sets the
  active styles/badge and swaps `#reader-title`, `#reader-date`, `#reader-chars`
  from a 6-entry `metaMap`. The article body and `SOURCE` never change.

### 3. `categories.html` — "CHED — Policy Categories"

- **Hero** (`pt-12 pb-10 border-b`): `category` icon eyebrow **"Policy taxonomy —
  6 core areas across 969 CMOs"**; h1 **CHED policies, organized by domain.**;
  copy "Every CHED Memorandum Order from 2000 to 2026 is classified into six policy
  areas. Open any category to filter matching orders, OCR text, and official
  PDFs." Right stat card (2 columns, vertical divider): **CATEGORIES 6** /
  **TOTAL RECORDS 969**.
- **List** `flex flex-col divide-y divide-border`; 6 `article`
  `py-7 grid grid-cols-1 lg:grid-cols-12 gap-6`: `lg:col-span-1` mono index
  `01`–`06`; `lg:col-span-8` serif h2 + blue count pill (e.g. "363 CMOs") +
  description + representative ref chips (`rounded-md`, mono, 2–4 per row);
  `lg:col-span-3` right-aligned ghost button **"Browse N orders
  `arrow_forward`"** linking to `../memorandum-orders/MemorandumOrders.html`.
- Rows:
  1. **Administrative governance** — 363 CMOs — chips: CMO 46 s.2012, CMO 40
     s.2008, CMO 06 s.2023.
  2. **Curriculum program** — 292 — CMO 02 s.2000, CMO 30 s.2004, CMO 74 s.2017,
     CMO 75 s.2017.
  3. **Curriculum college** — 231 — CMO 20 s.2013, CMO 12 s.2025, CMO 04 s.2020.
  4. **Scholarship and student services** — 67 — CMO 10 s.2001, CMO 08 s.2023, CMO
     07 s.2023.
  5. **Faculty development** — 14 — CMO 09 s.2025, CMO 15 s.2019.
  6. **Research journals** — 2 — CMO 50 s.2017, CMO 21 s.2025.
- No screen JS.

### 4. `years.html` — "CHED — Year Index (2000–2026)"

- **Hero**: `calendar_month` eyebrow **"Chronological series index — 2000 through
  2026"**; h1 **Memorandum Orders by series year.**; copy "Browse 27 years of
  Commission on Higher Education issuances in chronological order. Select any
  series year to inspect its full list of CMOs and OCR coverage." 3-cell stat
  card: **SERIES YEARS 27 / 2000–2026**, **TOTAL CMOs 969 / indexed**, **PEAK YEAR
  2017 / 92 CMOs**.
- **Year grid**: header **"All 27 series years"** + mono hint "Click a year to
  inspect". `#year-grid` `grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3`,
  descending 2026 → 2000, each `button.year-card[data-year]`: mono year
  (`headline-sm`) + "N CMOs" (`label-sm`). 2017 is preselected with
  `border-2 border-accent-blue bg-surface-container-high` and a blue `Peak`
  badge. Counts: 2026:9, 2025:24, 2024:18, 2023:16, 2022:19, 2021:27, 2020:22,
  2019:25, 2018:29, 2017:92, 2016:54, 2015:41, 2014:38, 2013:44, 2012:48, 2011:35,
  2010:39, 2009:42, 2008:51, 2007:61, 2006:49, 2005:37, 2004:43, 2003:26, 2002:21,
  2001:31, 2000:28 (sum = 969).
- **Spotlight panel** (`rounded-2xl bg-surface-container p-6`): header row with
  blue `#spotlight-badge` **Series of 2017**, serif `#spotlight-title`
  **Landmark Curriculum Transition Issuances**, right mono `#spotlight-meta` **92
  records · 442,100 OCR chars**; `#spotlight-cards` `grid-cols-1 md:grid-cols-2`
  of inner cards (`bg-surface`): ref + category mono row, serif h4 title,
  footer `OCR · PDF` + link "Open →" (`../memorandum-orders/MemorandumOrders.html`).
  Initial cards: CMO 74 s.2017 (BEEd) and CMO 75 s.2017 (BSEd), both Curriculum
  program.
- **JS**: year-card click swaps active classes and rewrites badge/title/meta/cards
  from `spotlights` data present for 2017, 2012 (Outcomes-Based Quality Assurance
  Reform; CMO 46 s.2012 + CMO 32 s.2012), 2007 (Centers of Excellence &
  Ladderized Programs; CMO 26 s.2007 + CMO 56 s.2007), 2004 (Teacher Education &
  Core Curriculum Standards; CMO 30 s.2004 + CMO 14 s.2004). Any other year
  generates generic placeholders (`Commission on Higher Education Series YYYY`,
  `"N CMOs · OCR verified"`, CMO No. 01 s.YYYY / CMO No. 04 s.YYYY).

### 5. `fulltext.html` — "CHED — Full-Text OCR Search"

- **Hero** (`pt-12 pb-8 border-b`): `document_scanner` eyebrow **"FULL-TEXT OCR
  CONCORDANCE · 4.71M CHARACTERS"**; h1 **Search inside every CMO page.**; copy
  "Query exact phrases, section numbers, and curriculum unit tables across all 969
  OCR-extracted CHED Memorandum Orders." Search card (`rounded-2xl`) with
  `#ocr-search-input` (value `teacher education`, icon `document_scanner`) and
  white button `#ocr-search-btn` "Search OCR `arrow_forward`". Below: **"Showing 4
  of 142 matching passages for** `<strong id="ocr-query-label">"teacher
  education"</strong>`" `·` three `button.ocr-chip[data-q]`: **teacher education**
  (active), **curriculum**, **Centers of Excellence** (label; `data-q="Excellence"`).
  Right mono note **"Index latency: 14ms"**.
- **Results** (`py-8`, stack of 4 `article` cards, `p-6`, `gap-3`): top row blue
  ref chip + location chip (`Page 1 · Article I, Sec. 1`) on the left, **"N
  matches"** on the right; serif h2 title; excerpt paragraph with `<mark
  class="bg-accent-blue text-on-accent-blue px-1 rounded-sm">` around the matched
  term; footer `Category · NN,NNN chars` + "Open in reader →" (`href="#"`).
  Cards:
  1. CMO 30 s.2004 — Page 1 · Article I, Sec. 1 — 3 matches — Curriculum program ·
     28,410 chars.
  2. CMO 26 s.2007 — Page 2 · Section 4 — 5 matches — Curriculum program ·
     19,840 chars.
  3. CMO 74 s.2017 — Page 4 · Section 6 — 4 matches — Curriculum program ·
     41,220 chars.
  4. CMO 52 s.2007 — Page 1 · Addendum — 2 matches — Curriculum program · 8,650
     chars.
- **JS**: `applyQuery(term)` defaults empty input to `teacher education`, sets
  the input and `#ocr-query-label` (quoted), hides cards whose text doesn't
  include the term (case-insensitive), restyles chips. Wired to button click,
  Enter, and chip click. The "Showing 4 of 142" counter is static copy.

### 6. `api.html` — "CHED — Public JSON API"

- **Hero**: `database` eyebrow **PUBLIC JSON API**; h1 **CHED policy data, built
  to be reused.**; copy "Query the same source-linked CHED Memorandum Orders,
  categories, and 4.71M characters of OCR text that power this archive. Read-only
  JSON access — no API key required." 2-cell card: **ACCESS / No API key /
  Public, read-only JSON**; **DATASETS / 3 collections / CMOs, Categories, OCR
  Text**.
- **Interactive explorer** — eyebrow **INTERACTIVE EXPLORER**, h2 **Try a query**,
  note "Requests run against the live public endpoint. Search terms are sent in
  the URL." 12-col grid:
  - Left `lg:col-span-5` form card (`p-5`): label **Dataset** → fake select div
    "CHED Memorandum Orders (969)" + `expand_more`; label **Search query** →
    `#api-query-input` (value `teacher education`, `search` icon); 2-col row:
    **Year (optional)** `#api-year-input` (value `2017`) and **Results** fake
    select "5 results"; full-width white button `#api-send-btn` "`>_` Send API
    request"; **TRY AN EXAMPLE** chips `button.api-example` with
    `data-q`/`data-y`: "teacher education" (2017, active), "CMO 46 s.2012"
    (2012), "scholarship" (year empty).
  - Right `lg:col-span-7`: response card; header bar (`bg-surface-dim`) "**JSON
    RESPONSE**" + `#copy-json-btn` "Copy JSON" (`content_copy`); body `<pre
    id="api-json-output">` with pretty-printed JSON (2-space indent).
- **Quick start** — eyebrow **QUICK START**, h2 **Use it from any HTTP client**;
  two cards side by side: **CURL** and **JAVASCRIPT**, each with a static "Copy"
  chip (span, not wired) and `<pre id="curl-snippet">` / `<pre id="js-snippet">`.
- **Reference** — eyebrow **REFERENCE**, h2 **Endpoints and parameters**; card
  with `divide-y`:
  - `GET /api/v1` — "Returns API discovery metadata, 6 category counts, and
    available series years (2000–2026)."
  - `GET /api/v1/search` — "Full-text and metadata search across 969 CHED
    Memorandum Orders." Parameter grid (`sm:col-span-3` name / `sm:col-span-9`
    description): `q` — Required search query (2–500 chars), e.g. "CMO 46
    s.2012" or "scholarship"; `year` — Optional four-digit series year
    (2000–2026); `category` — Optional policy area slug (e.g. curriculum-program,
    administrative-governance).
- **Data shown in the mockup**:
  - Base URL: `https://ched.karlo.ph`; request URL
    `https://ched.karlo.ph/api/v1/search?q=teacher+education&year=2017`.
  - Canned JSON shape (`api-json-output`):
    ```json
    {
      "total": 18,
      "query": "teacher education",
      "year": 2017,
      "items": [
        {
          "id": "cmo-74-2017",
          "reference": "CMO No. 74, Series of 2017",
          "year": 2017,
          "category": "Curriculum program",
          "title": "Policies, Standards and Guidelines for Bachelor of Elementary Education (BEEd)",
          "ocr_chars": 41220,
          "source_url": "https://legacy.ched.gov.ph/wp-content/uploads/2017/11/CMO-No.-74-s.-2017.pdf"
        }
      ]
    }
    ```
  - Canned payloads per example query: `teacher education` (total 18, year 2017,
    item cmo-74-2017); `CMO 46 s.2012` (total 1, year 2012, item cmo-46-2012,
    Administrative governance, 52,890 chars); `scholarship` (total 67, year null,
    item cmo-10-2001, Scholarship and student services, 14,320 chars). Unknown
    queries fall back to total 4, year from input, item cmo-30-2004 (28,410
    chars).
  - `source_url` pattern: `https://legacy.ched.gov.ph/wp-content/uploads/<year>/<mm>/CMO-No.-<n>-s.-<year>.pdf`.
  - JS snippet: `const res = await fetch("<url>"); const data = await res.json();`
- **JS**: `#api-send-btn` and `.api-example` chips rewrite the curl/JS snippets
  from the inputs (URL-encoded `q`, optional `&year=`), switch chip active classes,
  and write JSON into `#api-json-output` from the canned payloads (no real fetch).
  "Copy JSON" copies the `<pre>` text and shows "Copied" for 1.5 s.

### 7. `mcp.html` — "CHED — MCP for AI Clients"

- **Hero**: pill with `>_` glyph **MODEL CONTEXT PROTOCOL**; `max-w-2xl` column:
  h1 **CHED policy research, inside your AI.**; copy "Connect Claude, Codex,
  Cursor, or any MCP-capable client to CHED by Karlo and search 969 CHED
  Memorandum Orders and 4.71M characters of OCR text from your conversation. Free,
  public, no API key required." Card **SERVER URL** with header row "SERVER URL" +
  `#copy-mcp-url` button "Copy URL" (`content_copy`) and `<code>` containing
  **`https://ched.karlo.ph/mcp`**.
- **Set up in your client** — h2 + "Pick your tool — most take a single command or
  a small config entry." 2×2 grid of cards (`p-5`):
  - **Claude Code** — "One command in your terminal." `claude mcp add --transport
    http ched https://ched.karlo.ph/mcp`
  - **Claude.ai & Claude Desktop** — "Add CHED by Karlo as a custom connector."
    ordered list: **Settings → Connectors**; **Add custom connector**; "Name it
    CHED Archive and paste the server URL above".
  - **OpenAI Codex** — "Add to ~/.codex/config.toml."
    `[mcp_servers.ched]` newline `url = "https://ched.karlo.ph/mcp"`
  - **Cursor** — "Add to .cursor/mcp.json (project) or ~/.cursor/mcp.json
    (global)." `{ "mcpServers": { "ched": { "url": "https://ched.karlo.ph/mcp"
    } } }`
- **What your AI can do with it** — "Five tools powered by the 969-document CHED
  OCR index." Bordered 2-column grid (`md:grid-cols-2`, `overflow-hidden`, border
  dividers; last cell spans 2 columns). Each cell: Material icon, `h3 font-mono
  text-title-lg` tool name, description:
  | Tool | Icon | Description |
  | --- | --- | --- |
  | `search_cmos` | `search` | "Semantic and keyword search over 969 CHED Memorandum Orders. Filter by series year or policy category." |
  | `search_ocr_text` | `document_scanner` | "Search inside 4.71M characters of full-text OCR to locate exact curriculum unit tables and clauses." |
  | `get_cmo` | `description` | "Full record of one Memorandum Order — metadata, full OCR text, category, and legacy.ched.gov.ph PDF link." |
  | `list_categories` | `category` | "Returns all 6 CHED policy areas with exact issuance counts and representative CMOs." |
  | `list_years` | `calendar_month` | "Returns chronological issuance counts and OCR character totals across all 27 series years (2000–2026)." |
- **TRY ASKING** (mono eyebrow, 3 lines, each starting with `→`):
  - Compare undergraduate teacher education unit requirements in CMO No. 30,
    s. 2004 and CMO No. 74, s. 2017
  - List all CHED Memorandum Orders on scholarships and student services from
    2000 to 2026
  - Summarize the COE and COD criteria in CMO No. 26, Series of 2007
- **JS**: "Copy URL" copies `https://ched.karlo.ph/mcp` to the clipboard and
  changes the label to "Copied" for 1.5 s.

## Routes and links implied by the mockups

Nav order and hrefs (relative, Stitch prototype export style; each folder holds a
single screen):

| Route | Mockup file | Nav label |
| --- | --- | --- |
| `/` (or the prototype home folder) | `home.html` | (brand link only; "Memorandum Orders" is marked active on home) |
| `/memorandum-orders/` | `orders.html` | Memorandum Orders |
| `/categories/` | `categories.html` | Categories |
| `/year-index/` | `years.html` | Year Index |
| `/full-text/` | `fulltext.html` | Full Text |
| `/public-api/` | `api.html` | API |
| `/mcp-server/` | `mcp.html` | MCP |

External links: `https://legacy.ched.gov.ph` (target `_blank`, `rel="noopener
noreferrer"`) for the header "Source records" CTA and the reader's "Official PDF"
button; footer source line is plain text. `href="#"` placeholders: the two top-strip
links, and "Open in reader →" in `fulltext.html`. In-page links: home "Browse all
records", card "Open", tabs "Categories", year spotlight "Open →", categories
"Browse N orders" all point at `../memorandum-orders/MemorandumOrders.html`.
No other routes, tabs, or query-string state are implied.

## Global copy, numbers, and disclaimers

- Counts used throughout: **969** Memorandum Orders, **2000–2026** (**27** series
  years), **6** categories, **4.71M** OCR characters, "Five tools" (MCP), "3
  collections" (API: CMOs, Categories, OCR Text).
- Category counts: Administrative governance 363, Curriculum program 292,
  Curriculum college 231, Scholarship and student services 67, Faculty
  development 14, Research journals 2. Sum = 969.
- Result counts in copy: home "18 results"; orders "Showing 6 of 969 memorandum
  orders"; full-text "Showing 4 of 142 matching passages"; API explorer "5
  results"; full-text "Index latency: 14ms"; orders reader "28,410 chars" / "OCR
  v2.4".
- Branding: **CHED** / **by Karlo** / amber **BETA** pill / `account_balance`
  icon. The home hero pill: "Free & open access — no account required".
- Disclaimers: top strip "Independent project — not official" and "CHED by Karlo
  is an independent higher education policy research service, not a government
  website."; footer "Sourced from legacy.ched.gov.ph · Released to the Public
  Domain"; reader OCR note "Full-text OCR extracted from official CHED Memorandum
  Order PDF. Verified against legacy.ched.gov.ph index."; API "Read-only JSON
  access — no API key required."; MCP "Free, public, no API key required."

## Client-side behaviour present in the mockups

| Screen | Behavior | Over what data |
| --- | --- | --- |
| home | Chip toggle for `data-year` and `data-cat`, search click/Enter substring filter, result count, clear-filters, `#home-year-label` sync | 8 hard-coded cards |
| orders | "Cite CMO" clipboard copy with 1.5 s "Copied" label; list-card click sets active card and patches reader title/date/chars | 6 cards + 6-entry `metaMap`; body text static |
| categories | none | — |
| years | Year-card click updates `#spotlight-badge`/`-title`/`-meta` and rebuilds `#spotlight-cards` HTML | 4 spotlight entries (2017/2012/2007/2004) + generic fallback |
| fulltext | Search click/Enter/`ocr-chip` click filters cards by substring, sets `#ocr-query-label`, chip active classes | 4 hard-coded passages; "of 142" counter static |
| api | Send button + example chips build URL into curl/JS snippets and write a canned payload; "Copy JSON" copies the `<pre>` text | 3 canned payloads + generic fallback; no fetch |
| mcp | "Copy URL" clipboard copy with 1.5 s label swap | fixed URL |

No accordions, `<details>`, modals, or `<select>` elements anywhere. The theme
toggle, "Sort", header "Browsing/Year" pseudo-selects, API "Dataset"/"Results"
pseudo-selects, API card "Copy" chips, and home "Load more" are visual only.

## Mockup vs. current repo (read before implementing)

The mockups were generated independently of `src/`, `backend/`, and `index.html`.
Keep the mockup as the visual source of truth; the contract differences below
need an explicit decision by the build agent:

- **Host and base URL.** Mockup copy and snippets use `https://ched.karlo.ph`
  (`/api/v1/search`, `/mcp`). The deployed Worker's custom domain in
  `wrangler.jsonc` is `kurso.kuyacarlo.dev`.
- **API params.** Mockup documents and calls `GET /api/v1/search?q=…&year=…`
  with `q`, `year`, `category` only, and `GET /api/v1` as discovery. Current
  `backend/src/app.mjs` routes are `/api/v1`, `/api/v1/search` (requires
  `dataset=cmo`, supports `q`, `year`, `category`, `limit`, returns 1–10 items),
  `/api/v1/documents`, `/api/v1/documents/{id}`, `/api/v1/fulltext/cmo/{id}`, and
  `/api/v1/odp/…`.
- **API response shape.** Mockup shows `{ total, query, year, items: [{ id,
  reference, year, category, title, ocr_chars, source_url }] }`. Current search
  response is `{ items, meta: { dataset, query, year, category, limit, count,
  matching }, notice }`, with items carrying `source_url` and `url`; discovery
  returns dataset metadata rather than "6 category counts and series years" in
  that shape.
- **MCP server.** Mockup advertises `https://ched.karlo.ph/mcp` with tools
  `search_cmos`, `search_ocr_text`, `get_cmo`, `list_categories`, `list_years`.
  Nothing in the repo currently mounts `/mcp` (`wrangler.jsonc` only routes `/api`
  and `/api/*` to the Worker).
- **Top-strip and reader PDF links.** Mockup links point to `#` or
  `https://legacy.ched.gov.ph`; per-record PDFs would come from the record's
  `source_url`.
- **Assets and build.** Mockups rely on CDN Tailwind (`cdn.tailwindcss.com`),
  Google Fonts, and Material Symbols ligatures, with no build step. The repo
  ships a vanilla Vite app with its own `src/style.css`. Porting means
  re-declaring the tokens from `design-system.json`/`#tailwind-config` in the
  project's actual CSS pipeline.
- **Internal links.** Mockup `../<folder>/<File>.html` links are Stitch export
  paths, not SPA routes; the home brand link literally points at
  `../03356cef3a93415891a3175ac6b60c9c/index.html`.
- **Copy claims.** "969 records", "2000–2026", "4.71M OCR characters", category
  and year counts, "Showing 6 of 969", "of 142 matching passages", "Index latency:
  14ms", "OCR v2.4", "CHED En Banc" and the reader excerpts are static mockup
  data. Verify against `data/`/API before displaying as real numbers.
