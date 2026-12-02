# raster-bench results — Phase 0 + spike #2 + Phase 2 acceptance

Run: 2026-12-02, Linux x86_64, `katex@0.16.47`, `html2canvas-pro@2.5.2`.
Full JSON: `/tmp/opencode/raster-bench-webkit.json` (WebKitGTK),
`/tmp/opencode/raster-bench-chrome.json` (Chrome).

Engines: WebKitGTK 60.5 (`raster-bench.py` — the app's Linux webview
engine) and HeadlessChrome 158 (`raster-bench-chrome.mjs`).
Corpus: 20 formulas (`corpus.ts`), profile `resolution: 2,
targetFontSize: 13, matchDomInk: true, layoutWidthPx: 718` (the Typst math
export path). "Padded" = same corpus after adding 300 prose rows + 6
diagram-sized inline SVGs to the document.

## Phase 0 — stage means per formula (ms)

| stage           | WebKit small | WebKit padded | Blink small | Blink padded |
| --------------- | -----------: | ------------: | ----------: | -----------: |
| katexRender     |         1.4  |          0.7  |        1.1  |         0.5  |
| html2canvasLoad |         1.8  |          0.1  |        2.0  |         0.7  |
| fontWait        |         3.9  |          9.1  |        2.5  |         1.1  |
| rafSettle (2×)  |       183.7  |        139.6  |       28.5  |        21.8  |
| measure         |         0.7  |          0.7  |        0.9  |         0.6  |
| **html2canvas** |       104.6  |       **422.9** |      91.9  |   **388.9**  |
| scans           |        42.1  |         25.4  |        8.3  |         8.4  |
| encode          |        32.5  |         51.9  |       14.4  |        12.0  |
| total           |       371.3  |        650.7  |      150.0  |       434.0  |
| **corpus (20)** |   **7.8 s**  |     **13.0 s** |    **3.1 s** |     **8.7 s** |

Reading:

- **The document clone dominates in big documents.** html2canvas grew
  ~4× (92→389 ms Blink, 105→423 ms WebKit) from a modestly padded
  document — and it is paid **per formula**. This is exactly what Phase 2
  (N→1 clones) and Phase 4 (sandbox clone) target.
- **The two rAF settles are the biggest constant cost** (28 ms Blink,
  ~184 ms WebKitGTK — the offscreen window throttles animation frames
  harder than Blink). Phase 1 (one settle per batch) removes most of it.
- Scans (Phase 3) and encode are secondary but real (8–42 ms / 12–52 ms).
- `katexRender`, `measure`, `other` are negligible; the font wait is
  already cheap after the first render (steady state ~1–9 ms).

## SVG rasterization (`rasterizeSvg`, scale 2)

WebKitGTK: mean 35.7 ms/call; Blink: mean 10.3 ms/call (both the
WebView `Image`+canvas fallback path — no Tauri/resvg invoke in these
runs; the app's Linux resvg path will differ but is not slower in
practice). For a 20-SVG document that is ~0.2–0.7 s — real, but an order
of magnitude below the math path. Phase 6 stays last: the cache + IPC
payload fixes are cheap and safe; the batch command is likely not needed.

## Spike #2 — batch slicing equality (the go/no-go)

Per formula, RGBA diff of cropped bitmaps (scale 2), three reads:

| read | meaning                               | WebKitGTK | Blink |
| ---- | ------------------------------------- | --------- | ----- |
| A↔C  | mirror reproduces production pipeline | identical | identical |
| **C↔B** | solo capture vs batch-sliced       | **identical** | **identical** |
| A↔B  | production vs batch end-to-end        | identical | identical |

- `batchTranslationIdentical: true` on both engines — 0 differing pixels,
  0 max channel delta across all 20 formulas.
- Fractional probe (same capture at 0 px vs 0.5 px offset): identical on
  both engines — text rasterization is sub-pixel-position-stable here.

**Verdict: Scenario A.** Phase 2 (batched capture + integer-offset
slicing) can proceed under the **bit-identical** bar — no fixture churn
needed. Keep batch row offsets integral anyway (free), and re-run this
spike on Windows (WebView2) and macOS (WKWebView) before landing
Phase 2 — pixel results are engine-specific, and the harness makes that a
one-command check per platform.

## Phase 2 acceptance — batch vs single (production API)

`renderMathToPngBatch` (one html2canvas clone for the whole corpus,
integer-offset slicing, per-formula `counter-reset`) against sequential
`renderMathToPng`, Typst export profile (`resolution: 2,
targetFontSize: 13, matchDomInk: true, layoutWidthPx: 718`):

| | WebKitGTK | Blink |
| --- | --- | --- |
| RGBA identity (20 formulas) | identical | identical |
| corpus wall time | **5557 → 1791 ms (3.1×)** | **2698 → 639 ms (4.2×)** |

0 differing pixels, 0 max channel delta, 0 dimension mismatches on both
engines. The remaining batch cost is per-formula work (measurement, slice
crops, PNG encodes) — Phases 3 and 5 targets.

## Phase 3 acceptance — merged alpha pass vs legacy crops

Since Phase 3, the pipeline's content check + crop/trim/horizontal passes
+ ink scan run as one `getImageData` sweep (`analyzeCapture`) with one
bitmap copy. The **A↔C spike read doubles as its tripwire**: A now runs
the merged pass while C still chains the legacy `cropTransparentBounds` /
`trimVerticalToInk` helpers over the same raw capture.

| read (20 formulas) | WebKitGTK | Blink |
| --- | --- | --- |
| A↔C (merged vs legacy crops) | identical | identical |
| C↔B / A↔B (batch slicing) | identical | identical |

0 differing pixels on both engines. jsdom tests pin the boundary
equivalence on synthetic matrices (`math-render.test.ts` "reproduces the
legacy crop boundaries exactly"), including the per-stage background
resampling the legacy helpers did.

## Phase 4 acceptance — raster sandbox (verdict: keep the body host)

The hidden same-origin iframe sandbox (`ensureCaptureEnvironment`) was
implemented and measured. Verdict per the plan's gate — **off by default**:

- **Mechanically sound**: html2canvas paints iframe targets correctly on
  WebKitGTK and Blink; per-document font loading works; the probe-capture
  self-test gates adoption with a body-host fallback.
- **Not bit-identical**: 3 of 20 corpus formulas (inline-ce,
  display-overbrace, display-underbrace — the extensible-glyph families)
  produced captures whose **transparent crop margins** differed by up to
  5 CSS px between sandbox and body host. The painted ink is
  pixel-identical (same alpha bounding box: rows 72–153, cols 446–753 in
  the 2× bitmaps) and the live layout is identical (per-element rect diff
  is empty), so the drift comes from html2canvas's clone/paint pipeline
  positioning content slightly differently across document contexts.
- **Found and fixed on the way** (kept — the sandbox must have it):
  re-assigning a stylesheet's `text` re-creates its `@font-face`
  registrations as fresh `FontFace` objects with their loaded state
  reset, which silently defeats the font-load memo and makes captures
  race the font swap (that produced the earlier delta-255 glyph
  differences: unloaded `KaTeX_Size1–4` faces painting fallback glyphs).
  The stylesheet refresh now writes only on change and invalidates the
  font memo when it does.
- Measured win while active (Chrome, 20-formula corpus): per-formula
  `html2canvas` cost became constant (~74 ms) regardless of document
  padding — the Phase 0 clone growth (~4×) is real and the sandbox does
  remove it. Phase 5 (the cross-export cache) is the bit-identical way to
  get most of the same ground for the single-path callers.

## Phase 5 acceptance — cross-export cache

A session-level LRU keyed on the formula, its options AND a
capture-environment fingerprint (page zoom, devicePixelRatio, and a hash
of the document's stylesheet text). Second pass over the 20-formula
corpus (Typst profile):

| | WebKitGTK | Blink |
| --- | --- | --- |
| first pass → second pass | 2802 → 29 ms (**97×**) | 2717 → 38 ms (**72×**) |
| hit bytes vs fresh render | identical | identical |

The fingerprint keys drift **out** instead of serving it: a stylesheet
change (theme switch) or DPR change produces a different key (pinned in
`math-render.test.ts` "keys the cache on the capture environment"). One
bug found while building it: the capture host's own injected `<style>`
lives in `document.styleSheets` and flipped the fingerprint between
lookup and store — capture-host styles are now excluded from the
fingerprint.

## Phase 6 — SVG rasterization (cache + IPC payload)

- **Cache/dedupe** (`svg-rasterize.ts`): session LRU keyed on the SVG
  content hash + dimensions + scale. No environment fingerprint needed —
  both raster paths work at explicit target sizes, SVG-as-image is
  isolated from the app (zoom/theme/DPR cannot affect it), and resvg is
  deterministic. Hits are ~0 ms vs 7–9 ms (Blink) / 25–41 ms (WebKitGTK)
  per cold call.
- **IPC payload**: `rasterize_svg` now returns **base64** PNG bytes
  instead of a JSON array of byte values (~3.4× the PNG in text with an
  array parse of one element per byte). Frontend decodes with
  `base64ToBytes`.
- **`rasterize_svg_batch` skipped** per the plan's gate: with the cache
  removing repeats and the payload fix removing the per-call parse cost,
  what remains is one IPC round trip per unique diagram — tens of ms per
  diagram-heavy document, not the waiting-time class the plan targets.

## Reproduce

```bash
npm run dev &
python3 testing/tools/raster-bench/raster-bench.py     # WebKitGTK
node testing/tools/raster-bench/raster-bench-chrome.mjs # Blink
```
