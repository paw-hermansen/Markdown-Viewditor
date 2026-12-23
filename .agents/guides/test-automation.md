# Test Automation

How Markdown Viewditor's tests are organized: what runs where, when, and
what stays human. The manual scenarios themselves live in
[`testing/TEST-PLAN.md`](../../testing/TEST-PLAN.md); this guide is the
map.

## Test types

| Type                          | Where                                                       | Scope                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Unit — pure logic             | `npm test` (vitest, node env)                               | markdown pipeline, KaTeX, Mermaid transforms, Vega-Lite, SMILES, layout, compatibility levels, formatter, find, themes/colors, stores |
| Component                     | `npm test` (jsdom + testing-library)                        | editor/keyboard/find, split/tabs/status bar, dialogs, palette, toolbar                                                                |
| Accessibility                 | vitest-axe inside component suites                          | axe scans of components and dialogs                                                                                                   |
| Policy                        | `npm test`                                                  | license coverage, cargo-lock dedupe, option-settings completeness, exporter registry contracts                                        |
| Lint / types                  | `npm run lint`, `npm run check`, `cargo clippy -D warnings` | formatting, ESLint, svelte-check, Clippy                                                                                              |
| Integration — export pipeline | review runner (`npm run test:review`)                       | real exporters + the real Rust Typst/raster cores; artifact gates, structure/theme/layout checks                                      |
| Integration — Rust            | `cargo test`                                                | file I/O (encoding, read-only, backups), Typst compile (A4, fonts, determinism), SVG raster, warnings log                             |
| Platform                      | full test suite + `platform-cargo.yml`                      | the cfg-gated Rust and per-OS fonts/raster paths on Windows, macOS, Linux ARM                                                         |
| Manual                        | TEST-PLAN.md                                                | aesthetics, native dialogs, per-viewer behavior                                                                                       |

## When and where

| Tier              | Trigger                                                                        | Runs                                                                                  | Platforms                |
| ----------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------ |
| Per PR            | every PR                                                                       | lint, check, vitest, cargo clippy+test, review runner (`--checks-only` + key exports) | Linux x64                |
| Per PR — platform | PRs touching `src-tauri/**`                                                    | cargo clippy+test                                                                     | Windows x64, macOS arm64 |
| Full suite        | weekly (Mon 03:00 UTC), the release gate, or **manual dispatch on any branch** | everything below the per-PR tier                                                      | see below                |
| Release gate      | `release/v*` PR (before any tag exists)                                        | the full test suite                                                                   | all                      |
| Manual            | per release per TEST-PLAN; full pass on the rotating platform                  | risk-scoped rows + always-core                                                        | see TEST-PLAN            |

Full test suite jobs (`.github/workflows/full-test-suite.yml`):

| Job              | What                                                             | Platforms                                                                                                             |
| ---------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `review`         | full export matrix + contact sheets; dual engine; PDF font gates | Linux x64 (chromium+webkit, contact sheets), Linux arm64, Windows x64/arm64 (chromium), macOS arm64 (webkit+chromium) |
| `zoom-sweep`     | Mermaid zoom geometry sweep on real WebKitGTK                    | Linux x64                                                                                                             |
| `bundle-size`    | deb build asserted against the budget in `release.md`            | Linux x64                                                                                                             |
| `font-degraded`  | PDF export without DejaVu fonts (TEST-PLAN 9.2)                  | Linux x64 container                                                                                                   |
| `cargo-platform` | cargo clippy+test where cfg-gated Rust runs                      | Windows x64/arm64, macOS, Linux arm64                                                                                 |
| `coverage`       | vitest v8 + cargo llvm-cov reports (report only)                 | Linux x64                                                                                                             |
| `audit`          | npm/cargo vulnerability scan (informational)                     | Linux x64                                                                                                             |
| `perf`           | raster-bench trend (informational)                               | Linux x64                                                                                                             |

## Review runner mechanics

`testing/tools/review-runner/` (its [README](../../testing/tools/review-runner/README.md)
covers the flags):

- `baseline.json` — committed digests of the last accepted artifacts.
  Entries whose digest moved are marked **changed** in `review.html`;
  `--update-baseline` accepts a run's artifacts as the new baseline.
- `manual-plan.md` — emitted with every run: the round-robin full-pass
  platform (Linux → Windows → macOS over release tags), the always-core
  rows, the risk-scoped rows for code changed since the last release tag,
  and the changed artifacts.
- `checks.mjs` → `crossEngineCompare` — the dual-engine agreement gate;
  recorded engine differences live in `ENGINE_KNOWN` with their reasons.
- PDF font gates (`gates.mjs`, text→font attribution via `pdftohtml`):
  no emoji/symbol font painting letters or digits (intentional symbol
  fallback — ☐/☑, theme markers — is legal), and code text painted by
  exactly one monospace family.

## Automated checks ↔ TEST-PLAN rows

Row ids from TEST-PLAN.md are the contract map the runner's
`matrix.mjs` `plan` fields cite:

| Row(s)                            | Covered by                                                                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1.7, 2.2–2.4, 2.6, 2b.1           | review-runner structure gates + `renders/*.png` screenshots                                                                              |
| 2.5, 2.7–2.12                     | review-runner theme/color contracts (`checks.mjs`)                                                                                       |
| 2b.2                              | review-runner layout-geometry gates                                                                                                      |
| 3.3, 3.6                          | `EditorKeyboard.test.ts`, `EditorFind.test.ts`, `FindBar.test.ts`                                                                        |
| 7.2–7.6, 7.9–7.16 (export halves) | review-runner export matrix + artifact gates (`gates.mjs`), incl. the DOCX schema gate, zoom-leak, cancel-writes-nothing, PDF font gates |
| 9.1 (fonts)                       | review-runner PDF font gates; 9.2 also `font-degraded`                                                                                   |

## Coverage map

| Area                                                                          | Manual  | Automated                                                                                                                                                  |
| ----------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Window, launch, CLI file arguments                                            | S1      | `page.test.ts` (missing-file toast)                                                                                                                        |
| Layout, split handle, view modes                                              | S1      | `AppLayout.test.ts`, `ViewToggle.test.ts`                                                                                                                  |
| Scroll sync                                                                   | S1, S2b | `scroll-sync.test.ts`                                                                                                                                      |
| Rendering: headings, footnotes, lists, tables, code, HTML, frontmatter, links | S0, S1  | `markdown*.test.ts`, `Viewer.test.ts`, review-runner structure gates                                                                                       |
| Images (all source variants)                                                  | S1      | `markdown.test.ts`, `image-src.test.ts`, `image-title.test.ts`                                                                                             |
| Layout blocks (`:::`, `                                                       |         |                                                                                                                                                            | `)  | S0, S2b, S5, S6 | `extensions/layout/*`, `cell-fallback.test.ts`, `export/__tests__/*-layout.test.ts`, review-runner geometry gates |
| Math & chemistry                                                              | S0, S2  | `markdown-math.test.ts`, `katex/*`                                                                                                                         |
| Mermaid                                                                       | S0, S2  | `mermaid/*`                                                                                                                                                |
| SMILES                                                                        | S0, S2  | `smiles/*`                                                                                                                                                 |
| Editor typing, status bar                                                     | S3      | `editor.test.ts`, `StatusBar.test.ts`                                                                                                                      |
| Toolbar & keyboard formatting                                                 | S3      | `editor-format.test.ts`, `EditorToolbar.test.ts`, `EditorKeyboard.test.ts`                                                                                 |
| Format Document / Current Paragraph                                           | S3      | `markdown-formatter.test.ts`, `Editor.test.ts`, `keyboard-matrix.test.ts`                                                                                  |
| Find / replace                                                                | —       | `EditorFind.test.ts`, `FindBar.test.ts`, `find.test.ts`                                                                                                    |
| File open/save, unsaved-changes dialogs, reload                               | S4      | `file.test.ts`, `confirm.test.ts`, `page.test.ts`, `file.rs`                                                                                               |
| External modification & deletion                                              | S4      | `file.test.ts` (verdicts, deletion, tab-switch race), `file.rs` (real mtime/size/read-only)                                                                |
| Tabs (open/switch/close/reorder, per-tab state, restore)                      | S4      | `TabBar.test.ts`, `tabs.test.ts`, `tab-labels.test.ts`                                                                                                     |
| Encoding (BOM/CRLF/Latin-1), read-only, backups                               | S4      | `cargo test` — `src-tauri/src/commands/file.rs`                                                                                                            |
| Zoom & scroll anchoring                                                       | S5      | `zoom.test.ts`, `zoom-scroll-anchor.test.ts`, `testing/tools/zoom-sweep`                                                                                   |
| Themes & custom themes                                                        | S5      | `themes.test.ts`, `user-themes.test.ts`                                                                                                                    |
| Theme/color contracts (pins, quiet/tinted, fixed themes, ink floor)           | S0      | review-runner `checks.mjs`                                                                                                                                 |
| Compatibility levels & lint warnings                                          | S6      | `markdown-levels.test.ts`, `Editor.test.ts`                                                                                                                |
| Export internals (HTML/Bundle/ODT/DOCX/PDF)                                   | S0      | `src/lib/export/__tests__/*`                                                                                                                               |
| Export matrix artifacts & gates                                               | S0      | review-runner `gates.mjs` (XSD, zoom-leak, cancel, fonts)                                                                                                  |
| Export confirm dialog & options                                               | S7      | `ExportConfirmDialog.test.ts`, `option-settings.test.ts`                                                                                                   |
| PDF output style & dark-ink warning                                           | S0, S7  | `output-style.test.ts`, `color.test.ts`, `typst-theme.test.ts`, `typst-exporter.test.ts`                                                                   |
| PDF header/footer furniture                                                   | S0, S7  | `typst-theme.test.ts`, `typst-exporter.test.ts`, `commands/typst/`                                                                                         |
| PDF theme chrome fidelity                                                     | S0      | `typst-theme.test.ts`, `typst.test.ts`, `commands/typst/`                                                                                                  |
| Latest-warnings log & ⚠ indicator                                             | S7      | `warnings-log.test.ts`, `WarningsIndicator.test.ts`, `warning-dialog.test.ts`, `WarningDialog.test.ts`, `file.test.ts` (file-error entries), `warnings.rs` |
| Command palette & About dialog                                                | S8      | `CommandPalette.test.ts`, `AboutDialog.test.ts`                                                                                                            |
| Quit & persistence                                                            | S8      | `settings.test.ts`                                                                                                                                         |
| PDF fonts & bundle size                                                       | S9      | review-runner font gates, `commands/typst/` (`embedded_fonts_are_registered`, `checkmark_fonts_cover_both_glyphs`), full-suite `bundle-size`               |
| Dependency dedupe                                                             | —       | `cargo-lock-dedup.test.ts`                                                                                                                                 |

## Not covered by automation (deliberately)

- Pixel/screenshot diffs — font rendering differs per machine; the gates
  assert structure, geometry and color relationships and humans review the
  rendered pages.
- Native dialog behavior (file/print dialogs, OS handlers) — no browser
  driver reaches them; TEST-PLAN keeps the manual rows.
- Real-app GUI automation (tauri-driver) — not adopted; the logic it would
  cover is unit-tested, and native dialogs stay manual regardless.

## Engine upgrades

After upgrading KaTeX, Mermaid or the webview stack:
`python3 testing/tools/zoom-sweep/mermaid-zoom-sweep.py` (Linux),
`npm run test:review`, and a careful look at TEST-PLAN S2 and 5.5.
