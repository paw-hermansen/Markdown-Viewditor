# Typeset PDF Export (Typst)

Engine contract for the "PDF (typeset)" exporter: an in-process Typst compile of
generated `.typ` source. This guide pins the rules that make the output match
the viewer. Each one exists because it broke once; the regression tests cited
under each rule are the enforcement — read them before "simplifying" the
generators.

## Pipeline

```
exporters/typst-pdf.ts          save dialog → invoke("compile_typst_pdf", { main, files, save_path })
  └─ export/typst/generate.ts   markdown-it token walk → .typ source (blocks.ts, inline.ts, …)
       ├─ math.ts               KaTeX → PNG images (theme ink, viewer size)
       ├─ diagrams.ts           Mermaid/SMILES/Vega-Lite → SVG (variant chain) or PNG
       └─ theme.ts              probe-based theme sample → #set rules
src-tauri/commands/typst/{world,fonts,compile}.rs   font book (shared fontdb) → font passes → typst::compile → typst-pdf
```

Pinned crates: `typst`, `typst-pdf`, `typst-assets` at `=0.15.1` (they must
match each other exactly). No bytes cross the IPC boundary in either direction:
source + virtual assets go in, the PDF is written Rust-side to `save_path`.

Module map: `generate.ts` (entry, options, context), `blocks.ts` (block
tokens), `inline.ts` (inlines, CSS color → Typst color), `math.ts`,
`diagrams.ts`, `theme.ts` (probe + preamble), `card.ts` (frontmatter card),
`highlight.ts` (hljs → `#text` spans), `error.ts` (viewer-style error blocks),
`esc.ts` (string literals), `context.ts` (defaults), `geometry.ts`,
`svg-normalize.ts` (usvg ink traps).

## Contracts

### 1. All user text is emitted as `#"…"` string literals

Typst markup mangles text: `--`/`---` become en/em dashes, `...` becomes an
ellipsis, and `//` or `/*` start comments inside code-mode expressions. The
generator therefore never writes user content into markup — everything goes
through `esc.ts` as `#"…"` string literals (with `\"` and `\\` escaping), in
code mode. Whitespace inside literals is preserved verbatim, which the layout
relies on for code blocks. Pinned by the Rust test
`string_literals_preserve_internal_whitespace` and the TS escaping tests in
`typst.test.ts`.

### 2. Equation numbering is a browser CSS counter — reset per capture

KaTeX's auto-numbering (`\tag`, `align`) is implemented as the body-scoped CSS
counter `katexEqnNo` (`mmlEqnNo` for the MathML path). Numbering state leaks
across captures unless the capture root carries
`counter-reset: katexEqnNo mmlEqnNo` — one capture per equation group, reset on
each. Batched captures (`renderMathToPngBatch`) carry the reset on every
formula's capture root inside the batch container: a shared batch canvas
cannot inherit the host reset per formula. The leqno/fleqn directives are
layout options, not numbering state; both are honored (flush-left equations,
left tags) per the viewer, and `align` places the display block (its flush
direction is baked into the raster — see the math raster contract in
math-mermaid.md).

### 3. Text fidelity = browser-oracle baking + compile-side book pass

Two layers, both load-bearing (the C4 label-size/serif bug session produced
them):

- **Bake (browser side)** — `svg-fonts.ts#bakeSvgTextStyles` rewrites SVG text
  with browser-computed `font-size`/`font-family`. SVG attributes alone are
  unreliable: class CSS overrides duplicated attributes (Mermaid emits flat
  `0.75em` attributes that class CSS replaces with an `em` chain), and `em`/
  `ex` sizes resolve against an inherited chain that Typst cannot see. Compute
  what the browser actually renders and bake the resolved px size in.
- **Resolve (compile side)** — `resolve_svg_fonts` (SVG text) and
  `resolve_typst_fonts` (document text) rewrite every font list against the
  real `FontBook`. Typst matches family names _literally_: a CSS generic
  (`sans-serif`) selects the default **serif** face, and a missing family does
  the same. Generic names and unknown names must therefore never reach the
  compiler. `resolve_typst_fonts` is string-literal-aware — code block contents
  are literals and are never rewritten. Two ordering rules guard per-glyph
  fallback (the 2026-12-12 bare-Linux wide-space bug): a family that cannot
  carry ordinary text (`is_text_family`: one face covering Latin, blank and
  digit — emoji/symbol families like Noto Color Emoji cover blanks and digits
  but no letters) may stay for its glyphs but **never leads** a text list —
  a symbol font in front swallows every space and digit at its own advance
  (1.245em emoji spacing) while letters fall back elsewhere — and a stack
  that resolves to nothing gets the best available text family injected
  (`best_text_family`) instead of leaking its raw names.

Body/code fonts resolve from the **viewer's own computed stacks** (§12.1
decision: system-book route): the theme probe samples the computed
`font-family` of the probe's `p`/`pre code`, `GenericResolver` maps CSS
generics to the concrete faces the browser uses (canvas probe), and the
compile-side pass guarantees the names exist. The compile font book is
**exactly one tiny embedded symbol subset plus the machine's system fonts**:
`ViewditorSymbols.ttf` (`src/lib/styles/fonts/ViewditorSymbols.ttf`, a
renamed DejaVu Sans Mono 2.37 subset generated from
`src/lib/export/symbol-glyphs.ts` by `scripts/build-symbol-font.py`, ~11 KB)
is registered first so every app-generated glyph (Lean pretty symbols, task
checkboxes, details markers, bullets/custom marker fixture `❄`) is
deterministic on every machine. Everything else — body/code faces, wrapping
— still resolves per machine; output is byte-stable _per machine_ and
cross-machine wrapping may differ (font metrics), accepted, the fidelity bar
is "looks like the app on this machine". The `typst-assets` `fonts` feature
stays off for bundle size.

The embedded subset is wired through the `__symbols__` sentinel
(`__checkmarks__` remains a compatibility alias): `expand_symbol_fonts`
starts its candidates with `Viewditor Symbols`, then the cross-platform
symbol faces (`DejaVu Sans`, `Segoe UI Symbol`, `Apple Symbols`, Noto Sans
Symbols 2, `FreeSans`, …), keeping only families covering every required
glyph. Generated Typst markup uses `__symbols__` for checkboxes, details
markers (`▼`) and custom bullet markers. Every resolved `font:` list and
every resolved SVG `font-family` list appends `Viewditor Symbols` as the
final fallback family — deduped and never leading (`append_symbol_fallback`
/ `resolve_family_list`), so the symbol-only family always sits behind the
text families (the wide-space ordering rule above). `resolve_typst_fonts`
remains string-literal-aware, so code samples containing `font: (…)` are
never rewritten. The Rust manifest drift test
`symbol_glyph_manifest_matches_ts` pins the Rust glyph list to the TS
manifest.

DOCX/ODT remain on **word-processor font fallback** (no font embedding, no
subset): they rely on Word/LibreOffice font substitution for bullets,
checkboxes and pretty symbols, while the webview and HTML/HTML-bundle
exports load the same `Viewditor Symbols` subset via `@font-face` (inlined
as a data URI / placed in the bundle's `fonts/` directory) appended to the
`--font-sans`/`--font-mono` stacks. If a minimal-Linux DOCX/ODT glyph case
is ever reported, that is the boundary; this pass deliberately adds no
document-format font embedding. Pinned by
`svg_label_fonts_never_fall_back_to_serif`, `body_font_never_falls_back_to_serif`,
`resolves_typst_font_lists_against_the_book`,
`embedded_fonts_are_registered`, `symbol_fonts_cover_manifest`,
`resolved_lists_end_with_symbol_fallback` and
`symbol_glyphs_use_the_embedded_subset_font`.

### 4. Diagram text sizes must equal the viewer's

Mermaid (and the other diagram families) render through the shared variant
chain (`renderMermaidSvgForTypst`, `bakeTextStyles` cfg) — same geometry as the
viewer, theme-aware paint. In **neutral output** (the "Theme" option —
§7) the families switch to their neutral export variants
(`renderMermaidSvgForExport`, `renderVegaLiteSvgForExport`) and
`theme=auto` pins to light — the ODT/DOCX neutral contract; an
explicitly pinned `theme=` is the writer's choice and stays honored.
Math inside diagram labels is KaTeX PNG at the same
`targetFontSize` rule as body math. The measurement path is
`captureElementToPng`-free on purpose: the PNG fallback valve is
`rasterizeSvg` (usvg/resvg), because WebKitGTK cannot rasterize data-URI SVGs
in `<img>` reliably (`svg-rasterize.ts`). A failed diagram renders as a
viewer-style red error block (`typst/error.ts`), never a silent hole.

### 5. Math = PNG images sized to the viewer

Inline and block math are KaTeX renders rasterized to PNG with the theme's ink
(color math for dark themes), `targetFontSize = bodyTextSizePx` so formulas sit
at the size the viewer shows them, `trimToInk: false` (trimmed ink shifts
baselines), and `matchDomInk: true`. `matchDomInk` rescales the capture
uniformly so its ink matches the live `.katex` DOM box — WebKit's real layout
is the size oracle (the viewer), because `html2canvas-pro` draws text from
canvas metrics whose advances drift from the DOM layout and inflate KaTeX's
tight spans (the typeset PDF's math measured ~15%+ over the viewer without
it). For display math the DOM width is the union of the `.katex-html > .base`
formula boxes and `.tag` number (the `.katex` block itself is the full layout
width). The ODT/DOCX raster paths leave `matchDomInk` **off** on purpose:
their size calibration (`bodyPt × 4/3 ÷ 1.21`) was tuned against the drifting
capture and the two errors cancel — flipping it there would shift every
formula (retune to `bodyPt × 4/3` if it is ever enabled). A PNG LRU is keyed
by all render options (source, size, ink, theme, display sizing, tag
placement). Math fonts are KaTeX's (the viewer uses the same), so glyph shapes
match; body-font differences around them are expected.

**Display-math sizing.** Display math passes `compactDisplay: true` (drops
the page-like block margins and vertical capture padding, leaving a tight
line-box bitmap) and `intrinsicDisplay: "auto"`: untagged formulas shrink-wrap
to their content width and are positioned by `#align(align, image(…))`, while
tagged formulas keep the layout box (`layoutWidthPx`, the page content width
718.1 or the layout cell's content width) so `\tag{}` lands at the container
edge and pair mode (`katex-pair`, matched to the viewer's
`math-tag-fit.ts`) takes over when the formula + two tag boxes do not fit. A
tagged formula inside a natural/auto-width layout cell instead captures with
`intrinsicDisplay: true, hugTag: true` (static/hugging tag, like the viewer's
hug-cell CSS). Formulas wider than the page/cell clamp through the shared
`fitFrameToPage`.

Before the sequential walk starts, `generateTypst` batch-renders every
formula the token tree contains through `warmMathRasterCache` (one
html2canvas document clone for the whole set — the per-formula clone was
the dominant export cost). The walk's per-formula requests are then cache
hits (`math-render.ts`; shared pipeline and batch contract in
[math-mermaid](math-mermaid.md) "Math Raster Batching"). The collector in
`typst/math.ts` (`collectMathRasterItems`) is best-effort: a formula it
predicts with different directive options simply renders per-formula
later; rendering never depends on it. Entries land in the cross-export
PNG cache (Phase 5 of the raster path plan): a session LRU keyed on the
options AND a capture-environment fingerprint (zoom, devicePixelRatio,
document stylesheet hash), so captures safely survive export runs —
zoom/theme drift produces different keys instead of stale hits.

### 5.1 Layout cells and `cols=auto` geometry

`layoutCellContent` (`typst/blocks.ts`) gives each layout cell its real content
width: for fully numeric grid tracks the spanned share of the page column
minus the table cell inset (`pageContent × spannedWeight / totalWeight − gap`,
with `gap` = the `gap/2` inset on both sides). Baked alignment and equation-tag
margins therefore line up with the cell's content edges. If any track is
natural (`cols=auto`, `width=auto`, or a mixed `1fr, auto, 1fr` grid where the
fr shares depend on the auto content) the cell is marked
`ctx.cellNaturalWidth` with the page width kept only as a clamp upper bound;
display math in those cells captures intrinsically (tagged math hugs its
number). `cols=auto` rows are fit-content rows — `#align(rowAlign,
block(width: auto, table(…)))` — with `column-gutter` / `row-gutter` equal to
the gap and `inset: 0` for non-border rows (bordered rows keep the half-gap
cell padding box model). Cell align/valign/colspan and per-cell strokes still
come from the shared resolved grid; container `align` positions the whole row.

### 6. Determinism

Every clock (`datetime.today()`, the PDF Created/Modified metadata) reads one
injectable instant: production stamps the real generation time — PDF
properties carry a truthful date (the epoch-pinned metadata regression) — and
tests pin the instant (`compile_typst_to_bytes_at`), which makes repeated
compiles byte-identical (`compiles_are_byte_stable`). Determinism is therefore
"same instant → same bytes"; fonts resolve from the same book per machine.
Cross-machine byte identity is not a goal (§3 above). Pinned Typst version is
part of the contract — bumping it changes layout and needs a re-run of the
visual test pass.

### 7. Theme sampling is probe-based

`theme.ts` mounts a hidden probe with the viewer's styles and reads computed
values (page/text fills, code colors, hljs token colors, frontmatter card
chrome, body/code font stacks). Printer Friendly is a regular theme — there is
no `body.print-friendly` special case (the export-print guide's old claim is
stale). Prose is always dark ink on the light Printer Friendly page, same as
the ODT/DOCX printer-friendly contract.

**Output theme (the "Theme" option, `export/output-style.ts`).** Print and
Export PDF carry a persisted style policy: `"theme"` (the viewer's look),
`"neutral-dark"` (default — the neutral Printer Friendly look when the
viewer's page background is dark, theme otherwise) and `"neutral-always"`.
Each dialog remembers its choice under its own option id and setting
(`typst-pdf.style` → `pdfOutputStyle`; `print.style` → `printOutputStyle`,
seeded from the export value and persisted under its own name on first
print — `option-settings.ts`).
The dark check is `utils/color.ts` (`resolveViewerPageFill` — the same
resolution order this section's page fill uses — plus WCAG luminance; the
dialog's ink warning and the PDF's page fill can never disagree).
Neutral output samples through `sampleNeutralTheme()`: the live
`<style id="hljs-theme">` is swapped out for `printer-friendly.css` for one
synchronous probe pass and re-inserted at its exact position — no theme
switch, no re-render, nothing painted in between (an `media="not all"`
disable is not honored by all engines' style resolution — remove/re-insert
is the contract). The neutral sample then threads through math ink, card
chrome and the diagrams' neutral variants (§4) like any sample.

### 7.1 The sampled vocabulary (theme chrome)

The probe's vocabulary is the contract for what a theme can carry into the
PDF — everything outside it is dropped (Typst has no CSS engine). Widened
2026-12 for the custom-theme fidelity pass (Winter's cards): beyond the
core colors/fonts/sizes the probe reads

- **quote card chrome** — `blockquote` background, border (the left rule
  stays its own sample), `border-radius`, padding → `blocks.ts` emits the
  wrapping `#block(fill:, stroke:, radius:, inset:)` card. When the card
  carries the theme's padding, the preamble zeroes `#quote`'s built-in
  1em side padding (`#show quote: set pad(x: 0pt)` — a show-set on `pad`
  is the only handle Typst offers on it), or every card sits double-padded.
- **code pane chrome** — `pre`/`code` border, radius, padding
  (`chromeArgs` in `theme.ts`; the fence pane in `highlight.ts` and the
  `raw` block rule share it). An all-zero chrome falls back to the
  established pane look (`inset: 8pt, radius: 4pt` / the inline chip's
  `inset: (x: 2pt, y: 0pt), radius: 2pt`) — "unstyled" is not "styled to
  zero".
- **gradient bars** — `background-image: linear-gradient(…)` + a px
  `background-size` height on headings and `hr` (Winter's shimmer
  underlines/dividers) → `#line(…, stroke: Hpt + gradient.linear(…))`.
  Contracts: the bar is its **static first frame** (animation is
  unrenderable); CSS stops get their CSS distribution applied and are
  padded to 0%/100% ends (Typst's offset rule matches CSS's solid
  extension); the Typst angle is the CSS angle **− 90°** (CSS 90deg "to
  right" is Typst 0deg left→right); anything untranslatable (radial,
  mixed position units, out-of-range stops) drops the bar — never guess.
- **bullet markers** — `ul > li::before` `content` (with CSS string
  escapes resolved) + ink → `#set list(marker: text(fill: …, font:
("__symbols__"))[#"❄"])` (routed through the embedded symbol subset;
  arbitrary markers outside the manifest still get normal system fallback).
  All-task lists suppress the marker entirely (`marker: []`; `enum` has
  no marker — `numbering: n => []` blanks the numbers), mirroring the
  app's `list-style: none` on task items. Mixed task/plain lists keep the
  marker on all items (Typst markers are per list, not per item).
- **accent inks** — `strong`/`em` colors (skipped when they just inherit
  the body ink), per-level heading `font`/`letter-spacing` (fonts through
  the book pass like the body list), `li` margin-bottom → list `spacing`,
  `img` border-radius → `#box(radius:, clip: true, image(…))`.
  What remains untranslatable by construction: `backdrop-filter`, shadows,
  animation/hover states, and page background textures (the page fill is a
  solid color). Full CSS fidelity lives in the HTML exports.

Pinned by `parseLinearGradient`/`markerFromContent`/`buildPreamble` cases in
`typst-theme.test.ts`, the chrome emission cases in `typst.test.ts`, and
the Rust contract test `theme_chrome_emissions_compile` (every new
emission shape, byte-for-byte).

## Anchor links and details

Internal `#fragment` links resolve through `knownSlugs`, which mirrors the
_parser's_ heading ids: an explicit `{#custom-id}` (the `custom_heading_id`
plugin) or the slug markdown-it-anchor stamped wins over any recomputed
slug — recomputing is what made `#custom-test-id` links degrade to plain
underlined text in the PDF while working in the app. Unresolvable targets
degrade with a "matches no heading" warning (never a dead clickable link).

`<details>` blocks render **open** as a card (the frontmatter card's
chrome): a `▼` summary label — the open state; the viewer's `▶` is its
closed state — with the body inside one bordered block. PDF has no
expand/collapse widget, so the summary must read as attached to its
content. Both html-block shapes are handled: a whole
`<details>…</details>` block, and the split shape where the open and
close land in separate html blocks (the card wraps at the close). The
body re-parses as markdown when the exporter supplies `parseBlocks`, so
headings inside keep labels and in-body anchors resolve.

## Tables

Tables are full-width with content-weighted columns, like the viewer's
CSS auto layout. The used widths come from the shared
`src/lib/export/table-widths.ts` — a TS implementation of css-tables-3
§3.8–§3.9 (auto columns only; GFM tables carry no width constraints):
every column is floored at its widest unbreakable run (code spans count
as atomic — the theme preamble wraps inline `raw` in a `box()`), space
between the min-content and max-content sizing-guesses grows columns
toward their max-content in proportion to demand, and any excess beyond
all columns' max-content is distributed in proportion to max-content.
One deliberate deviation: when the min-contents cannot fit the page the
columns shrink proportionally (§3.9.1 widens the table past its
container instead — a page edge is a hard bound). The tracks are
emitted as `fr` weights normalized to the smallest column. Model chrome
is the `table` default inset (`0% + 5pt` per side) plus one stroke
width. Pinned by the `table-widths.test.ts` model tests and the "fits
code identifiers" regression in `typst.test.ts` (the docs/Smiles.md
attribute table — the columns whose code identifiers used to overlap).

## Page furniture (header & footer)

The "Header & footer" option (`export/header-footer.ts`, in both the
Print and Export PDF dialogs; each remembers its own choice —
`pdfHeaderFooter` / `printHeaderFooter`, seeded from the export value on
first use; default `"pages"`) bakes page furniture into the PDF — system print dialogs add none of their own to a
ready-made PDF (the portal/GTK dialogs have no such feature, macOS's
`NSPrintHeaderAndFooter` is an app-side NSView-printing feature the PDFKit
panel does not expose, Chromium's "Headers and footers" is generated for
web content). Modes: `"none"` (the bare page), `"pages"` (footer `N / M`
centered), `"full"` (header with the document title left + date right,
same footer). `theme.ts#pageFurniture` emits:

- Margins grow to carry the furniture (`(x: 10mm, top: 10mm, bottom:
16mm)` for pages; `top: 18mm` for full); `none` keeps the bare
  `margin: 10mm` so existing output is byte-identical.
- The title goes through `esc.ts` string literals (contract §1); the date
  reads `datetime.today().display("[year]-[month]-[day]")` — the
  compile-side injectable clock (contract §6). Never a generator-side
  date.
- Both blocks are `context`-wrapped: `counter(page)` and `datetime.today()`
  are contextual. The total is `counter(page).final().first()` — `final()`
  returns the counter's _array_ value, which has no `.display()` (the
  pinned Typst rejects "type array has no method display").
- Furniture ink is the theme text fill at 8pt; the header's cells carry
  their own `text` styling — a `grid` (block) must not sit inside a
  `text` (inline) wrapper.

Pinned by the Rust contract test
`header_footer_furniture_compiles_and_is_byte_stable` (mirrors the TS
emission byte for byte) and the `buildPreamble` cases in
`typst-theme.test.ts`.

## SVG ink traps (`svg-normalize.ts`)

Raw Mermaid SVG relies on browser leniency that usvg does not share:

- `fill=""` / `stroke=""` — the browser treats these as "no paint"; usvg
  errors or mis-paints. Strip the attribute.
- `hsl(…, NaN%)` — Mermaid emits NaN saturation for inherited grays; convert to
  a valid color.
- `em`/`ex` font sizes — normalize to px against the resolved parent size
  (§3 bake normally prevents these from reaching here; this is the belt).

## Typst version pin & upgrade checklist

Crumbs pin `=0.15.1` (typst, typst-pdf, typst-assets together). rustc ≥ 1.92
is required. Before any bump:

1. Re-run the Rust contract tests in `commands/typst/` (string literals,
   determinism, font-book resolution, serif-fallback guards).
2. Re-run the visual pass in `testing/TEST-PLAN.md` §S7 typeset rows against
   `testing/MathChemMermaid-All.md` — sizes and wraps can move.
3. Check the changelog for SVG text font selection (the serif-literal bug),
   `raw`/comment lexing, and PDF/A or metadata changes.

## Known quirks

- `pdftotext` reports "Suspects object is wrong type" on Typst PDFs — a
  structural heuristic in poppler, harmless; all viewers open fine.
- Variable fonts: Typst warns "not currently supported" — relevant only if
  bundling fonts is ever revisited (deferred §12.1 fallback: statics only).

## Phase 2 (done, 2026-12)

This exporter is _the_ PDF exporter: the webview print stack retired
(`pdf.ts`, `print.rs`, `pdf-mode.ts`, `math-fit.ts`,
`smiles/print-knockout.ts`, the Mermaid "print" variant, the `.print-content`
CSS — see the history note in [Export Pipeline](export-print.md)). The Print
button generates this same PDF to a write-once preview file in the app
cache dir (`export/print-preview.ts`, `print-preview-<timestamp>.pdf` per
print — a fixed name made file-watching PDF viewers reload at compile
time, so the document "arrived" twice) and hands it to the system print
dialog (`print_pdf` in `commands/print_dialog.rs`), falling back to the
system's default viewer where no dialog can be shown. Previews are
swept Rust-side on exit (`sweep_print_preview`): they hold document
content and must not outlive the session. The exporter's id stays `typst-pdf` so stored option
values survive; its menu label is simply "PDF".
