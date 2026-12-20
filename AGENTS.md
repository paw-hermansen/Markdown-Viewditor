# Project Agents Guide

## Project Overview

**Markdown Viewditor** - A multi-document markdown viewer and editor with
**live preview** (every open file is a tab) built with:

- **Backend**: Rust (Tauri v2)
- **Frontend**: Svelte 5 + SvelteKit
- **Platforms**: Linux, macOS, Windows (desktop only — Android/iOS are not
  release targets; touch screens on desktop are)

## Key Commands

```bash
# Development
npm install
npm run dev                    # or: npm run tauri dev

# Build
npm run build                  # or: npm run tauri build

# Tests
npm test                       # vitest (frontend suites)
cargo test                     # src-tauri suites
npm run test:review            # review runner: export matrix + walkthrough
                               # gates + human review sheet (testing/tools/review-runner)

# Lint & Typecheck
npm run lint
npm run check
cargo clippy
```

## Detailed Guides

The full contracts and conventions live in linked guides. Read the relevant
guide before touching that area — especially the rendering/export contracts,
which pin engine-internal workarounds with dedicated regression tests.

| Guide                                                        | Contents                                                                                                                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Conventions & Core Patterns](.agents/guides/patterns.md)    | Svelte/Rust/CSS conventions, Tauri entry point, Svelte 5 patterns, IPC, live preview, document/tab model, markdown syntax levels, CodeMirror lint, common mistakes |
| [Diagram Color Contracts](.agents/guides/diagram-colors.md)  | Universal color model: seeds, quiet/tinted voices, the 14 fixed themes, fill/mark bands, the five scale roles, custom-theme hooks, export matrix                   |
| [Math & Mermaid Contracts](.agents/guides/math-mermaid.md)   | KaTeX + Mermaid engine contracts: zoom fixes, label measurement/conversion, edge widths, gantt width, upgrade checklist                                            |
| [Vega-Lite Contracts](.agents/guides/vega-lite.md)           | Vega-Lite fence contracts: interpreter/CSP, theme adapter, image inlining, label math, export SVG rules, upgrade tripwires                                         |
| [Zoom, Theme & UI Behavior](.agents/guides/zoom-theme-ui.md) | App zoom (webview page zoom), theme background, theme/Mermaid cache keys, render busy overlay                                                                      |
| [Export & Print](.agents/guides/export-print.md)             | Exporter registry, standalone HTML, raster-capture and DOCX contracts (the print stack's history note)                                                             |
| [Typeset PDF (Typst)](.agents/guides/typst-export.md)        | Typst export engine contract: string-literal text, font resolution, math/diagram sizing, theme sampling, determinism, version pin                                  |
| [Review Runner](testing/tools/review-runner/README.md)       | The automated half of the manual test plan: export-matrix runner, artifact gates, theme/structure/layout checks, human review sheet                                |
| [Test Automation](.agents/guides/test-automation.md)         | Test types, cadence and platforms, coverage map, deep-suite jobs, baseline/manual-plan mechanics, what stays manual                                                |
| [Versioning & Releases](.agents/guides/release.md)           | Release pipeline (GitHub Actions), Microsoft Store / MSIX distribution                                                                                             |
| [Releasing](RELEASING.md)                                    | Release at a glance: the workflow chain, what each produces, the release-gate checks, and the manual test pass                                                     |

## Resources

- Tauri: https://v2.tauri.app
- Svelte: https://svelte.dev
- SvelteKit: https://kit.svelte.dev

## Plans

Design and implementation plans live in `.opencode/plans/`:

- `extension-system.md` — Extension architecture (lazy-loading, fence attributes, KaTeX refactor, mermaid, ABC, SMILES)
- `smiles-extension.md` — SMILES molecular structures extension (smiles-drawer, scale/align/theme options, ODT export)
- `layout-extension.md` — Layout blocks (`:::` containers with `|||` cells: grids, 3-tier options, all exports)
- `EXPORT-PLAN.md` — Export pipeline design
- `PLAN-SEARCH.md` — Search implementation (shipped as app-wide find; see `.agents/guides/patterns.md`)
