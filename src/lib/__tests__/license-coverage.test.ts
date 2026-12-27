import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dependencies as aboutDependencies } from "../components/About/dependencies";

/**
 * Drift guard for the third-party license lists. Both public lists —
 *
 *   - the About dialog's Dependencies tab (src/lib/components/About/dependencies.ts)
 *   - the `##` headings of THIRD-PARTY-LICENSES.md
 *
 * — must cover every shipped dependency and nothing else. "Shipped" is the
 * npm runtime dependencies, the src-tauri/Cargo.toml `[dependencies]` entries
 * (every target platform), plus the build toolchain listed by convention
 * (Svelte/SvelteKit/Vite/TypeScript and @tauri-apps/api, which bundles into
 * the app despite living in devDependencies). Pure test/lint tooling
 * (vitest, eslint, playwright, ...) is intentionally out of scope.
 *
 * History: `tauri-plugin-single-instance` was once dropped from
 * THIRD-PARTY-LICENSES.md as "unused", later re-added to Cargo.toml, and the
 * lists silently drifted for releases. This test turns that class of drift
 * into a red build. When adding or removing a dependency, update the two
 * lists and DEP_TO_ENTRY / EXTRA_ENTRIES here in the same change.
 */

const root = new URL("../../../", import.meta.url);
const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, root)), "utf8");

const pkg = JSON.parse(read("package.json")) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};
const cargoToml = read("src-tauri/Cargo.toml");
const licenseMd = read("THIRD-PARTY-LICENSES.md");

/** devDependencies attributed in the lists (build toolchain + bundled API). */
const LISTED_DEV_DEPENDENCIES = [
  "@tauri-apps/api",
  "svelte",
  "@sveltejs/kit",
  "vite",
  "typescript",
] as const;

/**
 * Maps a shipped dependency to the entry name under which the lists
 * attribute it. Umbrella entries cover several packages ("CodeMirror 6" for
 * the whole @codemirror/* family); combined list entries use "a / b", which
 * the tests split into individual names.
 */
const DEP_TO_ENTRY: Record<string, string> = {
  // --- npm runtime dependencies (package.json `dependencies`) ---
  "@codemirror/autocomplete": "CodeMirror 6",
  "@codemirror/commands": "CodeMirror 6",
  "@codemirror/lang-markdown": "CodeMirror 6",
  "@codemirror/language": "CodeMirror 6",
  "@codemirror/lint": "CodeMirror 6",
  "@codemirror/search": "CodeMirror 6",
  "@codemirror/state": "CodeMirror 6",
  "@codemirror/theme-one-dark": "CodeMirror 6",
  "@codemirror/view": "CodeMirror 6",
  codemirror: "CodeMirror 6",
  "@tauri-apps/plugin-clipboard-manager":
    "@tauri-apps/plugin-clipboard-manager",
  "@tauri-apps/plugin-dialog": "@tauri-apps/plugin-dialog",
  "@tauri-apps/plugin-opener": "@tauri-apps/plugin-opener",
  "@tauri-apps/plugin-process": "@tauri-apps/plugin-process",
  "@tauri-apps/plugin-store": "@tauri-apps/plugin-store",
  "@tauri-apps/plugin-updater": "@tauri-apps/plugin-updater",
  "@vscode/markdown-it-katex": "@vscode/markdown-it-katex",
  "highlight.js": "highlight.js",
  "highlightjs-lean4": "highlightjs-lean4",
  "html2canvas-pro": "html2canvas-pro",
  "js-yaml": "js-yaml",
  jszip: "jszip",
  katex: "KaTeX",
  "markdown-it": "markdown-it",
  "markdown-it-anchor": "markdown-it-anchor",
  "markdown-it-footnote": "markdown-it-footnote",
  "markdown-it-highlightjs": "markdown-it-highlightjs",
  "markdown-it-mark": "markdown-it-mark",
  "markdown-it-task-lists": "markdown-it-task-lists",
  mermaid: "mermaid",
  "smiles-drawer": "smiles-drawer",
  vega: "vega",
  "vega-interpreter": "vega-interpreter",
  "vega-lite": "vega-lite",
  // --- npm build toolchain (LISTED_DEV_DEPENDENCIES) ---
  "@tauri-apps/api": "@tauri-apps/api",
  svelte: "Svelte",
  "@sveltejs/kit": "SvelteKit",
  vite: "Vite",
  typescript: "TypeScript",
  // --- Rust runtime dependencies (src-tauri/Cargo.toml, all targets) ---
  tauri: "Tauri v2",
  "tauri-plugin-single-instance": "tauri-plugin-single-instance",
  "tauri-plugin-fs": "tauri-plugin-fs",
  "tauri-plugin-dialog": "tauri-plugin-dialog",
  "tauri-plugin-clipboard-manager": "tauri-plugin-clipboard-manager",
  "tauri-plugin-store": "tauri-plugin-store",
  "tauri-plugin-opener": "tauri-plugin-opener",
  "tauri-plugin-updater": "tauri-plugin-updater",
  "tauri-plugin-process": "tauri-plugin-process",
  serde: "serde",
  serde_json: "serde_json",
  thiserror: "thiserror",
  mime_guess: "mime_guess",
  "percent-encoding": "percent-encoding",
  base64: "base64",
  dunce: "dunce",
  open: "open",
  typst: "typst",
  "typst-pdf": "typst-pdf",
  "typst-assets": "typst-assets",
  fontdb: "fontdb",
  // Linux-only target
  resvg: "resvg",
  usvg: "usvg",
  "tiny-skia": "tiny-skia",
  ashpd: "ashpd",
  "raw-window-handle": "raw-window-handle",
  // macOS-only target
  objc2: "objc2",
  "objc2-foundation": "objc2-foundation",
  "objc2-app-kit": "objc2-app-kit",
  "objc2-pdf-kit": "objc2-pdf-kit",
  // Windows-only target
  "webview2-com": "webview2-com",
  windows: "windows",
};

/**
 * Entries that are not direct dependencies but are attributed on purpose.
 * Each carries the reason it is listed; entries without a mapping AND
 * without a reason here fail the build.
 */
const EXTRA_ENTRIES: Record<string, string> = {
  "Feather Icons": "icon paths vendored into src/lib/components/Icon.svelte",
  "mhchem (KaTeX contrib)": "ships inside the katex npm package",
  "chroma-js": "transitive runtime dependency of smiles-drawer",
  "objc2-web-kit": "transitive via wry — linked into macOS builds",
  block2: "transitive via objc2 — linked into macOS builds",
  "Viewditor Symbols (DejaVu Sans Mono subset)":
    "bundled renamed DejaVu Sans Mono symbol subset font (src/lib/styles/fonts/ViewditorSymbols.ttf)",
};

/** Every dependency that must be attributed in both lists. */
function shippedDependencies(): Set<string> {
  const names = new Set(Object.keys(pkg.dependencies));
  for (const name of LISTED_DEV_DEPENDENCIES) {
    expect(
      pkg.devDependencies[name],
      `missing devDependency "${name}"`,
    ).toBeDefined();
    names.add(name);
  }
  // Runtime `[dependencies]` entries, including target-specific sections
  // (`[target.'cfg(...)'.dependencies]`); not build- or dev-dependencies.
  let inDeps = false;
  for (const line of cargoToml.split("\n")) {
    const section = line.match(/^\[(.+)]\s*$/);
    if (section) {
      inDeps =
        section[1] === "dependencies" ||
        /^target\.'cfg\(.*\)'\.dependencies$/.test(section[1]);
      continue;
    }
    if (!inDeps) continue;
    const entry = line.match(/^([A-Za-z0-9_-]+)\s*=/);
    if (entry) names.add(entry[1]);
  }
  return names;
}

/** Combined entry names ("a / b") split into individual names. */
function splitEntries(names: Iterable<string>): Set<string> {
  return new Set(
    [...names].flatMap((name) => name.split(" / ").map((part) => part.trim())),
  );
}

const aboutNames = splitEntries(aboutDependencies.map((dep) => dep.name));
const mdNames = splitEntries(
  licenseMd
    .split("\n")
    .map((line) => line.match(/^## (.+)$/)?.[1])
    .filter((name): name is string => name !== undefined),
);

describe("third-party license list coverage", () => {
  it("maps every shipped dependency to a license entry", () => {
    for (const dep of shippedDependencies()) {
      expect(
        DEP_TO_ENTRY[dep],
        `dependency "${dep}" has no license entry mapping (add it to both lists and DEP_TO_ENTRY)`,
      ).toBeDefined();
    }
  });

  it("lists every shipped dependency in both lists", () => {
    for (const dep of shippedDependencies()) {
      const entry = DEP_TO_ENTRY[dep];
      if (entry === undefined) continue; // covered by the test above
      expect(
        aboutNames.has(entry),
        `About dialog is missing "${entry}" (dependency "${dep}")`,
      ).toBe(true);
      expect(
        mdNames.has(entry),
        `THIRD-PARTY-LICENSES.md is missing "${entry}" (dependency "${dep}")`,
      ).toBe(true);
    }
  });

  it("lists every documented non-dependency entry in both lists", () => {
    for (const [entry, reason] of Object.entries(EXTRA_ENTRIES)) {
      expect(
        aboutNames.has(entry),
        `About dialog is missing "${entry}" (${reason})`,
      ).toBe(true);
      expect(
        mdNames.has(entry),
        `THIRD-PARTY-LICENSES.md is missing "${entry}" (${reason})`,
      ).toBe(true);
    }
  });

  it("lists nothing that is not a shipped dependency or a documented extra", () => {
    const claimed = splitEntries(Object.values(DEP_TO_ENTRY));
    for (const entry of Object.keys(EXTRA_ENTRIES)) claimed.add(entry);
    for (const [list, names] of [
      ["About dialog", aboutNames],
      ["THIRD-PARTY-LICENSES.md", mdNames],
    ] as const) {
      for (const entry of names) {
        expect(
          claimed.has(entry),
          `${list} lists "${entry}", which is neither a dependency nor a documented extra (remove it or map it)`,
        ).toBe(true);
      }
    }
  });

  it("keeps the About dialog and THIRD-PARTY-LICENSES.md in sync", () => {
    expect([...aboutNames].sort()).toEqual([...mdNames].sort());
  });
});
