# Export Pipeline

Exporter registry, standalone HTML builds, and the shared export
contracts (raster capture, DOCX packaging). The PDF output contract
itself lives in [Typst Export](typst-export.md); the webview print stack
this guide used to document retired in Phase 2 of that migration.

## Export Pipeline

`src/lib/export/` hosts an extensible exporter registry:

- `registry.svelte.ts` — `$state`-backed exporter list; `ensureExporters()`
  lazily loads the built-in exporters (HTML, HTML Bundle, PDF, ODT, DOCX)
  on the first export interaction (toolbar menu, CommandPalette,
  `handleExport`), so the export pipeline — jszip, the export math
  pipeline, the diagram exporters — stays out of the startup bundle.
  The Print button is _not_ an exporter entry: it generates the typeset
  PDF to a fixed cache path and hands it to the system print dialog. On
  Windows it falls back to the system viewer when no dialog can
  be shown (its dialog is viewer-based — in-kind, and the
  launch is _verified_); on Linux/macOS a missing dialog is an honest
  warning (cause shown, preview deleted, nothing opened — Export as PDF
  is the way to keep a file). Cancel never falls back: it is an
  outcome, not a failure. Compile warnings never interrupt the flow:
  one toast plus an entry in the [latest-warnings
  log](#warnings--the-latest-warnings-log) (never a modal — the old
  mid-flow warning dialog sat between the compile and the print dialog).
  `printPreview` resolves one of `"printed"`,
  `"cancelled"`, `"opened"`, `"fallback"`
  (`export/print-preview.ts` -> `print_pdf` in `commands/print_dialog.rs`;
  Windows drives the dialog with the page-driven `window.print()` — the
  host-driven `ShowPrintUI` prints the PDF viewer shell as one empty page —
  and keeps the print window open after the dialog (no dialog-close signal
  exists for PDF documents — Chromium never fires `afterprint` on PDF
  pages): it doubles as preview and reprint surface and closing it deletes
  the preview. Never signal from the page with a web message: wry's IPC
  handler panics on messages from `file://` documents, wry#1255). A
  future file format (EPUB) = one file + one
  `registerExporter` call; the toolbar shows a single button when there's
  one exporter and a dropdown when there are 2+. New exporters must also
  touch the hardcoded `titleMap` / `isNeutral` in `+page.svelte` and add
  `OPTION_SETTING` entries (`option-settings.test.ts` enforces the latter).
- `option-ids.ts` — dependency-free leaf module owning the export-dialog
  option ids. The ids must be importable without importing exporter
  implementations: `option-settings.ts` and `+page.svelte` are entry-bundle
  code, and a static import into `exporters/*` drags the whole export
  pipeline into the startup chunk and defeats the registry's lazy
  `import()`s (Vite reports it as "dynamic import will not move module
  into another chunk"). An eslint `no-restricted-imports` rule guards this
  boundary. Two more dependency-free leaves carry the PDF dialog policies
  the entry bundle needs: `output-style.ts` (theme vs neutral — see
  [Typst Export](typst-export.md) "Theme sampling") and `header-footer.ts`
  (the page-furniture modes). The Print dialog's Theme choice is persisted
  separately from Export PDF's (`PRINT_STYLE_OPTION_ID` →
  `printOutputStyle`, seeded from the export value on first use — the ids
  a dialog declares are listed in `PRINT_ONLY_OPTION_IDS`).
- `document.ts` — `buildStandaloneHtml()` collects same-origin stylesheets,
  inlines `url()` fonts and `localimg://` images to data URIs (via
  `assets.ts`), and wraps the body in `.viewer-content`.
- Suggested save names — every save dialog (each export format and Save
  As) builds its `defaultPath` with `defaultSavePath()` in
  `src/lib/utils/path.ts`: the suggested _file name_ is the document name
  with the extension swapped (`my notes.md` → `my notes.pdf`,
  `Untitled.<ext>` when unsaved) and the dialog opens in the document's
  folder. The folder is where the dialog opens — never part of the file
  name. Don't hand-roll this per exporter again: copy-pasted naming code
  is how the PDF dialog ended up suggesting `docsmy notes.pdf` (its
  `defaultDir` regex dropped the trailing separator) while the others
  were fine.
- Document title — one rule for every format's metadata (HTML `<title>`,
  DOCX/ODT `dc:title`, PDF title): `deriveTitle()` in `frontmatter-card.ts`
  prefers frontmatter `name`, then `title`, then the file name with the
  extension stripped (`Rendering-All.md` → `Rendering-All`).
- `exporters/typst-pdf.ts` (the PDF exporter) and `export/print-preview.ts`
  (the Print button) share one compile core — see
  [Typst Export](typst-export.md) for the engine contract. ~~The old
  webview print path~~ (below this line, historical) worked like this:
  - **Linux/Windows and macOS 15+** — the system print dialog:
    `window.print()` on Linux/Windows, `invoke('print_webview')` on macOS
    (WKWebView has no JS `window.print()`; `print.rs` drives the same
    NSPrintPanel through `-[WKWebView printOperationWithPrintInfo:]` run via
    `runOperationModalForWindow:delegate:didRunSelector:contextInfo:`, and
    the command resolves when the operation finishes so the clone outlives
    the capture).
  - **macOS < 15** (legacy fallback) — `invoke('create_pdf')`
    (`createPDFWithConfiguration` with an explicit A4-width rect — an async
    capture of the laid-out page as one long vector page) after a save
    dialog.
    Two hard-won rules for the print-dialog route on macOS (both from the
    2026 spike that un-broke it; the historical "WKWebView cannot print
    injected DOM" diagnosis was wrong — the call shape was the problem):
  - **Never use the synchronous `-[NSPrintOperation runOperation]`** — it
    deadlocks the run loop (WebKit's printing view wants a running run loop
    to build its page preview) and yields blank pages. Only the async
    `runOperationModalForWindow…` works.
  - **Initialize the print view's frame** (`op.view().setFrame(webView.bounds())`)
    before starting, or AppKit logs "The NSPrintOperation view's frame was
    not initialized properly" and may trap in future releases.
    The completion delegate (`PrintRunDelegate` in `print.rs`) is deliberately
    leaked per print: AppKit holds delegates unretained and the callback runs
    on it. `NSPrintOperation printOperationWithView:` (view-based printing) is
    a different, bad API — it rasterizes the layer tree at Retina resolution
    (hundreds-of-MB files); `printOperationWithPrintInfo:` prints vector.
- `src/lib/styles/markdown.css` is the single source of truth for markdown
  rendering styles — including the frontmatter/skill card — imported by
  `Viewer.svelte` and applied to exported content through the
  `.viewer-content` class (and the `#viewer-content` id in theme mode).
- `math-render.ts` rasterizes KaTeX HTML to PNG (ODT "Rasterize as PNG",
  and KaTeX inside Mermaid labels via `captureElementToPng`) with
  **html2canvas-pro** (maintained fork of html2canvas; `^`-free pinned
  version). Two contracts to keep when touching it:
  - Always pass `scale` explicitly to html2canvas-pro. Pro defaults it to
    `devicePixelRatio`, which would silently change output bitmap
    dimensions and break the `effectiveScale` math and canvas-size
    verification in `renderMathToPng` (guarded by a regression test in
    `__tests__/math-render.test.ts`).
  - `MathPngOptions.trimToInk` (opt-in, set by the DOCX exporter) trims the
    captured line box to the ink after the buffer crops; default off keeps
    ODT output byte-identical. Guarded by `trimVerticalToInk` tests.
  - Stock html2canvas 1.4.1 mis-positions absolutely positioned inline
    `<svg>` elements (upstream niklasvh/html2canvas#3047 — never fixed
    there), which dropped KaTeX's tall-brace extenders from rasterized
    math: a `\begin{cases}` brace exported as PNG had half-line gaps
    between its top/middle/bottom pieces. html2canvas-pro fixes the
    painting; it also measures canvas font metrics via
    `measureText().fontBoundingBox*`, honoring KaTeX's italic style —
    the reason the old `patches/html2canvas+1.4.1.patch` existed (that
    patch is gone; don't reintroduce per-library patches here without
    checking pro first). Regression: TEST-PLAN S7.5.
  - Inline SVGs are rasterized as images at an integer-rounded natural
    size, so any `preserveAspectRatio` scale/anchor error becomes a
    positional error: KaTeX's `xMinYMin` (uniform scale, top-left anchor)
    squeezed the brace extender bars ~⅓ thickness left of the ⎧⎨⎩ hooks.
    `stabilizeSvgForRaster()` rewrites exact `xMinYMin` → `none` in the
    html2canvas `onclone` hook (clone only — the viewer DOM is never
    touched). Its scope is deliberately narrow: KaTeX's clipped SVGs
    (`\sqrt`, wide accents, 3-piece `\overbrace`) need `… slice` + CSS
    clipping, and forcing `none` on them flattens the curves — keep the
    exact-match gate. Regression: `__tests__/math-render.test.ts`
    ("stabilizeSvgForRaster"), TEST-PLAN S7.5.

## Layout Export Geometry

Layout grids use the same fixed-width output model as markdown tables, but
natural (`cols=auto`, `width=auto`) tracks need one measurement pass before
those fixed widths can be emitted.

- **Two independent bounds for diagrams.** `computeMermaidFrameDims` and
  `computeVegaLiteFrameDims` take `pageContentWidthPx` and
  `availableWidthPx`. The page width is the global viewer→page scale base
  (`viewerToPageScale(pageContentWidthPx)`, applied exactly once); the
  available width clamps the resulting frame (cell content width inside a
  layout, page width otherwise). Never pass a cell width as the page width —
  that multiplies the diagram by `cellWidth / viewerWidth` instead of
  clamping it. ODT, DOCX, and Typst all pass both values.
- **Natural tracks measure real blocks.** `layoutColumnWidthsPx` alone sees
  the text model; graphic fences, math and images have no text width. When a
  grid has any natural track, ODT and DOCX run `measureLayoutCell`
  (`export/layout-measure.ts`) with exporter block measurers before computing
  tracks. Diagram measurement prepares the SVG once (no embed/raster), caches
  it on the build context (`diagramCache`), and final rendering reuses that
  artifact with the final cell frame. Math measures its intrinsic width
  through the capture host (with a deterministic headless fallback), or the
  same raster result when raster math is enabled — this covers `math_block`
  (`$$…$$`), `math_inline`, and ` ```math ` fences; missing the bare
  `math_block`/`math_inline` tokens leaves a plus-only auto cell at 1px. Code
  uses the widest line; images use explicit dimensions or resolved intrinsic
  pixels.
- **Track allocation.** All-natural grids shrink-wrap their content but cap
  the total at the page width (proportional shrink on overflow). Mixed grids
  reserve positive width for weighted tracks before splitting the remainder.
  Every track/cell content width is floored at 1px so frame/math helpers never
  receive zero.
- **ODT natural tables.** A grid whose columns are all natural emits
  absolute `style:column-width` values only (no `style:rel-column-width`) and
  uses the resolved `table:align` (`left`/`center`/`right`), never
  `table:align="margins"` — `margins` forces margin-to-margin width and
  defeats shrink-wrapping. Fill-width grids keep `margins`. For borderless
  all-natural grids, the gap is internal spacing only: first/last outer cell
  padding is zero (ODT padding sides and DOCX `w:tcMar`) so the table box
  hugs its content; bordered grids keep the full `gap/2` box model.

## Native Formula MathML

`renderMathToMathml()` (`src/lib/export/math-ml.ts`) returns a standalone
`<math>` document. ODT writes it into `Object N/content.xml`, so the root
invariant is part of the ODF formula-subdocument contract (ODF 1.3 Part 3
§2.2.9/§4.B.4):

- **Never wrap `<math>` itself.** `fontsize` and layout-cell scale go in
  `<mstyle mathsize="N%">` inside `<semantics>`, around the presentation
  subtree only. Source `<annotation>` elements stay siblings inside
  `<semantics>`. Putting `<mstyle>` outside `<math>` breaks the MathML
  document root and LibreOffice opens the formula empty.
- **Use percentages, not `em`.** `fontsize` and cell scale are base-size
  multipliers; LibreOffice's MathML importer recognises `pt` and `%`
  `mathsize` values and ignores `em`. Relative percentages also keep working
  when the viewer's formula base size changes.
- The same builder feeds DOCX's MathML → OMML conversion; OMML treats the
  `mstyle` as transparent (the equation size comes from document styling).
- **Stretch explicit fences for LibreOffice.** LibreOffice ignores MathML's
  implicit fence stretching on `\left…\right`, and `largeop` / `displaystyle`
  / `mathsize` workarounds don't restore it (or break limits). The sanitizer
  therefore adds `stretchy="true"` to KaTeX's `<mo fence="true">` operators
  only; plain `<mo stretchy="false">` parentheses stay unchanged.
- **Mid-paragraph `$$…$$` stays inline.** Markdown-it's inline math rule emits
  `$$…$$` inside an inline token as a `math_block` child. ODT and DOCX inline
  renderers route `math_block` children through inline math at that position
  (a block render would nest a paragraph); top-level `math_block` stays display.

Regressions: `renderMathToMathml` ("applies fontsize via mstyle mathsize
inside the math document", "marks `\left/\right` fences as stretchy for
LibreOffice") and ODT ("keeps `<math>` as the formula root when fontsize scales
it", "marks `\left/\right` fences stretchy in exported formula MathML",
"keeps mid-paragraph `$$...$$` math inline inside the paragraph").

## IPC & File-Write Contracts

What crosses the Tauri IPC during export/print, and where it is pinned:

- **Artifact bytes go over as base64 strings** — never JSON number arrays
  (~4× bloat). `write_file_binary(path, content)` (in
  `commands/file.rs`) takes the payload as one base64 `String` and
  decodes Rust-side; `writeExportFile` in `src/lib/export/save.ts` is the
  only caller (text artifacts use `write_file`). The same shape feeds the
  typeset PDF: `compile_typst_pdf(main, files, save_path)`'s `files` are
  `[name, base64]` pairs. The PDF itself never crosses back — Rust writes
  it to `save_path`.
- **`write_atomic`** (the core both write commands share, `file.rs`):
  unique `create_new` temp file + `sync_all` before the rename, symlinks
  written _through_ to their target (never replaced — the link is a
  promise about the content at that name), and a non-clobbering
  `<path>.bak` (the first backup survives later saves).
- **Print/preview strings are typed both sides** (`commands/preview.rs`):
  `PrintOutcome` serializes as `"printed" | "cancelled" | "opened" |
"fallback"` (the union in `export/print-preview.ts`), and the preview
  path pieces (`markdown-viewditor`/`print-preview`/`.pdf`) live in
  `PreviewPath`, mirrored by `PREVIEW_SUBDIR`/`PREVIEW_PREFIX` in
  `export/print-preview.ts`. Rust contract tests read the TS source and
  pin both; the exit sweep (`sweep_print_preview`) removes what the TS
  side writes.
- The Rust side of the typeset PDF lives in `commands/typst/`
  (`world.rs` — World + font runtime + clock, `fonts.rs` — the SVG/Typst
  font-family resolution engine whose `GENERIC_CANDIDATES` are pinned to
  `src/lib/export/svg-fonts.ts`, `compile.rs` — the compile core +
  command). The system-font scan is shared once per process
  (`src-tauri/src/fonts.rs`) between the Typst book and the usvg
  rasterizer (`commands/svg.rs`).

## Export-Only Document Directives (`export: skip`)

The `export` document-directive namespace controls what leaves the document
as output (HTML, PDF/print, ODT, DOCX) — never what is on screen:

```
<!-- export: skip -->
…blocks omitted from exports and print…
<!-- export: !skip -->
```

- **Syntax and semantics** match the extension directives (`<!-- math:
fontsize=1.5 -->`): the same `namespace: attrs` grammar, the same
  "rest of the document or until another directive changes it" scoping.
  The namespace is catch-all on purpose — `skip` has no per-format meaning,
  and future per-export settings join the schema in
  `src/lib/extensions/export-directive.ts` as new keys (e.g. `pdf.pagebreak`)
  without breaking `export: skip`.
- **Filter** — `src/lib/export/skip.ts` `filterExportSkipped(tokens, env)`
  drops skipped blocks from a parsed stream, keeping paired tokens balanced
  (a directive inside e.g. a blockquote never leaves a dangling open; a
  close survives iff its open did).
- **Remap contract** — directive state (`env.directives`) and the math
  renderers' `meta._parentStreamIndex` annotations are keyed on stream
  positions, and filtering shifts them. `filterExportSkipped` re-anchors
  both onto the filtered stream (snapshots on dropped tokens move forward
  to the next kept token) so every kept block sees the same directive state
  as in the unfiltered stream. Never filter a stream without it.
- **Hook** — `renderMarkdown(content, filePath, { forExport: true })`
  filters tokens before pre-render and renders the HTML from the filtered
  stream. The export and print entry points in `src/routes/+page.svelte`
  (`handleExport`, `handlePrintBody`) pass the flag; the Viewer never does —
  skipped blocks stay visible in the app. The test harnesses
  (`__tests__/odt-harness.ts`, `__tests__/docx-harness.ts`) build their
  export context through the same filter, so exporter tests exercise the
  production path.
- **Tests** — `__tests__/export-skip.test.ts` covers the filter's stream
  surgery, the `forExport` render contract, and one regression per exporter
  family (HTML, ODT, DOCX, Typst/PDF).

## Warnings & the latest-warnings log

Non-fatal export/print warnings and failed operations (print/export
failures, file open/read/save failures, files not found at startup)
surface as a toast **and** land in the "latest warnings" log. No modal
ever interrupt the print flow. File I/O failure toasts name the file in
their detail line.

**Scope rule**: an entry is recorded when an attempted document operation
fails on a specific file — open/read/save, print/export. Everything else
toasts and expires: pre-flight rejections (a read-only Save-As target,
nothing attempted), app-level and peripheral failures (quit, clipboard,
containing folder, tab transfer), and the open dialog itself failing
before any file is named.

The log is **app-wide state with one owner**: Rust
(`commands/warnings.rs`, persisted in its own `warnings.json` — data, not
settings; pruned to 24 h and 50 entries, newest first; entry ids and
timestamps assigned in Rust). Every mutation — record, the per-row
dismiss, "Clear" — saves and broadcasts a `warnings-changed` snapshot
(`{rev, entries}`) to **all** windows, the mutating one included, and
`stores/warnings-log.svelte.ts` only mirrors those snapshots (it never
computes or owns entries; a snapshot older than the applied `rev` is
dropped so an IPC race cannot resurrect state). Windows opened later
(`Copy to Window`) fetch `list_warnings` at init. So every window always
shows the same live log, dismiss/Clear take effect everywhere at once,
and entries survive a restart until they age out — `panelOpen` is the
only window-local part.

The ⚠ indicator in the main toolbar (`Layout/WarningsIndicator.svelte`,
left of the update-ready, Settings and About icons, hidden while empty, count badge)
opens the entry list (datetime · file · action · preview); a row opens
the shared `WarningDialog` with the entry's context header — the dialog
doubles as the log's detail view. A row's dismiss button drops just that
entry; "Clear" empties the log. The CommandPalette's "Latest Warnings"
command (`view.warnings`) opens the same panel.

## DOCX Export Contract

`src/lib/export/docx/` + `exporters/docx.ts` produce OOXML (ECMA-376
Transitional) hand-built and packaged with JSZip. Full design: EXPORT-PLAN
Part 8. **Before changing any emitted markup, read its "DOCX Compatibility
Contract" (8.3)** — each rule exists because a real viewer breaks otherwise.
The load-bearing ones:

- **Element order is schema-enforced** (e.g. `w:rPr`: rStyle, rFonts, b, i,
  strike, color, sz, highlight, u, shd, vertAlign). Build properties through
  the ordered builders in `runs.ts`/`styles.ts`, never string concatenation.
- **DXA table widths only** (`w:tblW`/`w:gridCol`/`w:tcW` summing exactly to
  the content width — `columnTwips()`), `w:tblLayout fixed`. PERCENTAGE
  widths break in Google Docs. Column proportions come from the shared
  `src/lib/export/table-widths.ts` (css-tables-3 auto model — the same
  widths the PDF gets; see the Typst guide's "Tables" section), and
  `w:tblCellMar` is emitted explicitly (108 twips left/right) so every
  viewer lays the grid out exactly as measured.
- **Shading is `w:val="clear"`** + `w:fill` — `solid` renders black in some
  viewers. List markers come from `numbering.xml`, never literal glyphs.
- **Code runs name a font every viewer resolves** — `Code`/`CodeBlock` use
  `Courier New` (`CODE_FONT` in `docx/styles.ts`), and `CodeBlock` pins its
  line height (`w:line="240" w:lineRule="atLeast"` = 12pt for the 10pt code
  font) instead of `auto`. An unresolvable font name is not a soft
  fallback: LibreOffice substitutes an _arbitrary_ installed font
  (observed: Lohit Telugu — its zero-advance `U+0060` merged a ``` fence
  into one backtick, and its 1.83em metrics inflated the `auto` line
  height to ~1.7×). Don't "fix" this with `fontTable` `w:altName` —
  LibreOffice ignores it — and note only _metric-compatible_ fontconfig
  aliases resolve (Calibri→Carlito, Courier New→Liberation Mono); generic
  ones (Consolas→monospace) fall into the arbitrary substitute. Same
  reason `auto` is banned on code paragraphs: line height must not depend
  on which font the viewer ends up with. Regression: "styles code with a
  cross-viewer font and pinned line spacing" in `docx.test.ts`.
- **Adjacent tables need a paragraph between them** — Word merges
  consecutive `<w:tbl>` siblings that have no intervening paragraph, which
  combines their grids and scrambles widths (two consecutive `:::` layout
  grids are the common case). `renderTokens` inserts `<w:p/>` between any
  two adjacent table blocks before joining. ODT tables are separate elements
  and do not need this separator.
- **Inline drawings only** (`wp:inline`); images PNG/JPEG/GIF. SVG is
  PNG-only by default (`docx.vectorSvg` off, the safe default); its opt-in
  vector mode embeds `asvg:svgBlip` **with a mandatory PNG fallback blip**
  (the `|png` cache-key suffix in `media.ts` keeps that pairing from
  evicting the vector part — see `docx-svg.test.ts`).
- **Math**: OMML (`docx/omml.ts`, KaTeX MathML → OMML) or PNG per
  `docx.rasterizeMath`; converter gaps degrade to escaped TeX + warning —
  never a silent mode switch. OMML runs always carry `m:sty` (a run without
  it renders italic in Word).
  - **Display large operators are `m:nary`.** Root `<math display="block">`
    only: display large operators (`∑`, `∫`, `∏`, `⋃`, …) map to `m:nary`
    with `m:chr`, `m:limLoc`, always-present `m:sub`/`m:sup` (empty + hide
    flag when absent), and the following siblings as `m:e`. Under/over
    scripts map to `undOvr`; side scripts map to `subSup` (preserving
    `\limits` / `\nolimits`). Inline math and `largeop="false"` (`\smallint`)
    stay non-nary.
  - **Delimiters grow.** `m:d` / `m:dPr` includes `<m:grow m:val="1"/>` after
    `m:endChr` so fences grow around fractions and matrices.
  - **Mid-paragraph `$$…$$`** is a `math_block` child of an inline token and
    is rendered inline (see Native Formula MathML).

  Two rules keep raster math looking like the ODT export (both born from an
  ODT/DOCX A-B comparison):
  - **Size calibration:** `mathTargetFontSize = bodyPt × 4/3 ÷ 1.21`
    (KaTeX's 1.21em factor) — `12` for the 11pt body. The bitmap is
    supersampled and never affected by this; only the frame size is.
  - **Vertical placement:** an inline drawing sits with its bottom edge on
    the baseline, while the ODT `Formula` graphic style line-centers the
    frame. `media.ts` reproduces that with a `w:position` run shift
    (`inlineMathShiftPx` in `dimensions.ts`, `LINE_CENTER_ABOVE_BASELINE_PX`
    is the tunable) plus `trimToInk` on the raster so viewers that ignore
    character position fall back to a natural baseline placement. Inline
    math only — display math, images, and OMML are unshifted.

- **No `\n` inside `w:t`**; text is escaped and control-stripped
  (`docx/utils.ts`). Part/relationship/media names are ASCII-generated.
- **Integrity invariants are tested** (`docx.test.ts`): every `r:id`
  resolves, every media part exists, every `w:pStyle`/`w:numId`/
  `w:footnoteReference` resolves, all XML parts are well-formed. Keep those
  tests green — they are what keeps Word from showing its repair prompt.

**Schema QA gate (not in `npm run test`):** validate exported fixtures with
the bundled ISO/IEC 29500-4 schemas before release (TEST-PLAN S7 note):
`python3 testing/tools/docx-validate/validate.py file.docx` — zero
errors. (This gate caught a valueless `w:auto` attribute in the frontmatter
table during development.)

DOCX always exports in the neutral/printer-friendly style (like ODT) —
`themeCapable: true` only drives the options dialog.

## History: the webview print stack (retired)

Until Phase 2 of the Typst PDF migration (2026-12), PDF output was the
webview print stack: a `.print-content` clone of the viewer scaled to the
paper via CSS `zoom`, driven through the system print dialog
(`window.print()` / `print_webview`) or the macOS < 15 `create_pdf`
capture, with `math-fit.ts` shrinking wide display math for print media
and a Mermaid/SMILES "print" variant swapping foreignObject labels for
text. It retired because it could not produce a full-bleed theme
background on Linux (white margin ring), defaulted to US Letter instead
of A4, and carried engine quirks per platform.

What replaced it: the typeset PDF exporter (see
[Typst Export](typst-export.md)) plus the Print button's
generate-and-open flow (`export/print-preview.ts`). The measurement
contract survives unchanged: every export runs inside `withNominalZoom`
so the on-screen zoom never leaks into output. Old commit messages and
TEST-PLAN history referring to `pdf.ts`, `pdf-mode.ts`, `print.rs`,
`buildPrintContainer` or `.print-content` describe the retired stack.
