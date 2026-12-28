# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary:** Philippine higher-education administrators, registrars, faculty, accreditation reviewers, students, and policy researchers consulting Commission on Higher Education (CHED) Memorandum Orders and PSG program curricula.
- **Secondary:** Civic developers and AI agents consuming the read-only JSON API (`/api/v1/*`, `/api/docs`) and Streamable HTTP MCP server (`/mcp`).

## Product Purpose

Kurso Index is a free, independent, public-domain archive and search interface for Philippine CHED Memorandum Orders and Commission Orders (1994–2026), plus extracted PSG program curricula. Users can locate issuances by order number, title, topic, category, or series year; search inside full OCR-extracted text; read Markdown or mirrored PDF copies side by side; copy citations; inspect course tables by term; and submit password-gated shared corrections against source documents.

## Positioning

A legal-reference-style civic policy archive (inspired by JURIS.ph ergonomics) built specifically for Philippine higher-education issuances: fast metadata and full-text OCR search, structured series-year and policy-category facets, master-detail OCR + PDF reading, linked program curriculum tables, and open read-only JSON/MCP endpoints on the same origin with no account required.

## Operating Context

- Used on laptop/desktop browsers for sustained policy reading, accreditation review, and curriculum audits, and on mobile phones for quick CMO reference lookups.
- Primary surface modes are **Operate** (search, filter, browse, edit corrections) and **Read** (OCR document reader, embedded PDFs, curriculum tables, policy indexes).
- Developer endpoints (`/public-api`, `/api/docs`, `/mcp-server`) remain live and documented, separated from primary researcher navigation into secondary footer and mobile-nav links.

## Capabilities and Constraints

- **Stack:** Vanilla JS + Vite frontend (`src/`), Node.js 22 (`node:http` + `node:sqlite` FTS5) locally, Cloudflare Workers + D1 + R2 + Static Assets in production (`https://kurso.kuyacarlo.dev`).
- **Same-origin API & media:** `/api/v1/*`, `/api/fulltext/cmo/{id}`, `/cmo/<year>/<filename>.pdf` (R2 mirror with official `source_url` fallback), `/mcp`, and `/api/docs` (static Scalar API Reference over `/openapi.json`).
- **Metadata catalog:** 1,247 records spanning series years 1994–2026, including 40 Commission Orders, across 6 policy categories (`administrative_governance`, `curriculum_program`, `curriculum_college`, `scholarship_student_services`, `faculty_development`, `research_journals`). The 278 added records still need OCR Markdown and a rebuilt SQLite/D1 search index before the expanded catalog is live.
- **Unresolved source gap:** CMO No. 25, Series of 2026 has no confirmed source link in checked CHED/CPU indexes; do not fabricate or imply it exists.
- **Program curricula:** 10 extracted Kolehiyo programs, 579 course rows, and one tracked placeholder covering 2015–2026 sources (not a complete historical catalog).
- **Shared corrections:** Password-gated D1 overlays separate from extracted source files and source PDFs; exported as JSON for review.
- **Dynamic data rule:** Totals, counts, year ranges, and query timing come from the API. Do not hardcode corpus counts or pretend unindexed records are searchable.

## Brand Commitments

- **Name:** Kurso Index (`ched-cmo-search`).
- **Disclaimer:** Independent higher-education policy research service, not an official government website. Source attribution to `legacy.ched.gov.ph`. Public Domain release.
- **Voice:** Plain, factual, civic-reference tone. No slogans, marketing exaggeration, or decorative copy.
- **Visual continuity:** Retain the dark-slate Stitch/JURIS.ph-style design system (`mockups/stitch/design-system.json`) with a tuned light theme toggle (`data-theme="light"`).

## Evidence on Hand

- `data/cmo_index.jsonl`, `data/cmo_index.csv`, `data/manifest.json`, `data/corpus-source-manifest.json` — vendored 1,247-record metadata index and missing-source provenance manifest.
- `public/curricula/index.json` and `public/curricula/programs/*.json` — Kolehiyo reviewed curriculum snapshot.
- `public/exports/kolehiyo-all-data.xlsx` and `public/exports/kolehiyo-audit.html` — downloadable editable workbook and standalone audit workbook.
- `mockups/stitch/` — reference HTML mockups and `design-system.json` visual specification.
- `docs/hf-dataset-card.md`, `docs/markdown-conversion-proof.md`, `docs/r2-rollout-log.md`.
- **Absences (do not fabricate):** No user counts, no testimonials, no official CHED endorsement, no complete pre-2000 search index, no complete nationwide curriculum catalog.

## Product Principles

1. **Search-first lookup.** Reach the exact CMO or program within seconds from the home bar, filters, or full-text OCR search.
2. **Source-linked verifiability.** Every order links to its mirrored PDF and official CHED source URL; shared corrections display diffs and draft markers without overwriting source data.
3. **Reading-first density without slop.** Preserve laptop-first information density and readable typography without decorative chrome, eyebrows, slogans, or fake metrics.
4. **Desktop and phone parity.** Core search, filter, read, and curriculum workflows work reliably from `320px` through wide desktop viewports.
5. **Separate developer tools from researcher navigation.** Keep primary top navigation focused on research routes while keeping JSON API, OpenAPI docs, and MCP one click away in the footer.

## Accessibility & Inclusion

- WCAG 2.1 AA contrast (`>= 4.5:1` normal text, `>= 3:1` large text) across both dark and light themes.
- Full keyboard navigation, visible focus rings, proper landmark/heading hierarchy, and `prefers-reduced-motion: reduce` support.
- Relative CSS units (`rem`, `em`, `%`, viewport units) for 200% zoom resilience; phone touch targets at least `2.75rem`.
