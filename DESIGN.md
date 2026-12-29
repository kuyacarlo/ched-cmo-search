---
name: Kurso Index
description: Dark-slate JURIS.ph-style civic policy archive for Philippine CHED Memorandum Orders (2000–2026) and PSG program curricula.
colors:
  primary: "#ffffff"
  on-primary: "#0f172a"
  primary-hover: "#e2e8f0"
  accent-blue: "#2563eb"
  on-accent-blue: "#ffffff"
  accent-amber: "#f59e0b"
  on-accent-amber: "#0f172a"
  surface: "#0f172a"
  surface-dim: "#0b1120"
  surface-container: "#1e293b"
  surface-container-high: "#263348"
  on-surface: "#ffffff"
  on-surface-variant: "#94a3b8"
  border: "#334155"
  border-subtle: "#1e293b"
  error: "#ef4444"
  success: "#10b981"
  light-surface: "#f8fafc"
  light-surface-dim: "#f1f5f9"
  light-surface-container: "#ffffff"
  light-surface-container-high: "#e2e8f0"
  light-on-surface: "#0f172a"
  light-on-surface-variant: "#475569"
  light-border: "#cbd5e1"
  light-warning: "#b45309"
  light-error: "#dc2626"
  light-success: "#059669"
typography:
  display:
    fontFamily: "Source Serif 4, Georgia, Times New Roman, serif"
    fontSize: "clamp(2.125rem, 4.2vw, 3.25rem)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.015em"
  display-sm:
    fontFamily: "Source Serif 4, Georgia, Times New Roman, serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline-lg:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline-md:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.25
  headline-sm:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
  title-card:
    fontFamily: "Source Serif 4, Georgia, Times New Roman, serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  sm: "0.25rem"
  default: "0.375rem"
  md: "0.5rem"
  lg: "0.75rem"
  xl: "1rem"
  2xl: "1.25rem"
  full: "9999rem"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1rem"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1rem"
  chip-active:
    backgroundColor: "{colors.accent-blue}"
    textColor: "{colors.on-accent-blue}"
    rounded: "{rounded.full}"
    padding: "0.35rem 0.75rem"
  card-doc:
    backgroundColor: "{colors.surface-container}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.xl}"
    padding: "1.25rem"
  menu-select:
    backgroundColor: "{colors.surface-container}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.full}"
    padding: "0.375rem 0.875rem"
---

# Design System: Kurso Index

## Overview

**Creative North Star: "The Open Policy Ledger"**

Kurso Index is a flat, dark-slate civic policy archive modeled on legal-reference ergonomics (JURIS.ph) for Philippine CHED Memorandum Orders and PSG program curricula. Its surface modes are **Operate** (search, filter, browse, edit corrections) and **Read** (OCR Markdown documents, embedded PDFs, structured course tables). Decoration gives way to scanning speed, clear active states, legible typography, and verifiable source links.

A tuned light theme (`data-theme="light"`) mirrors the same surface hierarchy, borders, and contrast invariants so daytime readers get crisp paper-slate parity without inverting colors blindly.

**Key Characteristics:**
- Dark slate default (`#0f172a` canvas, `#1e293b` panels, `#263348` active/raised panels) with a persisted light theme toggle (`#f8fafc` / `#ffffff` / `#e2e8f0`).
- Editorial serif document titles (`Source Serif 4`) paired with clean UI sans (`Inter`) and tabular monospace identifiers (`JetBrains Mono`).
- Flat surfaces separated strictly by `0.0625rem` crisp borders and tonal steps — zero gradients, glows, glassmorphism, or decorative shadows.
- Title-first cards and reader headers with zero eyebrows/kickers above `h1`–`h3`.
- Laptop-first readable density (`1rem` body, `0.75rem` strict floor) that transposes cleanly down to `320px` phones with `2.75rem` touch targets.

## Colors

A restrained slate-and-ink palette where crisp neutrals carry structure, blue (`#2563eb`) signals active filter/focus intent, and amber (`#f59e0b` dark / `#b45309` light) marks draft/shared corrections with accompanying text labels.

### Primary
- **Ink White / Slate Ink** (`#ffffff` dark / `#0f172a` light): Primary CTA buttons, main headings, and active links with non-color affordances (underlines or chevrons).
- **Primary Accent Blue** (`#2563eb`): Active segmented toggle, active filter chips, and keyboard focus rings (`:focus-visible`).

### Neutral
- **Deep Slate Dim** (`#0b1120` dark / `#f1f5f9` light): Disclaimer strip, footer, and embedded editor wells.
- **Slate Canvas** (`#0f172a` dark / `#f8fafc` light): Global page background.
- **Slate Panel** (`#1e293b` dark / `#ffffff` light): Document cards, program cards, search panel, filter panel, reader container, and tool panels.
- **Slate High** (`#263348` dark / `#e2e8f0` light): Hover/selected rows, dropdown option focus, highlight marks, and sticky correction surfaces.
- **Muted Slate Ink** (`#94a3b8` dark / `#475569` light): Metadata, descriptions, helper copy, and secondary labels (verified `>= 4.5:1` over their real container backgrounds).
- **Slate Border** (`#334155` dark / `#cbd5e1` light): Structural `0.0625rem` edges and dividers.

### Semantic
- **Draft Amber** (`#f59e0b` dark / `#b45309` light): Shared-correction badges and edited row tints, always paired with words ("Shared correction", "draft").
- **Status Green** (`#10b981` dark / `#059669` light): Live service confirmation states.
- **Error Red** (`#ef4444` dark / `#dc2626` light): Validation errors, API failure notices, and destructive feedback.

### Named Rules
**The One Voice Rule.** Accent blue (`#2563eb`) is reserved for focus rings, active segmented modes, and selected filter chips — never decorative backgrounds or multi-line links.
**The Status-With-Word Rule.** Semantic amber, green, or red never carries meaning by color alone; a concise text label always sits beside it.

## Typography

**Display Font:** `Source Serif 4` (with Georgia, Times New Roman, serif fallback)
**Body Font:** `Inter` (with ui-sans-serif, system-ui, sans-serif fallback)
**Label/Mono Font:** `JetBrains Mono` (with ui-monospace, SFMono-Regular, Menlo, monospace fallback)

**Character:** Serif authority for legal/policy titles gives documents civic weight; Inter handles dense search, filter, and table scanning; JetBrains Mono keeps CMO citations, years, and counts aligned and distinct from prose.

### Hierarchy
- **Display** (700, `clamp(2.125rem, 4.2vw, 3.25rem)`, `1.1`): Page hero titles (`h1.display`).
- **Display SM** (700, `1.875rem`, `1.2`): App-view page titles (`h1.display-sm` on Memorandum Orders).
- **Headline LG** (700, `1.875rem`, `1.2`): Major section headings and Curricula index title.
- **Headline MD** (600, `1.375rem`, `1.25`): Sub-section headings.
- **Headline SM** (600, `1.125rem`, `1.3`): Search panel titles and spotlight headings.
- **Card Title** (`Source Serif 4`, 600, `1.0625rem`, `1.35`): Document and program card titles.
- **Body** (`Inter`, 400, `1rem`, `1.55`): Prose, ledes, reader paragraphs, and table body (`65–75ch` max measure for prose).
- **Label** (`Inter`, 600, `0.75rem`, `1.4`): Filter labels, form field labels, and table headers. Nothing in shipped CSS renders below `0.75rem`.
- **Mono** (`JetBrains Mono`, 500, `0.8125rem`, `1.4`): CMO references, counts, URLs, API JSON, and code snippets.

### Named Rules
**The Tabular Citation Rule.** All counts, years, scores, and CMO reference numbers use `font-variant-numeric: tabular-nums` and stay on JetBrains Mono where they act as identifiers.
**The Floor Rule.** Body copy is at least `1rem`. Supporting labels, badges, captions, and table cells never drop below `0.75rem`.

## Layout

- **Container:** Full-bleed responsive wrapper (`.wrap`) with `padding-inline: clamp(1rem, 2.5vw, 3rem)` so reader PDFs, wide curriculum tables, and multi-column card grids make full use of laptop width.
- **Card Grid:** 1 column below `40rem`, 2 columns at `40rem`, 4 columns at `64rem`, 5 columns at `100rem`.
- **Master-Detail Reader (`/memorandum-orders`):** Split list and full-text/PDF reader on desktop (`>= 64rem`); single-column drill-in with `← Back to list` button on narrower viewports.
- **Breakpoints (rem-based):** `40rem` (phone/tablet split), `48rem` (editor/table stacking), `64rem` (desktop nav and master-detail split), `100rem` (5-column wide grid).
- **Tables:** Wide curriculum tables wrap in `.table-wrap` (`overflow-x: auto; max-width: 100%`) so page-level horizontal scroll never occurs at `320px` or `390px`.
- **Touch targets:** Interactive controls on phone (`<= 40rem`) enforce `min-height: 2.75rem`; desktop maintains compact laptop-first `2.125rem`–`2.25rem` controls.

## Elevation & Depth

Kurso Index is completely flat. Depth and grouping come from tonal surface steps (`surface-dim` → `surface` → `surface-container` → `surface-container-high`) and crisp `0.0625rem` borders — no ambient shadows, no glowing halos, no blur/glassmorphism, and no offset shadows.

### Named Rules
**The Zero-Shadow Border Rule.** Panels, cards, dropdowns, and inline editors use a `0.0625rem` border and tonal surface shift instead of `box-shadow`. The sole focus affordance is `:focus-visible` outline (`0.125rem solid var(--accent-blue)`).

## Shapes

- **Cards & Panels:** `0.75rem`–`1rem` (`--radius-lg` / `--radius-xl`). Search panels and hero stats use `1rem`. No nested cards inside cards.
- **Buttons & Inputs:** `0.375rem`–`0.5rem` (`--radius` / `--radius-md`), except the header source CTA pill and Load More pill (`--radius-full`).
- **Chips, Segmented Controls, & Menu Selects:** Full pill (`--radius-full`). Every filter chip shares one consistent pill geometry.
- **Icons:** Plain inline SVG stroke icons (`1.5` stroke width, sized in `em` beside labels). Zero emoji, zero tinted icon tiles, zero colored rounded squircles containing only text or an icon.

## Components

### Buttons
- **Primary (`.btn-primary`):** High-contrast ink fill (`--primary` with `--on-primary` text), hover `--primary-hover`, `0.5rem` radius, verb+object label (`Search`, `Save CMO correction`).
- **Outline (`.btn-outline`):** Transparent fill, `0.0625rem solid var(--border)`, hover shifts border to `--on-surface`.
- **Quiet (`.btn-quiet`):** Borderless subtle action used for secondary dismiss/export actions.

### Pill Menu Selects (`.menu-select`)
- Two-line pill button (field label + current value + chevron) replacing raw native `<select>` on Home and Full Text. Opens an absolute listbox panel clamped inside the viewport (`max-width: calc(100vw - 2rem)`), with `Escape` and Arrow-key navigation.

### Filter Chips & Segmented Control
- **Chips (`.chip.chip-pill`):** Pill buttons with subtle border at rest; solid `--accent-blue` fill with `--on-accent-blue` ink when active (`aria-pressed="true"`).
- **Segmented Control (`.segmented` / `.seg`):** Two-option dataset switch (`Memorandum Orders` / `Program Curriculums`). Active segment uses `--accent-blue` fill and `aria-current="page"`.

### Document & Program Cards (`.doc-card`)
- Flat `--surface-container` card with `0.0625rem` border, hover border `--on-surface`.
- **Title-first order:** `<h3 class="doc-card-title">` renders first, `<p class="doc-card-meta">` (CMO reference or discipline/status) renders immediately below, followed by the footer row (category/course pill + `Open →` link). Entire card is clickable without swallowing nested links.

### Master-Detail Reader & Tabs (`/memorandum-orders`)
- Title-first reader head (`h2.reader-title` above citation/category meta row, `Cite CMO`, `Edit this CMO`, and expandable diff summary when a shared correction exists).
- Two tabs (`Official PDF` and `Full text`) with keyboard-accessible `role="tablist"` semantics and flat underline active state.

### Curriculum Tables & Correction Editor (`/curricula`)
- Clean horizontal-bordered tables inside `.table-wrap`. Edited rows show subtle amber tint with explicit `draft` text marker.
- Inline sticky/stacked flat correction editor (border + tonal surface, zero drop shadow) with explicit password field, reason textarea, and JSON export.

### Navigation & Footer
- **Top header:** Sticky flat header with brand mark (`account_balance` stroke icon + **Kurso Index**), 5 primary research links (`Memorandum Orders`, `Curricula`, `Categories`, `Year Index`, `Full Text`), right-aligned `Source records` external link, theme toggle, and mobile menu toggle.
- **Footer:** Sits at the bottom of the page or viewport (whichever is lower). Carries corpus summary, legal/independence statement with `legacy.ched.gov.ph` link, and secondary **Developers** links (`Public API`, `API Docs`, `MCP Server`). Mobile nav mirrors the secondary developer links below a hairline divider.

## Do's and Don'ts

### Do:
- **Do** use relative CSS units (`rem`, `em`, `ch`, `%`, viewport units) exclusively in `src/style.css` — zero `px` values.
- **Do** place headings (`h1`–`h3`) first inside every block, card, reader header, and editor header.
- **Do** verify every UI change in a real browser at `1440×900`, `390×844`, and `320×568` in both dark and light themes, checking overflow, targets, contrast, and console cleanliness.
- **Do** keep one consistent control vocabulary (`menuSelectHtml` pill dropdowns, pill chips, flat bordered panels) across all browse and search screens.
- **Do** keep developer endpoints (`Public API`, `API Docs`, `MCP Server`) reachable via secondary footer and mobile-nav links rather than crowding primary researcher nav.

### Don't:
- **Don't** place eyebrows, kickers, badges, numbers, or icon tiles above any `h1`–`h3` heading.
- **Don't** use gradients, gradient text, radial glows, glassmorphism, backdrop blur, decorative grids, nested cards, or `box-shadow` combined with borders.
- **Don't** use `px` units in shipped CSS or set any `font-size` below `0.75rem` (body stays `>= 1rem`).
- **Don't** use colored rounded squircles containing only text or an icon, emoji as icons, or slogan/marketing copy.
- **Don't** fabricate corpus totals, unindexed records, or placeholder tokens (`[PRICE]`, `[URL]`, `TODO`).
