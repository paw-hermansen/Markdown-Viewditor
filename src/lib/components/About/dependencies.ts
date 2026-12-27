/**
 * Third-party dependency attributions shown in the About dialog's
 * "Dependencies" tab.
 *
 * Drift guard: `src/lib/__tests__/license-coverage.test.ts` asserts that this
 * list and the `##` headings of THIRD-PARTY-LICENSES.md stay in sync with each
 * other and cover every shipped dependency (package.json runtime deps and
 * src-tauri/Cargo.toml `[dependencies]`, all target platforms) plus the
 * documented non-dependency entries (vendored / transitive / bundled). When
 * adding or removing a dependency, update both lists and the test's mapping.
 */

export interface ThirdPartyDependency {
  /** Package or project name; combined entries use `a / b` (split in the test). */
  name: string;
  license: string;
  copyright: string;
  url: string;
}

export const dependencies: ThirdPartyDependency[] = [
  {
    name: "Tauri v2",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://tauri.app",
  },
  {
    name: "@tauri-apps/api",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://tauri.app",
  },
  {
    name: "tauri-plugin-single-instance",
    license: "MIT / Apache-2.0",
    copyright: "The Tauri Programme in the Commons Conservancy",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "tauri-plugin-fs",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "tauri-plugin-dialog",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "tauri-plugin-clipboard-manager",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "@tauri-apps/plugin-clipboard-manager",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "tauri-plugin-store",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "tauri-plugin-opener",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "tauri-plugin-updater",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "tauri-plugin-process",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "@tauri-apps/plugin-dialog",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "@tauri-apps/plugin-opener",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "@tauri-apps/plugin-store",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "@tauri-apps/plugin-updater",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "@tauri-apps/plugin-process",
    license: "MIT / Apache-2.0",
    copyright: "Tauri Apps Contributors",
    url: "https://github.com/tauri-apps/plugins-workspace",
  },
  {
    name: "Svelte",
    license: "MIT",
    copyright: "Svelte Contributors",
    url: "https://svelte.dev",
  },
  {
    name: "SvelteKit",
    license: "MIT",
    copyright: "Svelte Contributors",
    url: "https://kit.svelte.dev",
  },
  {
    name: "Vite",
    license: "MIT",
    copyright: "Evan You",
    url: "https://vitejs.dev",
  },
  {
    name: "TypeScript",
    license: "Apache-2.0",
    copyright: "Microsoft Corp.",
    url: "https://www.typescriptlang.org",
  },
  {
    name: "CodeMirror 6",
    license: "MIT",
    copyright: "Marijn Haverbeke et al.",
    url: "https://codemirror.net",
  },
  {
    name: "markdown-it",
    license: "MIT",
    copyright: "Vitaly Puzrin, Alex Kocharin",
    url: "https://github.com/markdown-it/markdown-it",
  },
  {
    name: "markdown-it-highlightjs",
    license: "Unlicense",
    copyright: "Valérian Galliat",
    url: "https://github.com/valeriangalliat/markdown-it-highlightjs",
  },
  {
    name: "markdown-it-task-lists",
    license: "ISC",
    copyright: "Revin Guillen",
    url: "https://github.com/revin/markdown-it-task-lists",
  },
  {
    name: "mermaid",
    license: "MIT",
    copyright: "Knut Sveidqvist",
    url: "https://github.com/mermaid-js/mermaid",
  },
  {
    name: "smiles-drawer",
    license: "MIT",
    copyright: "GDB / Reymond Research Group",
    url: "https://github.com/reymond-group/smilesDrawer",
  },
  {
    name: "vega",
    license: "BSD 3-Clause",
    copyright: "University of Washington Interactive Data Lab",
    url: "https://vega.github.io",
  },
  {
    name: "vega-lite",
    license: "BSD 3-Clause",
    copyright: "University of Washington Interactive Data Lab",
    url: "https://vega.github.io/vega-lite/",
  },
  {
    name: "vega-interpreter",
    license: "BSD 3-Clause",
    copyright: "University of Washington Interactive Data Lab",
    url: "https://github.com/vega/vega",
  },
  {
    name: "chroma-js",
    license: "BSD 3-Clause",
    copyright: "Gregor Aisch",
    url: "https://github.com/gka/chroma.js",
  },
  {
    name: "markdown-it-footnote",
    license: "MIT",
    copyright: "Vitaly Puzrin, Alex Kocharin",
    url: "https://github.com/markdown-it/markdown-it-footnote",
  },
  {
    name: "markdown-it-mark",
    license: "MIT",
    copyright: "Vitaly Puzrin, Alex Kocharin",
    url: "https://github.com/markdown-it/markdown-it-mark",
  },
  {
    name: "markdown-it-anchor",
    license: "Unlicense",
    copyright: "Valérian Galliat",
    url: "https://github.com/valeriangalliat/markdown-it-anchor",
  },
  {
    name: "js-yaml",
    license: "MIT",
    copyright: "Vitaly Puzrin",
    url: "https://github.com/nodeca/js-yaml",
  },
  {
    name: "highlight.js",
    license: "BSD 3-Clause",
    copyright: "Ivan Sagalaev",
    url: "https://highlightjs.org",
  },
  {
    name: "highlightjs-lean4",
    license: "Apache-2.0",
    copyright:
      "Copyright 2026 CyberChitta; derived from vscode-lean4 (Copyright the Lean FRO and contributors)",
    url: "https://github.com/cyberchitta/highlightjs-lean4",
  },
  {
    name: "html2canvas-pro",
    license: "MIT",
    copyright:
      "2024-present yorickshan and html2canvas-pro contributors (fork of html2canvas by Niklas von Hertzen)",
    url: "https://github.com/yorickshan/html2canvas-pro",
  },
  {
    name: "serde",
    license: "MIT / Apache-2.0",
    copyright: "The Rust Project Developers",
    url: "https://serde.rs",
  },
  {
    name: "serde_json",
    license: "MIT / Apache-2.0",
    copyright: "The Rust Project Developers",
    url: "https://github.com/serde-rs/json",
  },
  {
    name: "thiserror",
    license: "MIT / Apache-2.0",
    copyright: "David Tolnay",
    url: "https://github.com/dtolnay/thiserror",
  },
  {
    name: "KaTeX",
    license: "MIT",
    copyright: "Khan Academy",
    url: "https://katex.org",
  },
  {
    name: "@vscode/markdown-it-katex",
    license: "MIT",
    copyright: "Microsoft Corp.",
    url: "https://github.com/microsoft/vscode-markdown-it-katex",
  },
  {
    name: "mhchem (KaTeX contrib)",
    license: "Apache-2.0",
    copyright: "Martin Hensel, MathJax Consortium",
    url: "https://github.com/mhchem/MathJax-mhchem",
  },
  {
    name: "jszip",
    license: "MIT / GPL-3.0",
    copyright:
      "Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso",
    url: "https://github.com/Stuk/jszip",
  },
  {
    name: "mime_guess",
    license: "MIT",
    copyright: "Austin Bonander",
    url: "https://github.com/abonander/mime_guess",
  },
  {
    name: "percent-encoding",
    license: "MIT / Apache-2.0",
    copyright: "The rust-url developers",
    url: "https://github.com/servo/rust-url",
  },
  {
    name: "base64",
    license: "MIT / Apache-2.0",
    copyright: "Alice Maz",
    url: "https://github.com/marshallpierce/rust-base64",
  },
  {
    name: "dunce",
    license: "CC0-1.0 / MIT-0 / Apache-2.0",
    copyright: "Kornel",
    url: "https://gitlab.com/kornelski/dunce",
  },
  {
    name: "open",
    license: "MIT",
    copyright: "Sebastian Thiel",
    url: "https://github.com/Byron/open-rs",
  },
  {
    name: "ashpd",
    license: "MIT",
    copyright: "Bilal Elmoussaoui",
    url: "https://github.com/bilelmoussaoui/ashpd",
  },
  {
    name: "raw-window-handle",
    license: "MIT / Apache-2.0 / Zlib",
    copyright: "Osspial",
    url: "https://github.com/rust-windowing/raw-window-handle",
  },
  {
    name: "webview2-com",
    license: "MIT",
    copyright: "Bill Avery",
    url: "https://github.com/wravery/webview2-rs",
  },
  {
    name: "windows",
    license: "MIT / Apache-2.0",
    copyright: "Microsoft Corp.",
    url: "https://github.com/microsoft/windows-rs",
  },
  {
    name: "resvg",
    license: "Apache-2.0 / MIT",
    copyright: "the Resvg Authors",
    url: "https://github.com/linebender/resvg",
  },
  {
    name: "usvg",
    license: "Apache-2.0 / MIT",
    copyright: "the Resvg Authors",
    url: "https://github.com/linebender/resvg",
  },
  {
    name: "tiny-skia",
    license: "BSD 3-Clause",
    copyright: "Google Inc., Yevhenii Reizner",
    url: "https://github.com/linebender/tiny-skia",
  },
  {
    name: "objc2",
    license: "MIT",
    copyright: "Mads Marquart",
    url: "https://github.com/madsmtm/objc2",
  },
  {
    name: "objc2-web-kit",
    license: "MIT / Apache-2.0 / Zlib",
    copyright: "Mads Marquart",
    url: "https://github.com/madsmtm/objc2",
  },
  {
    name: "objc2-foundation",
    license: "MIT",
    copyright: "Mads Marquart",
    url: "https://github.com/madsmtm/objc2",
  },
  {
    name: "block2",
    license: "MIT",
    copyright: "Mads Marquart",
    url: "https://github.com/madsmtm/objc2",
  },
  {
    name: "objc2-app-kit",
    license: "MIT / Apache-2.0 / Zlib",
    copyright: "Mads Marquart",
    url: "https://github.com/madsmtm/objc2",
  },
  {
    name: "objc2-pdf-kit",
    license: "MIT / Apache-2.0 / Zlib",
    copyright: "Mads Marquart",
    url: "https://github.com/madsmtm/objc2",
  },
  {
    name: "typst / typst-pdf / typst-assets",
    license: "MIT / Apache-2.0",
    copyright: "The Typst Project Developers",
    url: "https://typst.app",
  },
  {
    name: "fontdb",
    license: "MIT / Apache-2.0",
    copyright: "Yevhenii Reizner",
    url: "https://github.com/RazrFalcon/fontdb",
  },
  {
    name: "Feather Icons",
    license: "MIT",
    copyright: "Cole Bemis",
    url: "https://feathericons.com",
  },
  {
    name: "Viewditor Symbols (DejaVu Sans Mono subset)",
    license: "Bitstream Vera / DejaVu (public domain changes)",
    copyright:
      "Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved.; DejaVu changes are in public domain",
    url: "https://dejavu-fonts.github.io/",
  },
];
