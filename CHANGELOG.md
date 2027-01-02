# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

- feat(highlight): added BNF, EBNF and ABNF (`bnf`, `ebnf`, `abnf`) fence languages using highlight.js's bundled grammars, with grammar-contract fixtures, review corpus samples and the Highlighted Languages reference updated.
- feat(viewer): block visuals now have a hover/tap “Download as PNG” chip — display math (including bare `\begin{align}` environments), Mermaid diagrams, Vega-Lite charts and SMILES structures (inline math excluded). Clicking it opens a small dialog with the export-shared resolution choices (`1×`–`4×`, default `2×`) and a transparent-background toggle; the default PNG follows the selected app theme including its background. Choices persist like export options (`image.rasterResolution`, `image.transparentBackground`), saving uses the native Save dialog (`<document>-<kind>.png`), and hover/focus/touch reveal matches the code-block Copy control. Source and resolved options are collected at render time, so exported HTML/print stay untouched; the docs pages for Math, Chemistry, Mermaid, Vega-Lite, SMILES and Layout describe the feature.
- feat(viewer): code blocks now have a floating top-right Copy chip — hidden at rest on mouse devices, revealed on hover or keyboard focus, always visible on touch-only devices, and tap-to-reveal on hybrid touch laptops. Copy takes the block's raw Markdown source body from the render tokens (never the highlighted/pretty-symbol DOM), reports success with a check/live announcement and failure with an error toast, and is Viewer-only (no button or marker in exports/print). The renderer's opt-in collection and the Viewer-only stylesheet keep export HTML untouched.
- fix(highlight): `{source}` fences such as `lean4 {source}` now opt out of Pretty symbols in the Viewer and HTML/HTML-bundle exports (and the find/replace projection), matching the DOCX/ODT/Typst exports; normal `lean4` fences still prettify.
- fix(export): `{source}` fences (`mermaid {source}`, `math {source}`, `vega-lite {source}`, `smiles {source}`) now render their source code, highlighted with the same mapped grammar as HTML, in DOCX, ODT and Typst PDF exports instead of diagrams/formulas; source-only fences also skip the Mermaid/Vega-Lite pre-render passes and never enter the Typst math warm-up. Ordinary fenced code with attributes now normalizes its highlight language to the fence language.
- fix(export): blank-line-separated code fences stay visually separate in DOCX and ODT — every code block is followed by an unshaded `CodeBlockGap` spacer paragraph matching the viewer's `pre { margin-bottom: 1em }` (spacing on the shaded code paragraph itself painted the gap with the block background), and fenced code inside list items is rendered by the DOCX/ODT list walkers.
- fix(highlight): pretty symbols now apply to rendered HTML, so HTML and HTML-bundle exports prettify Lean 4 code blocks exactly like the Viewer and PDF/DOCX/ODT (while `{source}` fences still show their source and comments/strings stay untouched).
- fix(export): Typst PDF no longer renders tofu squares for `ℕ ℤ ℚ ℝ ℂ` (and the rest of the pretty-symbol/operator set) on machines without a covering system font — a tiny ~11 KB `Viewditor Symbols` subset of DejaVu Sans Mono 2.37 (renamed, generated from the shared symbol glyph manifest by `scripts/build-symbol-font.py`) is embedded in the Typst font book and appended as the final fallback to all resolved Typst/SVG font lists. Task checkboxes, details markers and custom bullet markers route through the `__symbols__` sentinel (`__checkmarks__` kept as a compatibility alias). The same subset is served to the webview/HTML exports via `@font-face` and the `--font-sans`/`--font-mono` stacks; DOCX/ODT remain on word-processor font fallback. License: Viewditor Symbols (DejaVu Sans Mono subset) is attributed in `THIRD-PARTY-LICENSES.md`, the About dialog and `src/lib/styles/fonts/LICENSE-ViewditorSymbols.txt` (Bitstream Vera notice + DejaVu public-domain note).
- test(export): added shared real-highlight.js coverage for `hljsToSpans`/`highlightToLines`/`prettyHighlightedHtml`, real-highlight DOCX/ODT/Typst fixtures, and a table-driven DOCX/ODT/Typst/HTML exported-code matrix (pretty Lean, comments/strings, containers, separation, source-only fences).
- Fixed a phantom scrollbar on right-aligned display math in layout cells: KaTeX's screen-reader MathML box is absolutely positioned with auto edges, so right-flushed it hung 1px past the math block's scroll box — a formula that fit showed a scrollbar that wiggled a pixel. The box is now anchored out of the overflow (it is a clipped 1px dot for screen readers and takes no layout space). The export capture host mirrors the rule, and the review runner gained a layout gate so the false-overflow class cannot come back.
- Display math (`$$…$$`) in a layout cell now follows the cell's alignment
  on screen, matching what the exports have always produced. The cell's
  content scale already applied to math everywhere (it is a font-size
  multiplier and math is em-based) — now pinned by tests and documented in
  the cell-fallback contract.

- feat(export): theme fidelity in the typeset PDF — custom themes now carry far more of their look into PDF export: blockquotes render as the theme's cards (fill, border, radius, padding — Winter's frosted glass, not just a left rule), code panes take the theme's border/radius/padding, gradient heading underlines and `hr` dividers render as static gradient bars, `::before` bullets (snowflake-style) become the list markers (all-task lists show none, like the app), and strong/em accent inks, per-level heading fonts and letter-spacing, list item spacing and rounded images all survive. Backdrop blur, shadows and animation remain unrenderable (typeset output is static). docs/CustomThemes.md gains a "Theme fidelity in exports" contract table.
- feat(ui): Ctrl+PageUp / Ctrl+PageDown switch to the previous/next document tab — the standard browser/IDE alternate to Ctrl+Shift+Tab, keeping the tab-cycling combos consistent between the app and its dialogs. Shifted variants stay reserved for Move Tab Left/Right.
- feat(ui): a better About dialog — Ctrl+Tab / Ctrl+Shift+Tab now cycle the dialog's own tabs (they used to switch the document tabs behind the dialog), matched on the physical key like the command registry so shifted combos work on every webview, with Ctrl+PageUp/PageDown as the alternate convention. The tab strip gets the full keyboard treatment (arrows, PageUp/PageDown, Home/End, one tab stop), and no app shortcut can act on the hidden background while any modal is open. The Documentation list becomes a proper link index (title + description rows) instead of bullets hanging in a narrow margin, and link tooltips moved onto the in-house tooltip: a two-line display with the path emphasized and the shared GitHub origin muted — nothing truncates anymore, and one URL feeds both the tooltip and the click (fixing a row whose tooltip pointed at a different address than its link). The dependencies table gets row striping and a count, and the AI-development copy is tightened.
- refactor(ui): interaction polish — buttons everywhere get a pressed state, the command palette and every menu/popover fade in (the palette slides up like the dialogs), toasts fade out instead of vanishing, and the About dialog's updater shows a real progress bar while downloading. Startup no longer flashes: the last-used theme is applied before the first paint and the settings-load wait shows a themed spinner instead of a blank frame. Keyboard a11y: the view-mode and formatting toolbars became single-tab-stop groups (arrow keys inside), the command palette input has a focus ring, find inputs focus-ring on keyboard focus only. All transitions now name their properties instead of `all`.
- refactor(ui): spring-driven tab reordering — shuffling tabs now runs on springs instead of a flat 150ms slide: siblings keep their momentum when you whip a tab back and forth (the motion chains instead of restarting), the lifted tab tilts with drag velocity and ramps up to a raised-card shadow, the tabs it wedges between give a little room, and drops settle with a mild overshoot. The drag also reacts earlier: a neighbor tab yields once the mouse is a third of its width in (it used to wait until the middle), with a hysteresis band so the swap cannot flutter at the boundary. Reduced-motion is respected explicitly.
- refactor(ui): in-house tooltips — native `title` tooltips are OS-drawn at OS text size and never followed the app's zoom; every tooltip is now rendered in the app (`use:tooltip`), so it scales with zoom, matches the theme, and renders shortcuts as keycap chips ("New File" + [Ctrl] [N]). Hover-intent delay, immediate on keyboard focus, dismissed by Escape/scroll/pointer-down. Disabled controls keep the native tooltip as fallback.
- refactor(ui): shared dialog and menu chrome — the five modal surfaces (confirm, warnings, export confirm, About, export overlay) now sit on one dialog shell (backdrop, entry motion, elevation, button-row contract), and the menus/popovers (export/theme dropdowns, status-bar popovers, tab context menu, command palette) share one panel and item contract: uniform radii, hover and selected states (the selected item is now accent-tinted everywhere — it was accent-fill, accent-text, tint and plain-hover in four different menus), and the tab context menu's hover state no longer swallows the keyboard focus ring. Three renamed duplicate keyframe sets and two copy-pasted spinners collapse into one shared set.
- refactor(ui): one Feather-style icon system — every toolbar, menu, dialog and status icon now draws from a single set (`Icon.svelte`: 24px grid, 2px stroke, `currentColor`, vendored Feather Icons paths): the OS emoji (🔗 🖼 ☑ ❝ ✎ ⊞ 👁 🔒 ⚠ …) and the two mismatched inline-SVG dialects are gone, so icon weight and shape no longer drift between toolbars. Character-format buttons (B/I/S/M/H) and the search-option chips (Aa / W| / .*) stay typographic by convention. Feather Icons (MIT, © Cole Bemis) is attributed in THIRD-PARTY-LICENSES.md and the About dialog.
- refactor(ui): neutral dark skin — the dark chrome drops the saturated navy palette for a slightly cool neutral gray ladder (panes / bars / control fills), so viewer themes carry the color instead of fighting it. Elevation shadows get per-skin weight (black-alpha needs more on dark surfaces), hover feedback is visible in dark again, and the editor's highlighter button reads as a highlighter (it used a dark goldenrod that went muddy on dark). The light skin is unchanged.
- refactor(ui): design-token foundation for the visual refresh — the app chrome now draws every radius, shadow, layer and status color from a complete token set in `app.css` (previously 8 hand-rolled shadows, 17 raw z-index values, and a `--accent-warning` that was referenced 11 times but never defined). User-visible: native widgets and form controls follow the dark skin (`color-scheme` now matches the skin), muted text is dimmer than secondary text in both skins, hover feedback is visible again in dark, and code text without a configured font falls back to the platform's modern mono (`ui-monospace` stack) instead of the Courier-family `monospace` default. Custom themes are unaffected.
- fix(export): PDF export text could render with 3–4×-wide spaces and double-width digits on systems where the sampled text fonts are missing (e.g. minimal Linux without DejaVu): the font-list resolver let a symbol/emoji-only family (Noto Color Emoji covers blanks and digits but no letters) lead the text list, so per-glyph fallback drew every space and digit from the emoji font (1.245em advance) while letters fell back elsewhere. Resolved lists now always lead with a family that can carry text (Latin + blank + digit probe), symbol families stay available behind it for their glyphs, and a fully-missing stack gets the best available text family injected. Diagram label fonts get the fix for free (shared resolver).
- perf: one D-Bus stack and one SVG stack per binary — the Linux print dialog dependency is pinned onto the zbus line the Tauri plugins already link (ashpd 0.13) and the ODT SVG rasterizer now shares Typst's usvg/resvg line; the duplicate copies (~1 MB raw each) leave every platform binary. `cargo-lock-dedup.test.ts` pins both invariants.
- perf(export): drop the embedded Typst font set entirely — PDF export text, code and ballot glyphs (☐☑) resolve per machine against the system font book (the 2026-11-30 Fonts decision; faces and wrapping may differ across machines). The embedded Libertinus Serif / New Computer Modern / DejaVu Sans Mono fonts leave the distribution — ~6.6 MB off the bundles on every platform. If deterministic code faces are ever demanded, the "A" allowlist setting of the bundle-size plan (three embedded faces) is a one-commit revert.
- feat(math): `align=left|center|right` for display math (fence attributes + `<!-- math: -->` directives), carried through the HTML, ODT, DOCX and Typst exports. `fleqn` stays as an alias for `align=left`.
- feat(theme): pop-scale checkboxes — rendered task checkboxes now follow the theme accent (`accent-color: var(--accent)`, so the OS default no longer clashes with Monokai or Nord) and give a small pop on hover and keyboard focus. The pop is scoped to enabled checkboxes, so exports and print never carry a dead hover, and it stops under `prefers-reduced-motion`. Printer Friendly / Neutral overrides the treatment back to plain (the neutral contract), and custom themes can tune or remove it — see the "Pop-scale checkboxes" snippet in docs/CustomThemes.md.

## [1.7.1] - 2026-11-26

- fix(ci): make Snap publish retry-safe and idempotent (#203) (8c6e6f9)

## [1.7.0] - 2026-11-26

- Updated html exports of all docs (d0d0b86)
- Updated README.md and screendumps (7053812)
- feat(export): sort the Export as… dropdown alphabetically (#201) (25f52a9)
- fix(mermaid): snap label rects so zoomed renders keep wrapping (#200) (381effe)
- fix(theme): raise muted-text contrast in the dark themes (#199) (2ce599e)
- docs(examples): expand demo-screendump.md to show SMILES and Vega-Lite on page one (89c89e9)
- fix(command-palette): close without waiting for the command to finish (#198) (36b495d)
- fix(theme): derive scrollbar thumbs from theme text colors (#197) (5049b28)
- fix(macos): match RunEvent once so the app.run handler compiles (#196) (6abda9a)
- feat(confirm): name the document in unsaved-changes dialogs (#195) (1101150)
- docs(export): clarify DOCX resolution hints and mark default options (#194) (79d7f74)
- fix(links): resolve Windows verbatim paths so links open on every platform (#193) (3abebb4)
- fix(statusbar): drive line/column from the active tab's view mode (#192) (2db6ea8)
- fix(export): ink Mermaid label math with the export theme (#191) (5775500)
- Fixed docs and updated tests about multiple tabs (#190) (d8f42f8)
- Open multiple files from command-line (#189) (cbe89c8)
- Lazy loading: fix dynamic-import warnings + slim startup bundle (#188) (8b607ed)
- feat(tabs): open several documents at once in tabs (#187) (2e62b0f) - thanks @vmedvedev-appsec
- Add possibility to format current paragraph (#186) (509f079)
- fix(levels): keep preset feature sets in sync with the detector registry (#185) (2936b9e)
- fix(layout): stop the divider jumping to the previous drag position (#184) (d64cd7c)
- Feature: vega lite chart drawing (#183) (372a416)
- feat(export): add DOCX exporter (cross-viewer-safe OOXML) (#182) (07d2028)
- test: make TEST-PLAN scenario-based and move manual checks into vitest (#181) (b6b3f2f)
- Feature: Simplified Molecular Input Line Entry System (#180) (da4d08d)
- Fixed wrong path (#179) (9da22b2)
- Fix/libreoffice svg problems (#178) (169d6aa)
- fix(export): give images hover tooltips in exported HTML (#177) (bb6e5ed)
- Refactor: decompose of buildDocument (#176) (964cc8b)
- More refactoring (#175) (ff5fa52)
- fix(focus): prevent scroll jumps on popup/dialog focus (preventScroll) (62ade56)
- refactor(popup): migrate CommandPalette dismissal to popup controller (PR-16) (2d50c14)
- refactor(popup): migrate SelectField and StatusBar to popup controller (PR-16) (d2dcf8a)
- refactor(popup): migrate DropdownButton to popup controller (PR-16) (012323b)
- feat(popup): add popup scaffold and pre-work tests (PR-16) (e084dbf)
- Refactor: command registry/short keys (#174) (8edb237)
- Refactor: split markdown (#173) (7abcd29)
- refactor(odt): decompose buildDocument (PR-13) (#172) (0a47ba5)
- Split AGENTS.md into progressive-disclosure guides (#171) (baf1b5a)
- refactor(viewer): extract the render scheduler and scroll-restore helpers (#170) (1ce9691)
- refactor(editor): extract the formatting engine, theme and text measurement (#169) (3e2899a)
- Removed skills lock file from git (8db4dbc)
- perf(svg): cache the system fontdb in rasterize_svg, make the command async (#168) (953eda9)
- perf(svg): cache the system fontdb in rasterize_svg, make the command async (#167) (539e925)
- Refactor data line helper (#166) (e378677)
- refactor(mermaid): one render pipeline behind the three Mermaid variants (#165) (1a75011)
- refactor(mermaid): one shared label-host harness for the label passes (#164) (8c3c56c)
- chore: remove dead tooling, exports and state (#163) (248cc0a)
- Refactor test helpers (#162) (311eaa8)
- refactor(file): one atomic-write path for the text and binary commands (#161) (663677b)
- fix: stop toolbar clicks passing their event to handlers as data (#160) (d5bba62)
- refactor(page): collapse +page.svelte's copy-pasted open/confirm/option flows (#159) (7c2e79c)
- fix(export): read a URL's extension past its query string and fragment (#158) (ab3b067)
- refactor: give the duplicated export/extension helpers one home each (#157) (fe72f92)
- Fix: Improved ODT export math warning message (#156) (3c7c5dd)
- refactor(export): collapse ODT's three math-rendering blocks into one (#155) (f10ec52)
- Multiple small bug fixes (#154) (db3b034)
- Fixed tests (#153) (46123d4)
- feat(export): route PDF/print through the system print dialog on macOS 15+ (#152) (9cd061b)

## [1.6.1] - 2026-10-19

- fix(mermaid): correct KaTeX math in diagram labels (#150) (22a8140)
- fix(export): keep Mermaid edge-label background in converted SVG labels (#149) (b5e9e71)
- Setup GitHub pages with html-versions of Markdown Viewditor docs (#148) (5a4d227)
- Exported html from docs to allow for github pages website (#147) (53072b7)
- Change to html2canvas pro (#146) (0622a6b)
- Improvement documents (#145) (6e71cec)
- Improved README (Install section nearer top) (e86847e)
- Added file with texts for app stores (664b5ec)

## [1.6.0] - 2026-10-12

- Testing follow ups - fixes and small improvements (#143) (45be9c2)
- App-wide zoom (70%-300%) (#142) (f73c5f5)
- Added Mermaid Diagrams (#141) (088b723)
- Fixes for PDF export (#140) (7facdcc)
- fix: replace color-mix() highlights with --accent-tint for macOS 12/13 WebKit (#139) (0edde50)
- Mermaid docs + fix for macOS (#138) (a824cc2)
- fix(export): replace dialog "do not show again" checkbox with a setting hint (#137) (bfe3bdc)
- Restructured the manual test plan (#136) (81b0de4)
- Add lazy-loaded Mermaid extension (#132) (ae799a3)
- Fixes after manual test (#135) (1957202)
- Test plan imrpovements (#134) (b545300)
- Re-structured the manual test plan (#133) (8a88a0e)
- Replace native select in export dialog with themed SelectField (#131) (31b292d)
- Compatibility levels improvements and fixes (#130) (2a79bd3)
- feat: add extension-settings compatibility level detector (#129) (50c6609)
- feat: add loading overlay on Viewer during file load (#128) (2442183)
- Unify link tooltip with JS-based image tooltip, add viewport-aware width (#127) (88c6c36)
- Fixed math rasterizing fleqn+leqno and directives inside fenced code (#126) (d0473a9)
- fix: position leqno tag correctly when combined with fleqn (#125) (e9ab03e)
- Improved math and chem docs (#124) (fbe8a97)
- debug: add keydown diagnostic logging to Editor (#123) (0690dc9)
- Remove non-functional KaTeX settings (#122) (1228a34)
- Extension infrastructure, HTML comment directives, math attributes, and KaTeX refactoring (#121) (a532d6c)
- Show full file path as tooltip on filename hover in toolbar (#120) (770349f)
- Added plans-folder to Agents file (#119) (e691573)
- Added link to read more on my homepage (#117) (e78285f)
- Removed unused audio from Snap build (#116) (b4707f5)
- CI: Snapcraft Build and Release (#115) (9ba4ab5)
- CI Snapcraft Release fixes (#114) (df78dba)

## [1.5.0] - 2026-09-12

- CI Snapcraft - Removed workflow_dispatch tag input to match MSIX (#112) (15801a3)
- Add Snapcraft packaging and automated Snap Store publishing (#111) (444953c)
- docs: add user-facing docs folder, rename examples/ to testing/ (#110) (2054518)
- Added screendumps to project (#109) (c15a9a1)
- Search match is shown in the vertical middle (#108) (1ff04bd)
- Packages updated (#107) (e0eb4f5)
- feat: add Format Document command with pixel-aware prose wrapping (#106) (98c6980)
- Also remove title when not using auto-updater (#105) (f9e898a)
- perf: speed up Viewer initial load (#104) (6f4dbfd)
- Remove Linux Snaps install (#103) (9d40d53)

## [1.4.5] - 2026-09-04

- Fixed Snap install arch mismatch (#101) (710a35e)
- Improved Snap store descriptions (#100) (294b089)
- fix: update button hover contrast in light themes (#99) (34cb00a)

## [1.4.4] - 2026-09-03

- Yet more fixes for snapcraft release (#97) (311032d)

## [1.4.3] - 2026-09-03

- More fixes for snapcraft release (#95) (f05f9dd)

## [1.4.2] - 2026-09-03

- More fixes for snapcraft release (#93) (9fdbf5d)

## [1.4.1] - 2026-09-03

- Fixes to snapcraft release (#91) (aa93c6d)

## [1.4.0] - 2026-09-03

- Fixed missing add of snap yaml to release branch (#89) (832c249)
- Add snapcraft release (#86) (6167e35)
- hide auto-updater UI when installed from app stores (#85) (69792a1)
- docs: include Linux in auto-updater section and note default-off behavior (#84) (1b4bd96)
- Feature/export zipped html (#83) (11e0295)
- ci: require release environment approval for MSIX build (#82) (d476df5)
- Add privacy policy link to About Dialog and expand section 3.3 to cover About Dialog links (#81) (d8182a5)
- fix: sync Cargo.lock during version bump to prevent dirty working tree after build (#80) (16ac690)
- Auto-updated version in Cargo.lock (3005b28)
- Feature/wcag 2.1 aa accessibility (#79) (4625f9f)

## [1.3.0] - 2026-08-30

- Disable auto-updater for Windows Store (MSIX) installs (#77) (9b72504)
- Small clarifications to Privacy Policy (1c84e3d)
- Added a Privacy Policy (8d26576)
- Follow-up on previous version update (c9d9d40)
- Added links to example Custom Themes tab in About Dlg (#76) (5e5687f)

## [1.2.3] - 2026-08-29

- fix: use template variables in Linux .desktop file (#74) (016ec1c)
- Added a new markdown example (#73) (f65a65c)

## [1.2.2] - 2026-08-29

- fix: trigger MSIX release workflow via workflow_call (#71) (b8b2b2c)

## [1.2.1] - 2026-08-29

- fix: prevent KaTeX Size3 font from being blocked by CSP in production builds (#69) (81efbba)
- Fix: Microsoft Store Distribution (#68) (878c365)
- Fix: Microsoft Store Distribution (#67) (7109a95)
- Fix: Microsoft Store Dist - added debug  (#66) (cc3a887)
- Fix: Microsoft Store Distribution (#65) (c320dae)
- CI: Microsoft Store Distribution (#64) (ae0f7d5)

## [1.2.0] - 2026-08-28

- Added more screendump examples to top-level README (#62) (25f51a8)
- fix: show macOS shortcut symbols (⌘⇧) in About dialog (#61) (d78c29f)
- fix(export): complete math PNG capture for ODT (#60) (209353a)
- fix: remove false horizontal scrollbar on auto-numbered equations (#59) (b09a91a)
- test: remove 'already up to date' toast checks from reload tests (#58) (bb4ec5a)
- Make image tooltip follow the cursor instead of floating above the image (#57) (0568e43)
- Mark fenced math blocks as GitHub-compatible (#56) (bb2db70)
- fix: remove redundant overwrite confirmation in Save As dialog (#55) (2c51bcd)
- Scroll new file at top + hover tooltips on images (#54) (c9b82f6)
- feat: center-based scroll sync with boundary transitions (#53) (de790ab)
- Fixed shourtcut keys (#52) (3925fde)
- docs(test-plan): add Highlight feature to Compatibility Levels section (#51) (e84a63f)
- Added shortkeys (#50) (040303e)
- fix: report precise line numbers for inline compliance violations (e83e921)
- fix: keep editor and viewer in sync when opening files (#48) (f1c7d43)
- Remove redundant filename from status bar (#47) (0ee77b1)
- Improved about AI wordings (#46) (7978355)
- Changes job titles to better describe them (#45) (ec68ab5)
- fix(export): deduplicate draw:name for images with same alt text (#42) (26a0061)
- Prioritize label matches over category matches in command palette (#44) (24f2c30)
- feat: support highlight syntax (==text== and <mark>) in ODT export (#43) (521d7a8)
- Frontmatter export option for all export types (#40) (b775cbc)
- Multiple small fixes (#39) (0b6aa08)
- Canonicalize CLI file path argument to absolute path (#38) (ac4ea7d)
- Add automatic update checking on startup (#37) (8affb9d)
- Updated test plan with the new export (#36) (6a27f35)
- Export refactoring and added ODT export (#35) (0f20ad1)
- Added AI assistant standpoint (#34) (5efad11)
- Fixed export html images (#33) (9632343)

## [1.1.1] - 2026-08-07

- Fixed macOS build (#31) (e30a74b)

## [1.1.0] - 2026-08-07

- Show export warnings in a summary dialog instead of individual toasts (#29) (9dd7a59)
- Math/chem docs update (#28) (e304ca5)
- Chemistry formulas (#27) (6959c87)
- add hover tooltips to links in About Dialog (#26) (1e81e17)
- Math Formulas and printing math formulas (#25) (02b8b1e)
- feat: show link destination tooltip on hover in Viewer (#24) (10cd8b7)
- markdown syntax levels with editor lint warnings (#23) (c47db49)
- Add theme-aware Print/PDF export via DropdownButton (#22) (e633f16)
- Auto resolve Cargo.lock changes (#21) (d0c8d6b)
- Build universal macOS binary for Intel + Apple Silicon compatibility (#20) (39daa6d)

## [Unreleased]

- feat: math formula rendering via KaTeX — supports `$…$` / `$$…$$` (Copilot/Gemini/GitHub), `\(…\)` / `\[…\]` (ChatGPT/Claude), bare `\begin{…}` blocks, and ```` ```math ```` fences. See [examples/Math-Example.md](examples/Math-Example.md). Adds `math-dollar` and `math-latex` syntax-level toggles.
- feat: export to self-contained HTML (inlined CSS, fonts, and images) and PDF (macOS WKWebView / other platforms via Print). Extensible exporter registry — new formats plug in with one file.
- refactor: extract markdown rendering styles to `src/lib/styles/markdown.css` (shared between the Viewer and the export pipeline to prevent drift).
- refactor: remove the "Copy HTML" toolbar action — superseded by Export as HTML (the copied HTML had no inlined CSS/fonts/images and broke math/images).
- refactor: use system fonts for all platforms (system-ui, sans-serif; monospace). Reverts bundled Inter/JetBrains Mono — WebKitGTK print path on Linux had kerning issues with the bundled woff2 files. Adds font-kerning: normal and font-feature-settings: 'kern' 1 for optimal kerning on all platforms.


## [1.0.5] - 2026-08-04

- Release improvements (#18) (72d6666)

## [1.0.4] - 2026-08-04

- Fix: Create github release from the build bundles (#15) (0655268)

## [1.0.3] - 2026-08-04

- Fixed my previous pub key fix (#13) (f307dcd)

## [1.0.2] - 2026-08-04

- Fixed Tauri public key format (#11) (4ec3390)

## [1.0.1] - 2026-08-04

- fix: drop AppImage from Linux release bundles and clean up workflow (#9) (2f5da0b)
- Release improvements (#8) (b98c6ed)

## [1.0.0] - 2026-08-04

- ci: gate releases behind release environment and fix release PR CI (#6) (5ffa7eb)
- fix: keep changelog preamble above release entries and pass prettier (8a30271)
- Removed not-yet-relevant info from docs (72dae9e)
- fix: pass explicit isDirty=false to confirmReload in test (fc899c3)
- test: add tests for confirmReplace and confirmReload (b206176)
- Updated versions for github actions (e927f7d)
- docs: add release pipeline details to AGENTS.md and link to it from README.md (ab829b3)
- docs: update CONTRIBUTING.md versioning section to reflect GitHub Actions workflow (985a62d)
- feat: automate release process via GitHub Actions (f868c9b)
- Added the app tauri public key (ce98dbb)
- Added github PR template (98dd94f)
- fix: preserve scroll position on Reload on Windows/WebView2 (d02821b)
- remove unused isConfirmOpen function (d45684f)
- fix: update page.test.ts to match opened_urls command and mock Tauri event API (791a2ae)
- Improve dialog button labels (b345831)
- Improve dialog button labels (9288947)
- Improve dialog button labels and fix error message handling (603bb97)
- Add project URL to About Dialog (7c1d3d9)
- fix: open local markdown links in current window on macOS (52dcf7d)
- fix: use tauri::Url instead of url::Url to avoid missing crate (4298364)
- fix: handle macOS open-file events for file associations (0c83680)
- fix: correct keyboard shortcuts on macOS and add platform-specific labels (1e0f651)
- feat: replace macOS Print with Create PDF using save dialog (e35a8d2)
- fix: open PDF in Preview instead of using unsupported open -p flag (72441d6)
- fix: call with_webview on WebviewWindow directly (6b30233)
- fix: move tauri::Manager import into platform module (c5633b9)
- fix: replace macOS WKWebView print with createPDF + open -p (f12d4e2)
- fix: use window.print() on Linux/Windows, Tauri command only on macOS (15b68b0)
- fix: use native print dialog to fix macOS print button (b1c107e)
- Add icon generation script and regenerate all icons with70% beam height (5df17cf)
- Fixed empty test file to be empty (1a1de9e)
- Small updates to testplan and helper file (97c2c3d)
- fix: reset externallyModified flag when creating new file (5f799cf)
- More test helper files (92e5fe3)
- Updated test plan with recent fixes in Reload (7d2c1ff)
- Added the new md.bak to gitignore (420c164)
- fix: allow Reload to always re-read from disk even when unchanged (4b2e1c1)
- Remove spaces from productName to avoid spaces in desktop bundle and executable names (ee1dbda)
- Fix all file-operation gaps: 3-button confirms, atomic writes, read-only and external-mod detection (148ac65)
- Renamed custom themes example folder + bubblegum update (a3cdd76)
- Hide cursor position in status bar when editor pane is not visible (c14b51f)
- Docs for anchor links (0bd79f5)
- feat: implement markdown anchor links with heading IDs (b9e38d6)
- feat: re-render viewer on Reload to refresh images without losing position (27e5dc8)
- Fixed example of space-named image (5aa2719)
- fix: uniform broken image handling in viewer (549518a)
- Corrected expected test result (b19cdad)
- fix: open SaveAs dialog when saving untitled document with no changes (46537e8)
- Add Keyboard Shortcuts tab to About dialog for Command Palette discoverability (a14aa3c)
- Added and changed examples for improved manual tests (3dc4019)
- Fixed syntax error (062ea29)
- docs: add manual test plan (aa00c24)
- test: fix 11 pre-existing test infrastructure errors (3476391)
- chore: ignore examples folder in prettier (1fef573)
- style: format example theme CSS files with prettier (913c520)
- feat: add automated release pipeline with Tauri updater (cd471d1)
- docs: remove stale references to deleted .agents/.opencode skill files (9383884)
- Fix version hint in bug report template to reference About dialog (6380403)
- Add GitHub issue templates for bug reports and feature requests (0548e88)
- docs: enhance custom themes documentation in About Dialog (2a86744)
- Gitignore more files (a4fe02f)
- Gitignore more files (4d3f9cb)
- Updated screendump of app (767a797)
- fix: add keyboard handler to CommandPalette overlay for a11y compliance (4b3b08a)
- fix: command palette keyboard navigation skipping rows and missing scroll (de45c42)
- Reassign Ctrl+P from command palette to print (968e729)
- fix: skip save when content and file are unchanged (37b2bbf)
- chore: update @sveltejs/kit 2.69.2 → 2.70.1 (1a42e27)
- feat: detect external file changes and add Reload command (2293b6d)
- fix: correct selection and cursor positioning for editor toolbar buttons (d32d188)
- fix: also disable New File button during file dialog (a063c3a)
- fix: prevent multiple filesystem dialogs from opening (9a6b3cd)
- fix: allow leading blank/whitespace lines before YAML frontmatter delimiter (cecc56e)
- fix: replace direct DOM manipulation with Svelte bind:this refs in viewer (5637dd9)
- Mentioning feature yaml frontmatter in README (42c0299)
- test: add component tests for all 12 Svelte components and Rust command tests (7a8dcc2)
- fix: use remote Tauri config schema for IDE support (7443ae0)
- feat: add Windows and macOS bundle targets (88c67c0)
- fix: restore app layout after cancelling print dialog (22b15d7)
- refactor: split monolithic lib.rs into dedicated modules (IMPROVEMENTS 2.1) (513c6b4)
- fix: drop AppImage from default bundle targets to fix linuxdeploy failure (74d9ffe)
- Added warning about docs written by AI (0bdf1c2)
- docs: add build prerequisites for Linux, macOS, and Windows (871eb2f)
- fix: add platform-specific quirks for Linux and Windows builds (0cf54c7)
- Tiny improvements to examples (a653db3)
- Updated screendump to newest look (bc3bdaf)
- Remove 'View' label from viewer toolbar (d139317)
- Add example rubber-duck-debugger AI skill for fun (088f5d2)
- fix: prevent webview native commands from overriding Ctrl-B/I/K formatting shortcuts (daa9b23)
- fix: restore editor focus after toolbar button clicks on all platforms (340985e)
- Fixed punctuation inconsistency (a95e97a)
- fix: update word count on app start and file open (2bdc583)
- Add License tab to About Dialog with full license text (fb15934)
- fix: use primary text color for section headers in about dialog theme tab (98077d5)
- fix: prevent vertical scrollbar on editor toolbar on Windows (3efbb10)
- Fix scroll-sync desync, oscillation, and 1-line offset (7257d58)
- Improved examples markdown and theme (d963fa2)
- Added a simpler example custom theme (7830116)
- Improved Custom Theme docs and example (3a87c32)
- Fix missing hljs class on code blocks and clarify custom theme docs (c420f1b)
- Sync viewer and editor background with active theme (c05fc93)
- Added running backend tests to PR checklist (b711219)
- Fix Linux file association: register MIME type and add %F to Exec line (61e1903)
- fix prettier formatting and remove unnecessary regex escape (0c559a4)
- suppress expected console.error in error-path tests (07ec502)
- fix: move publisher to bundle level where Tauri schema expects it (860e1b3)
- fix: move publisher to wix config and add homepage/license metadata (cbf481e)
- Add Windows MSI publisher and crate authors metadata (6e465b3)
- Change NSIS install mode to perMachine for default Program Files location (0359f19)
- fix: resolve local links/images correctly on Windows, UNC, and Unix paths (5ddaa55)
- Improved Code Syntax Highlighting example (bd67671)
- Improve .gitignore for cross-platform support (ba8cada)
- chore: add CODEOWNERS (8f24f2e)
- docs: add working directory note to CONTRIBUTING.md (0b83014)
- chore: add CODE_OF_CONDUCT, CONTRIBUTING, and CI workflow for open-source project (54150c5)
- feat: add versioning scripts with auto-changelog (995c9c6)
- feat: double-click splitter to center panels at 50/50 (2388174)
- fix: improve splitter visual styling (e4d2d34)
- Regenerate all icons with size-optimized rendering from SVG (f8cdc31)
- chore: remove tauri.windows.conf.json (superseded by localimg scheme) (562cecd)
- fix: use custom localimg URI scheme for cross-platform image loading (0cbc11d)
- fix: expand asset protocol scope for Windows drive-letter paths (28e8190)
- docs: add Rust installation prerequisite to Quick Start section (02c7930)
- Fixed spelling error (c9675b2)
- fix: expand asset protocol scope to allow images from any path (62ba84f)
- docs: use npm run tauri instead of cargo tauri in AGENTS.md (1818948)
- Updated docs with more examples (e22c1be)
- fix: make footnote scroll-sync mapping monotonic (e32ecfc)
- Added 'more info' directions for custom themes (17deb8e)
- Allows esbuild installation (70004a3)
- Add @tauri-apps/cli to devDependencies (d7c4acf)
- fix: resolve Windows path separator issues in filename display and image loading (9f15725)
- Updated screendump and added a markdown example (d58e1ad)
- fix: resolve local image paths in raw HTML img tags (a47963a)
- Renamed 'preview' to 'view' in some places (5bf2bc0)
- feat: full theme palettes for viewer + fix editor dark/light switching (1baf366)
- Add id=viewer-content to viewer div for custom theme specificity (01941c6)
- Add GitHub-Flavored Markdown support: task lists and footnotes (5bbbbeb)
- Add local image preview support via Tauri asset protocol (5981a10)
- Removed unused files (e738226)
- Simplify README for GitHub audience (738ac38)
- Fix Tauri plugin licenses to MIT/Apache-2.0, fix About dialog link alignment (c23dd2a)
- Update THIRD-PARTY-LICENSES.md: remove unused tauri-plugin-single-instance, add CodeMirror 6 (673fca6)
- Default file dialog to current file's directory (c342148)
- Print viewer content instead of screen dump (496b60e)
- Enable multiple app instances and add link handling in viewer (5090931)
- Disable default right-click context menu (1d061ad)
- Remove redundant app name from toolbar (6fd3a37)
- Deleted file that is no longer to be used (8425aa3)
- chore: update app identifier and normalize markdown checkboxes (002675a)
- fix: correct third-party dependency URLs and author names (9d3df1a)
- fix: use type-only import for EditorView in scroll-sync (9e215e2)
- Updated TODO (31ca9a5)
- feat: add app icons for all platforms (ed553ea)
- feat: drag splitter to edge switches view mode, reorder buttons to Edit/Split/View (b26aa97)
- Updated TODO (35159cf)
- Fix scroll-sync half-line offset between editor and viewer (35881db)
- Add YAML frontmatter support for skill files (f89c942)
- Updated TODO (4b7f274)
- Add unsaved changes warning on app close (a8b9e37)
- Add command palette, global keyboard shortcuts, and tests for stores/utils (ee1b5a0)
- Fix window state persistence: use inner_size and defer position restore (311a043)
- Phase 6: Settings & Persistence - Window state, editor settings, resizable split (6ec61a2)
- Fix race condition: use command instead of event for initial file (9efcd51)
- Add cross-platform file associations and 'Open With' support (aaae599)
- Updated TODO list (b5af09d)
- Fixed text in About Dialog (14a01c5)
- Improve About dialog: tabs, working links, embedded themes docs (0a3ec3b)
- Add About dialog with version, author, AI info, dependencies, and custom themes docs (114276f)
- Add custom themes documentation to README (3c0171c)
- Replace Shiki with highlight.js (29bf930)
- feat: implement Phase 6 - Settings & Persistence (270327e)
- Added todo (092604b)
- Checked out fixed todo (186e9e0)
- Improve scroll sync with position-based mapping and interpolation (5146167)
- Implement scroll synchronization (Phase 5) (5b165cd)
- Improve italic toggle to cycle between bold/italic states (7ebf360)
- Rename app from 'markediviewer' to 'Markdown Viewditor' (eef4be2)
- Added a todo (35958e8)
- feat: Phase 4 - Layout, file operations, and editor improvements (9842601)
- Add vitest setup and tests for utility functions (7c2ee75)
- Added idea (e9737e2)
- Added idea (f17ffb8)
- Add TODO.md with future ideas and tasks (9e74af7)
- feat: add Shiki syntax highlighting, theme selector, and viewer toolbar (04fabd8)
- feat: complete Phase 2 - add Viewer component with live preview (ce3ded3)
- fix: correct formatting and alignment in GUI-DESIGN.md diagrams (46f1be1)
- docs: update PLAN.md to reflect actual implementation status (eb399c3)
- Add reload button, file watcher, and external change notification to GUI design (2faf603)
- Improve GUI design: neutral palette, tooltips, find/replace, command palette, outline sidebar (f72a61d)
- Update test.md with bold formatting example (a75db36)
- Document test.md file purpose in README (4de6611)
- Consolidate documentation: reduce 9 files to 5 (ea25d97)
- Phase 2: Implement Basic Editor with CodeMirror 6 (6ec8a18)
- Updated Readme (ce1123e)
- Phase 1: Project setup with Tauri v2 + Svelte 5 (fb649f8)

## [0.1.0] - Initial Release

- Initial release of Markdown Viewditor
