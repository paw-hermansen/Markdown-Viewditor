# Review runner

The automated half of [`testing/TEST-PLAN.md`](../../TEST-PLAN.md): it runs
the app's **own** render + export pipeline headlessly across the S7 export
matrix and the S1/S2/S2b walkthrough fixtures, gates each artifact
mechanically, and produces a **human review sheet** for everything that
still wants an eye.

A human's manual pass shrinks from driving dialogs to flipping through
rendered pages: the runner opens documents, sets themes, exports every
format × option combination, converts the results to page images (ODT/DOCX
via LibreOffice, PDFs via poppler) and writes one `review.html` per run.

## Usage

```bash
npm install
npx playwright install chromium     # one-time browser install
npx playwright install webkit       # for the second-engine pass
bash testing/tools/review-runner/setup-webkit-libs.sh   # webkit only; rootless fix for missing libs
python3 -m pip install defusedxml lxml   # DOCX schema gate (8.13)

npm run test:review                 # full matrix + checks + review sheet
node testing/tools/review-runner/run.mjs --list          # matrix ids
node testing/tools/review-runner/run.mjs --only 7.4,7.12 # id / TEST-PLAN row filter
node testing/tools/review-runner/run.mjs --checks-only   # no exports (fast)
node testing/tools/review-runner/run.mjs --browsers chromium,webkit  # second-engine pass
node testing/tools/review-runner/run.mjs --update-baseline  # accept these artifacts as the S0 baseline
```

Output lands in `testing/tools/review-runner/out/<run-id>/<engine>/`:

- `<entry-id>/<file>.<ext>` — the export artifacts (what the app writes)
- `<entry-id>/pages/*.png` — rendered pages for human review
- `renders/*.png` — walkthrough screenshots (TEST-PLAN S0)

plus `review.html`, `manifest.json` and `manual-plan.md` at the run root.
`out/latest.html` always points at the newest run's review sheet — the
stable path the TEST-PLAN quotes. Exit code 1 when any gate fails. The
run is ~30 exports + ~40 checks on this machine in a few minutes; use
`--only` to narrow.

## Baseline & the manual checklist

- **`baseline.json`** (committed) holds a normalized digest per matrix
  entry — timestamps and render-counter noise are excluded, so a digest
  change means real content changed. Entries whose digest moved are
  marked **changed** in `review.html`; the S0 review focuses on those
  plus a sample. `--update-baseline` accepts a run as the new baseline
  (do this from a reviewed run at release time).
- **`manual-plan.md`** (emitted with every run) is the release checklist:
  the round-robin full-pass platform (Linux → Windows → macOS over
  release tags), the always-core rows, the risk-scoped TEST-PLAN rows for
  code changed since the last release tag, and the changed artifacts.

## Engines (the second-engine pass)

The shipped webviews are **not Chromium on every platform**: Windows uses
WebView2 (Chromium), Linux WebKitGTK, macOS WKWebView (Safari's engine).
A Blink-only check can pass while the app's WebKit renders wrong — the
regression class `testing/tools/zoom-sweep` exists for. `--browsers` runs
the checks (and, under webkit, the matrix entries flagged `webkit: true`
in `matrix.mjs` — the measurement-sensitive ones) a second time under
**Playwright's WebKit**:

- **Hard cross-engine gate** (`checks.mjs` → `crossEngineCompare`): every
  check shared by both engines must reach the same verdict, and the
  structural probe counts must be equal. Divergences listed in
  `ENGINE_KNOWN` (with a reason — the calibration list) are reported as
  informational deltas; anything unrecorded fails.
- **No byte-comparison across engines** — font rasterization legitimately
  differs. The zoom-leak byte-compare runs *within* each engine.
- Chromium artifacts are the human review copy (contact sheets are
  produced once, for the first engine); webkit artifacts are divergence
  reference.

**Honest limits:** Playwright's WebKit is the Safari engine *family*, not
the app's WebKitGTK/WKWebView builds. It will not reproduce macOS-12
old-WebKit quirks or wry's `set_zoom_level` behavior — those stay with
`zoom-sweep` (real WebKitGTK) and TEST-PLAN's 5.5. The pass narrows, not
replaces, the real-webview glance.

CI: the per-PR job runs Chromium gates only (`ci.yml`); the full tier —
cross-OS review runs, dual engine, platform cargo, coverage, audits —
runs in the **Full Test Suite** workflow
(`.github/workflows/full-test-suite.yml`): weekly, on demand (dispatch it with
a branch selected to test a PR), and as the release gate on `release/v*`
PRs (`release-gate.yml`).

## What is asserted vs what stays human

Gates (mechanical, no human needed):

- **Package integrity** — zip parts, DOCX schema gate (8.13,
  `validate.py`), rel/media resolution facts.
- **Options take effect** — raster math as PNG vs native equations,
  frontmatter card on/off, diagram-themes toggle, the resolution ladder.
- **The two old webview-print defects** — A4 page size, selectable text.
- **Zoom does not leak** (TEST-PLAN 7.2) — the same export at "screen
  zoom" 1 and 2 must be byte-identical (pinned compile clock; zip
  containers compare part by part so entry mtimes and `docProps`
  timestamps don't false-fail). External images are stubbed with fixed
  bytes during the run — TEST-PLAN 1.9's remote photo returns a different
  photo per fetch and would make the comparison flaky; the varying-photo
  behavior stays a manual row.
- **A cancelled save dialog writes nothing** (7.1).
- **Structure** (walkthroughs) — expected elements present, exactly the
  intentional error blocks, no literal `$` inside KaTeX, the one
  intentional broken image.
- **Theme contracts** (2.8–2.12) — pinned themes byte-identical across
  app-theme switches, `config.theme` pins winning the directive chain,
  quiet less colorful than tinted, fixed themes sharing the
  `categoryFill` palette across Mermaid and Vega-Lite, `theme=light` ≡
  `theme=paper`, label ink clearing 4.5:1 on the painted page.
- **Layout geometry** (2b.2) — uniform row heights, coinciding edges,
  borders never doubled.

Human (the review sheet is the pass):

- Does each page *look* like its fixture says? (S1.7 / S2.2 / S2.6)
- Aesthetic quality of exports: theme chrome, fonts, spacing (7.12f).
- Per-viewer behavior: Word / Google Docs, the native print dialog
  lifecycle (7.7b–f), real printing (7.8), touch feel (4.9), macOS 12
  WebKit quirks (5.5). Those remain manual scenarios in TEST-PLAN.md.

## How it works (and why the artifacts are the real thing)

The runner drives the Playwright harness in
[`scripts/docs-export/`](../../../scripts/docs-export/) — the same one
`npm run docs:build` uses. `window.exportDoc` runs the production
`renderMarkdown({forExport:true})` → `runExporter` path with only the
Tauri IPC seams replaced (save dialog, file writes, `compile_typst_pdf`,
`rasterize_svg`). PDFs are compiled by
`src-tauri/examples/compile-typst`, which calls the same
`compile_typst_to_bytes_at` / `rasterize_svg_sync` cores as the app — no
parallel implementation anywhere.

Requirements: Node + `npm install`, Playwright's chromium, a Rust
toolchain (the compile CLI is built automatically). Optional: LibreOffice
(`soffice`) for ODT/DOCX contact sheets, poppler (`pdftoppm`, `pdfinfo`,
`pdftotext`) for PDF page images and PDF gates, `python3` for the DOCX
schema gate. Missing optional tools degrade the run with a note — the
gates that need them are skipped, not silently passed.

## Keeping it honest

- The matrix in `matrix.mjs` cites TEST-PLAN row numbers (`plan` fields).
  Automated rows live in TEST-PLAN.md's "Rows moved to the review runner"
  table — those IDs are the contract map. When a scenario changes, update
  its entry here in the same commit.
- `checks.mjs` expectations live next to the fixtures they describe
  (error-block counts, minimum element counts). Fixture edits that change
  those numbers should update the table — deliberately, so a fixture
  silently losing an example is a failing gate.
- Never assert on pixel output (font rendering differs per machine);
  assert structure, geometry and color relationships, and leave the
  pictures to the human.
