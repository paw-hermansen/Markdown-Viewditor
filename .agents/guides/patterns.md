# Conventions & Core Patterns

Coding conventions and the core architectural patterns used throughout the app.

## Coding Conventions

### Svelte Components

- Use `.svelte` extension, PascalCase names
- Use `$state()` for reactive state
- Use `$derived()` for computed values
- Use `$effect()` for side effects
- Use `$props()` for component props
- Use `onclick` not `on:click`
- Use snippets `{@render}` not `<slot>`

### Rust Code

- Use `snake_case` functions, `PascalCase` types
- Use `#[tauri::command]` for IPC
- Return `Result<T, E>` for error handling
- Use `lib.rs` for all logic (Tauri's entry-point requirement)

### CSS

- CSS custom properties (variables)
- Style from the token set in `src/app.css` (radius, elevation, type, spacing,
  status colors) — never hardcode a value a token covers
- `z-index` only through the `--z-*` layer tokens (the layering contract lives
  next to them in `app.css`); stacking inside one component's own context may
  stay local
- The `#viewer-content`-scoped variables are a public theme API
  (`docs/CustomThemes.md`): never rename `--bg-*`, `--text-*`, `--accent*`,
  `--border` or `--font-*` in it
- 8px spacing grid
- Support dark/light themes
- Responsive design

## Critical Patterns

### Document Model (Tabs)

Several documents are open at once, one per tab. The mechanics live in
`src/lib/stores/tabs.svelte.ts` (its header comment is the contract): the
active tab's state lives in the existing global stores (`fileState`,
`editorState`, split ratio, view mode), inactive tabs are parked snapshots,
and a tab switch is `parkActive()` + `loadTab()`.

- Most code is single-document **by design**: anything reading the global
  stores (Save, Reload, Export, Print, status bar) acts on the active tab
  and needs no tab awareness.
- New per-document state must join the tab snapshot (`DocTab` / `FILE_KEYS`)
  instead of a second global — a tab switch would drop it.
- A tab's own fields are only meaningful while it is inactive; read the
  active document's path/dirty state via `tabPath()` / `tabDirty()`.
- Each tab carries its own view mode, split ratio, undo history,
  selection and scroll position. Tabs (with their paths) persist across
  restarts and each file is read on first activation. The scroll position
  is parked as a `ViewportAnchor` and restored on return — session-only,
  not part of `PersistedTab` (see zoom-theme-ui.md "Scroll position across
  tabs and view modes"). Open and the command line accept several
  files; an already-open file switches to its tab. Closing a tab or quitting
  prompts Save/Discard/Cancel per unsaved tab. `Ctrl+Tab` / `Ctrl+Shift+Tab`
  switch tabs. Tab order is the `tabsState.tabs` array order: tabs reorder by
  drag and drop (a stationary long-press on touch screens) and with
  `Ctrl+Shift+PageUp` / `Ctrl+Shift+PageDown` on the active tab. Right-click a
  tab (Shift+F10, or keep holding on touch) for its context menu: close
  options (batch closes prompt per unsaved tab; Cancel aborts the batch),
  move left/right, copy path and reveal in the file manager; `Ctrl+W`
  closes the active tab.

### Tauri v2 Entry Point

```rust
// src-tauri/src/lib.rs
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![commands...])
        .run(tauri::generate_context!())
        .expect("error");
}

// src-tauri/src/main.rs
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    app_lib::run();
}
```

### Svelte 5 Component

```svelte
<script>
  let { name = $bindable('') } = $props();
  let doubled = $derived(name.length * 2);

  $effect(() => {
    console.log('Name changed:', name);
  });
</script>

<input bind:value={name} />
<p>Length: {doubled}</p>
```

### Calling Rust from Svelte

```svelte
<script>
  import { invoke } from '@tauri-apps/api/core';

  async function readFile(path) {
    return await invoke('read_file', { path });
  }
</script>
```

### Live Preview Pattern

```svelte
<script>
  import MarkdownIt from 'markdown-it';

  let content = $state('# Hello World');
  let html = $derived(md.render(content));

  const md = new MarkdownIt();
</script>

<textarea bind:value={content}></textarea>
<div>{@html html}</div>
```

### Markdown Syntax Levels

`src/lib/utils/markdown-levels.ts` defines a **feature-detector registry**:
each toggleable syntax feature registers a `FeatureDetector` that walks the
markdown-it token stream and returns occurrence line numbers. Named presets
(basic / github / advanced) derive their `enabledFeatures` from the registry,
so Plan 2's math detectors extend the presets automatically without touching
the engine.

- `registerFeatureDetectors(...)` — register a detector (idempotent on `id`).
- `onDetectorsChanged(cb)` — subscribe to registry changes (fires on register /
  unregister; returns an unsubscribe fn). The registry is **not complete** when
  stores first initialize: extension detectors register lazily when their
  extension module loads. Never cache a preset-derived set at module load —
  `stores/settings.svelte.ts` subscribes and re-derives `enabledFeatures` for
  preset levels (`syncPresetFeatures`) as the registry grows, and heals stale
  saved sets on load. Custom sets are user-authored and never touched.
- `analyzeContent(content)` (in `markdown-render.ts`) — parse-only analysis reusing
  the existing markdown-it singleton; no rendering.
- `findViolations(used, enabledFeatures)` — used features not in the enabled set.
- The store (`stores/markdown-levels.svelte.ts`) debounces analysis (~200 ms)
  via `$effect.root` started from `AppLayout`, so it works in all view modes
  (the Viewer is unmounted in editor-only mode).

### Code Block Copy Control (Viewer only)

- **Source comes from Markdown tokens, never the rendered DOM.** Pretty
  symbols (`Nat` → `ℕ`) and highlighting change displayed characters.
  `renderMarkdown(..., { collectCodeBlocks: true })` records each
  code-producing block's raw `token.content` (one structural trailing newline
  stripped) and stamps its `<pre>` with `data-code-copy="<id>"`. Collection is
  off by default, so exported HTML/print markup stays unchanged.
- Code-producing renderers record and stamp: the default fence path (including
  `{source}` fences), and indented `code_block` blocks. Extension-rendered
  diagrams/charts/math and author-written HTML `<pre>` are never tagged.
- `components/Viewer/code-copy.ts` wraps each marked `<pre>` in
  `.code-copy-block`, appends a real button outside the scrolling `<pre>`, and
  owns copy feedback, tooltip hookup, and tap-to-reveal. On `destroy()` it
  restores the `<pre>` to its original parent before removing the shell:
  Svelte's `{@html}` block owns the rendered nodes, and the Viewer must destroy
  these wrapping controllers **before** changing `html`/`renderKey`
  (`restoreRenderedDecorations`) — `@html` removes old nodes by walking the
  original sibling range, so wrappers still present at that moment make the
  walk stop early and leave stale blocks from the previous document behind.
- Visibility contract: hidden at rest for mouse, revealed by hover only under
  `@media (hover: hover)`, by keyboard focus (`:focus-within`), and by
  tap-to-reveal on hybrid touch screens. Touch-only devices
  (`@media (hover: none)`) keep buttons visible; `@media (any-pointer: coarse)`
  enlarges the target. The first hybrid tap reveals only; the second tap on
  the button copies.
- Styles live in `styles/viewer-code-copy.css` — never in shared
  `markdown.css`, which is imported by HTML exports.

### Block Visual PNG Download (Viewer only)

- **Source + resolved options come from render time, never the DOM.**
  `renderMarkdown(..., { collectVisuals: true })` records each rendered
  block visual (`kind`, `source`, final resolved `options`, plus Vega-Lite
  `filePath`, Mermaid `renderWidthPx`, math `cellScale`) and stamps its
  wrapper with `data-visual-id="<id>"` (`utils/visual-source.ts`). Opt-in
  only: default renders and every exporter stay byte-for-byte unchanged.
  Inline math and error blocks are never recorded.
- Recording happens in the success branches: `math_block` + `math` fence
  in `katex/math-anchors.ts` (bare `\begin{align}` environments are ordinary
  `math_block` tokens), `renderMermaid` (success cache hit only),
  `renderVegaLiteFence` (success cache hit only), and `renderSmilesFence`
  (`try` branch only). Future block extensions call `recordVisualHtml` in
  their success branch and add a `renderVisualPng` dispatch case.
- `components/Viewer/visual-actions.ts` wraps each marked block in
  `.visual-download-block`, appends the download button outside the visual
  subtree, and owns the same hover / focus / tap-to-reveal rules as code-copy.
  It restores the original DOM on `destroy()` (Svelte `{@html}` ownership) and
  is unwound alongside code-copy before each `@html` update — see the code-copy
  note above for why the ordering matters.
  `VisualDownloadDialog.svelte` is a small modal (not `ExportConfirmDialog`,
  not suppressed by `exportConfirmDismissed`) using the shared option groups
  from `export/image-options.ts`.
- Image options are persisted like export options through `OPTION_SETTING`:
  `image.rasterResolution` (`1`–`4`, default `2`) and
  `image.transparentBackground` (default `false`). Resolution labels/default
  are shared with the ODT/DOCX export dialogs; `IMAGE_OPTION_IDS` joins the
  completeness contract in `option-settings.test.ts`.
- `export/visual-png.ts` (lazily imported on confirm) re-renders from the
  collected source/options with the theme-aware standalone pipelines:
  `renderMathToPng` for math (tight display framing, ink sampled from the
  live block, cell scale folded into the font multiplier, explicit rejection
  when the 4096 px cap lowers the effective scale), Mermaid via
  `renderMermaidSvgForTypst` with the pinned render width, Vega-Lite via
  `renderVegaLiteSvgForTypst` (+ stored `baseFile`), SMILES via
  `renderSmilesSvg` — then `sniffSvgDimensions` + `rasterizeSvg`. The default
  composites the sampled Viewer background behind the PNG; the transparent
  option skips that step.
- `export/visual-download.ts` samples theme ink/background from the live DOM,
  opens the native Save dialog (`<document>-<kind>.png` in the document
  folder), and writes with `writeExportFile` (base64 binary IPC). The Viewer
  handles pending/error toasts and restores button state.
- Styles live in `styles/viewer-visual-actions.css` — never in shared
  `markdown.css`. The shell mirrors Mermaid's width/alignment and preserves
  layout cells' first/last-child margin and valign rules.

### CodeMirror Lint Pattern

```ts
import { linter, forceLinting, type Diagnostic } from "@codemirror/lint";

const levelLinter = linter((view): readonly Diagnostic[] => {
  // Read reactive state inside the closure (levelState is a $state proxy).
  return diagnostics;
});

// Re-run when the underlying state changes:
$effect(() => {
  void levelState.violations;
  if (!editorView) return;
  forceLinting(editorView);
});
```

`basicSetup` already pulls in `@codemirror/lint`'s gutter/tooltip support; we
list it as an explicit dependency for stability.

### Find and Replace (app-wide)

One find session for the active document, identical in every view mode:
`stores/find.svelte.ts` (session + search), `utils/find-matches.ts` and
`utils/visible-projection.ts` (the match model), `utils/editor-find.ts` and
`utils/viewer-find.ts` (painting), `components/Search/FindBar.svelte` (UI).

- Matches are computed ONCE over the markdown source, never per pane: a
  visible-text pass (the projection shows what the Viewer shows — `some
words` matches `**some** ~~words~~`), a literal source pass (finds syntax
  the rendered text hides, like `**bold**`), and an optional regex pass over
  the raw source. The list, its order and the counter never depend on
  `viewMode`; the mode only decides where marks are painted.
- Replace writes over `expandFrom..expandTo`: the match expanded to whole
  inline elements, so a replace can never leave orphaned `**`/`~~`/link
  markers (formatting the match cuts through is consumed — the Find bar's
  chip shows exactly what will be overwritten). Regex captures expand
  `$1`-`$9`, `$&`, `$$`.
- The session is UI state (like the CommandPalette query), not tab state: it
  survives tab switches and re-runs against the newly active document. The
  store is DOM-free; `+page.svelte` registers a `FindExecutor` (paint,
  reveal, apply edits) and starts `startFindWatcher()` — the same
  `$effect.root` pattern as the markdown-levels store.
- Editor marks come from `editor-find.ts` (decorations fed the shared list,
  never a second search). Viewer marks wrap matched text in
  `<mark class="viewer-find-hit">` and outline the containing `[data-line]`
  block for matches with no visible text. They repaint on the Viewer's
  `onRendered` (every render rebuilds the DOM) and never touch generated
  subtrees (KaTeX and diagrams measure their own DOM). Marks are
  background/outline only — no layout shift, so scroll-sync and anchors stay
  valid. They are safe because exports and print render from markdown
  tokens, never from the live viewer DOM.
- Dismissal contract: Escape closes the bar from **anywhere** — it is the
  registry command `edit.find-close`, gated on `isFindOpen()`. Escape is a
  layered dismissal key: every consumer that owns it calls `preventDefault`
  (`focusTrap` for modals, `popup` on Escape, `SelectField`, CodeMirror's
  selection collapse / completion close), and the registry skips claimed
  events — so find close takes the key only when nothing more specific did.
  Click-outside deliberately does NOT close the bar: it is a persistent
  session tool (VS Code find-widget parity), not a popover. The ✕ button
  and Escape are the only dismissals.

## Build Warnings

`vite.config.ts` filters Rollup's `UNUSED_EXTERNAL_IMPORT` out of the build output
(`ignoreUnusedExternalImports()`). This is deliberate — do not remove it as dead
config. Svelte 5's server output omits `$effect` bodies, so an npm import used
only inside `$effect` looks unused in the SSR/prerender chunk, and SvelteKit
externalizes `node_modules` there so Rollup complains. The client bundle uses
those imports fine. `npm run lint` still catches genuinely unused imports.

The filter lives in a plugin `config` hook rather than `build.rollupOptions.onwarn`
because SvelteKit's own `config` hook installs an `onwarn` and Vite's config merge
lets a plugin-supplied function replace a config-supplied one. See the comment
above `ignoreUnusedExternalImports()` for the full reasoning.

## Common Mistakes to Avoid

| Mistake                                                               | Solution                                                                                                                                                                                                          |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `let` without `$state()`                                              | Use `$state()` for reactive vars                                                                                                                                                                                  |
| `on:click` syntax                                                     | Use `onclick` (Svelte 5)                                                                                                                                                                                          |
| `<slot>`                                                              | Use `{@render children()}`                                                                                                                                                                                        |
| `&str` in async commands                                              | Use `String` (owned type)                                                                                                                                                                                         |
| Missing capability for a plugin command                               | Add the explicit `allow-*` identifier to `capabilities/default.json` — a plugin's `default` set can be **empty** (clipboard-manager's is) — and grow the surface list in `src/lib/__tests__/capabilities.test.ts` |
| Commands not registered                                               | Add to `generate_handler![]`                                                                                                                                                                                      |
| Per-document state in a new global                                    | Park it in the tab snapshot (`stores/tabs.svelte.ts`)                                                                                                                                                             |
| `fs::canonicalize` output crossing to the frontend or an OS-shell API | Use `dunce::canonicalize` — the Windows `\\?\` verbatim prefix breaks `openPath` (ShellExecute) and leaks into resolved links                                                                                     |
