# raster-bench — Phase 0 measurement + spike #2 (raster path optimization)

Diagnostic harness for `.opencode/plans/raster-path-optimization.md`. It
measures where math-PNG rasterization time goes (`renderMathToPng` stage
timings) and answers spike #2: does batched capture + slicing reproduce
single-capture pixels bit-identically?

Not part of the app build — everything here is throwaway diagnostic code
that imports app modules (`$lib/export/math-render`, `$lib/export/svg-rasterize`)
through the dev server.

## Requirements

- A **real** browser/webview (jsdom cannot rasterize glyphs or lay out KaTeX).
- `npm run dev` running in the repo root.
- For the WebKitGTK driver: `gir1.2-webkit2-4.1` + `python3-gi` (same engine
  stack as the app's wry webview on Linux — prefer it for spike #2, whose
  pixel results are engine-specific). Use `xvfb-run -a` when headless.

## Usage

```bash
npm run dev &   # in the repo root

# WebKitGTK (app's Linux engine) — summary on stdout,
# full JSON to /tmp/opencode/raster-bench-webkit.json
python3 testing/tools/raster-bench/raster-bench.py

# headless Chrome fallback (Blink; no deps, Node >= 22)
node testing/tools/raster-bench/raster-bench-chrome.mjs
```

Both drivers load the app page (`http://localhost:5173/`) and start the
harness with `import('/testing/tools/raster-bench/bench.ts')` — running
inside the app document is deliberate (it is what the export pipeline
clones). To run by hand, open the app in any browser on the dev server and
evaluate the same import in the devtools console; the result JSON appears in
the on-page panel and in `window.__RASTER_BENCH__` once
`window.__RASTER_BENCH_DONE__` is true.

## Reading the output

- **Phase 0 stage table** — per-formula ms split: `katexRender`,
  `html2canvasLoad` (one-time chunk import; ~0 in steady state),
  `fontWait`, `rafSettle`, `measure`, `html2canvas` (whole-document clone +
  layout + paint — the suspected dominant cost), `scans` (the
  `getImageData` passes), `encode`, `other`, `total`. `DOM=small` vs
  `DOM=padded` (300 prose rows + 6 diagram-sized SVGs) shows the
  document-clone share: the wall-time delta between the two is what
  Phase 2 (batching) and Phase 4 (sandbox) target.
- **SVG raster** — per-call ms for `rasterizeSvg` on three representative
  SVGs, plus which engine path ran (resvg invoke vs WebView fallback).
- **Spike #2** — per formula, three RGBA diffs:
  - `ac` — production pipeline vs mirrored solo geometry. Must be
    identical: a diff means the mirror in `spike-batch.ts` drifted from
    `math-render.ts` and C↔B cannot be trusted.
  - `cb` — solo vs batch-sliced. **The go/no-go for Phase 2.**
    `batchTranslationIdentical: true` means batching holds the
    bit-identical bar.
  - `ab` — production vs batch-sliced (what Phase 2 would ship end to end).
  - **fractional probe** — the same capture at 0 px vs 0.5 px offset. If
    pixels differ, antialiasing is sub-pixel-position-sensitive and batch
    offsets must stay integral (they are, by construction).

## Maintenance

`spike-batch.ts` mirrors constants and geometry from
`src/lib/export/math-render.ts` (`BUFFER_PX`, `HORIZONTAL_BUFFER_PX`, host
styles, wrapper template, capture geometry, crop sequence). If that file's
capture pipeline changes, re-check the `ac` read — it is the drift alarm.
