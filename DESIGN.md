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

<!-- impeccable:design-map -->
Name: Kurso Index
Colors: primary: primary #ffffff; secondary: accent-amber #f59e0b; neutral: surface #0f172a; primary: accent-blue #2563eb; neutral: surface-container #1e293b; neutral: on-surface-variant #94a3b8 (+1 more in the sidecar)
Fonts: Source Serif 4 (display, display-sm, title-card); Inter (headline-lg, headline-md, headline-sm, body, label); JetBrains Mono (mono)
Type sizes: display clamp(2.125rem, 4.2vw, 3.25rem), display-sm 1.875rem, headline-lg 1.875rem, headline-md 1.375rem, headline-sm 1.125rem, title-card 1.0625rem, body 1rem, label 0.75rem (+1 more in the frontmatter)
Spacing: xs 0.25rem, sm 0.5rem, md 1rem, lg 1.5rem, xl 2rem
Radius: sm 0.25rem, default 0.375rem, md 0.5rem, lg 0.75rem, xl 1rem, 2xl 1.25rem, full 9999rem
North Star: "The Open Policy Ledger"
Rules:
- The One Voice Rule. Accent blue (`#2563eb`) is reserved for focus rings, active segmented modes, and selected filter chips — never decorative backgrounds or multi-line links.
- The Status-With-Word Rule. Semantic amber, green, or red never carries meaning by color alone; a concise text label always sits beside it.
- The Tabular Citation Rule. All counts, years, scores, and CMO reference numbers use `font-variant-numeric: tabular-nums` and stay on JetBrains Mono where they act as identifiers.
- The Floor Rule. Body copy is at least `1rem`.
- The Zero-Shadow Border Rule. Panels, cards, dropdowns, and inline editors use a `0.0625rem` border and tonal surface shift instead of `box-shadow`.
Don't:
- Don't place eyebrows, kickers, badges, numbers, or icon tiles above any `h1`–`h3` heading.
- Don't use gradients, gradient text, radial glows, glassmorphism, backdrop blur, decorative grids, nested cards, or `box-shadow` combined with borders.
- Don't use `px` units in shipped CSS or set any `font-size` below `0.75rem` (body stays `>= 1rem`).
- Don't use colored rounded squircles containing only text or an icon, emoji as icons, or slogan/marketing copy.
- Don't fabricate corpus totals, unindexed records, or placeholder tokens (`[PRICE]`, `[URL]`, `TODO`).
Do:
- Do use relative CSS units (`rem`, `em`, `ch`, `%`, viewport units) exclusively in `src/style.css` — zero `px` values.
- Do place headings (`h1`–`h3`) first inside every block, card, reader header, and editor header.
- Do verify every UI change in a real browser at `1440×900`, `390×844`, and `320×568` in both dark and light themes, checking overflow, targets, contrast, and console cleanliness.
- (+2 more)
Components (7): Buttons, Navigation & Footer, Primary Button, Outline Button, Segmented Toggle, Pill Menu Select, Top Header Navigation
Map: src/style.css
Full: .impeccable/design-full.md (read a section when you need its detail)
