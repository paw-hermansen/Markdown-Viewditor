/**
 * Review-runner matrix — the automated half of testing/TEST-PLAN.md.
 *
 * Every `export` entry mirrors a manual S7 row ("run the app, click Export
 * as…, pick the options, eyeball the file"): the runner runs the same
 * export with the same options and gates the artifact mechanically, then a
 * human reviews the rendered contact sheet instead of driving dialogs.
 * `render` entries cover the S1/S2/S2b walkthroughs (screenshots + the
 * structural checks in checks.mjs).
 *
 * Keep `plan` in step with TEST-PLAN.md row numbers.
 */

/** Theme catalog — id → the CSS file the app injects + its kind. */
export const THEMES = {
  "atom-one-light": {
    type: "light",
    cssFile: "src/lib/styles/highlight/atom-one-light.css",
  },
  "atom-one-dark": {
    type: "dark",
    cssFile: "src/lib/styles/highlight/atom-one-dark.css",
  },
  "github-light": {
    type: "light",
    cssFile: "src/lib/styles/highlight/github-light.css",
  },
  "github-dark": {
    type: "dark",
    cssFile: "src/lib/styles/highlight/github-dark.css",
  },
  "printer-friendly": {
    type: "light",
    cssFile: "src/lib/styles/highlight/printer-friendly.css",
  },
  // Custom themes from docs/themes (TEST-PLAN 7.12f, 2.10).
  winter: { type: "light", cssFile: "docs/themes/Winter.css" },
  fall: { type: "dark", cssFile: "docs/themes/Fall.css" },
};

/** Artifact extension per exporter id. */
export const EXPORTER_EXT = {
  html: "html",
  "html-bundle": "zip",
  odt: "odt",
  docx: "docx",
  "typst-pdf": "pdf",
};

/** Fixture → whether its expected live in checks.mjs's structure table. */
export const FIXTURES = {
  rendering: "testing/Rendering-All.md",
  mathchem: "testing/MathChemMermaid-All.md",
  vega: "testing/VegaLite-All.md",
  layout: "docs/Layout.md",
  mathlayout: "testing/MathLayout-PdfRegressions.md",
  smiles: "docs/Smiles.md",
  skill: "testing/SKILL.md",
  languages: "testing/Highlight-Languages.md",
};

/**
 * Export entries. `options` are the confirm dialog's values exactly as the
 * app resolves them (ids from src/lib/export/option-ids.ts).
 * `zoomLeak: true` runs the entry twice — render + export at harness zoom
 * 1 and 2 — and byte-compares the artifacts (TEST-PLAN 7.2).
 */
export const EXPORTS = [
  // ── HTML / Bundle ────────────────────────────────────────────────────
  {
    id: "7.2-html-rendering-light",
    plan: "7.2",
    fixture: "rendering",
    exporter: "html",
    theme: "atom-one-light",
    options: {},
    zoomLeak: true,
  },
  {
    id: "7.2-html-rendering-dark",
    plan: "7.2",
    fixture: "rendering",
    exporter: "html",
    theme: "atom-one-dark",
    options: {},
  },
  {
    id: "7.3-bundle-rendering",
    plan: "7.3",
    fixture: "rendering",
    exporter: "html-bundle",
    theme: "atom-one-light",
    options: {},
  },

  // ── ODT (TEST-PLAN 7.4–7.6) ─────────────────────────────────────────
  {
    id: "7.4-odt-mathchem-default",
    webkit: true,
    plan: "7.4",
    fixture: "mathchem",
    exporter: "odt",
    theme: "atom-one-light",
    options: {},
    zoomLeak: true,
  },
  {
    id: "7.4b-odt-rendering",
    plan: "7.4b",
    fixture: "rendering",
    exporter: "odt",
    theme: "atom-one-light",
    options: {},
  },
  {
    id: "7.4c-odt-vega-dark",
    webkit: true,
    plan: "7.4c",
    fixture: "vega",
    exporter: "odt",
    theme: "atom-one-dark",
    options: {},
  },
  {
    id: "7.4d-odt-mathchem-raster-dark",
    webkit: true,
    plan: "7.4d",
    fixture: "mathchem",
    exporter: "odt",
    theme: "atom-one-dark",
    options: {
      "odt.rasterizeMath": true,
      "odt.rasterizeSvg": true,
      "odt.rasterResolution": 1,
    },
  },
  {
    id: "7.4e-odt-mathchem-diagram-themes-on",
    plan: "7.4e",
    fixture: "mathchem",
    exporter: "odt",
    theme: "atom-one-dark",
    options: { "odt.diagramThemes": true },
  },
  {
    id: "7.4e-odt-mathchem-diagram-themes-off",
    plan: "7.4e",
    fixture: "mathchem",
    exporter: "odt",
    theme: "atom-one-dark",
    options: { "odt.diagramThemes": false },
  },
  {
    id: "7.5-odt-mathchem-raster-1x",
    plan: "7.5",
    fixture: "mathchem",
    exporter: "odt",
    theme: "atom-one-light",
    options: {
      "odt.rasterizeMath": true,
      "odt.rasterizeSvg": true,
      "odt.rasterResolution": 1,
    },
  },
  {
    id: "7.5-odt-mathchem-raster-2x",
    plan: "7.5",
    fixture: "mathchem",
    exporter: "odt",
    theme: "atom-one-light",
    options: {
      "odt.rasterizeMath": true,
      "odt.rasterizeSvg": true,
      "odt.rasterResolution": 2,
    },
  },
  {
    id: "7.6-odt-rendering-no-frontmatter",
    plan: "7.6",
    fixture: "rendering",
    exporter: "odt",
    theme: "atom-one-light",
    options: { "odt.includeFrontmatter": false },
  },

  // ── DOCX (TEST-PLAN 7.9–7.11) ───────────────────────────────────────
  {
    id: "7.9-docx-mathchem-default",
    webkit: true,
    plan: "7.9",
    fixture: "mathchem",
    exporter: "docx",
    theme: "atom-one-light",
    options: {},
    zoomLeak: true,
  },
  {
    id: "7.10-docx-mathchem-raster-3x",
    webkit: true,
    plan: "7.10",
    fixture: "mathchem",
    exporter: "docx",
    theme: "atom-one-light",
    options: {
      "docx.rasterizeMath": true,
      "docx.rasterResolution": 3,
    },
  },
  {
    id: "7.10b-docx-mathchem-vector",
    plan: "7.10b",
    fixture: "mathchem",
    exporter: "docx",
    theme: "atom-one-light",
    options: { "docx.rasterizeSvg": false },
  },
  {
    id: "7.11-docx-rendering",
    plan: "7.11",
    fixture: "rendering",
    exporter: "docx",
    theme: "atom-one-light",
    options: { "docx.includeFrontmatter": true },
  },
  {
    id: "7.11b-docx-vega-dark",
    plan: "7.11b",
    fixture: "vega",
    exporter: "docx",
    theme: "atom-one-dark",
    options: {},
  },
  {
    id: "7.12e-docx-smiles",
    plan: "7.12e",
    fixture: "smiles",
    exporter: "docx",
    theme: "atom-one-light",
    options: {},
  },

  // ── PDF (TEST-PLAN 7.12–7.14) ───────────────────────────────────────
  {
    id: "7.12-pdf-mathchem-theme-light",
    webkit: true,
    plan: "7.12",
    fixture: "mathchem",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: {
      "typst-pdf.style": "theme",
      "typst-pdf.headerFooter": "pages",
      "typst-pdf.includeFrontmatter": true,
    },
    zoomLeak: true,
  },
  {
    id: "7.12b-pdf-mathchem-theme-dark",
    plan: "7.12b",
    fixture: "mathchem",
    exporter: "typst-pdf",
    theme: "atom-one-dark",
    options: {
      "typst-pdf.style": "theme",
      "typst-pdf.headerFooter": "pages",
    },
  },
  {
    id: "7.12b-pdf-mathchem-printer-friendly",
    plan: "7.12b",
    fixture: "mathchem",
    exporter: "typst-pdf",
    theme: "printer-friendly",
    options: {
      "typst-pdf.style": "theme",
      "typst-pdf.headerFooter": "pages",
    },
  },
  {
    id: "7.12c-pdf-rendering-no-frontmatter",
    plan: "7.12c",
    fixture: "rendering",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: {
      "typst-pdf.style": "theme",
      "typst-pdf.includeFrontmatter": false,
    },
  },
  {
    id: "7.12d-pdf-rendering",
    plan: "7.12d",
    fixture: "rendering",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: { "typst-pdf.style": "theme", "typst-pdf.headerFooter": "pages" },
  },
  {
    id: "7.12e-pdf-smiles",
    plan: "7.12e",
    fixture: "smiles",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: { "typst-pdf.style": "theme", "typst-pdf.headerFooter": "pages" },
  },
  {
    id: "7.12f-pdf-rendering-winter",
    plan: "7.12f",
    fixture: "rendering",
    exporter: "typst-pdf",
    theme: "winter",
    options: { "typst-pdf.style": "theme", "typst-pdf.headerFooter": "pages" },
  },
  {
    id: "7.14-pdf-header-none",
    plan: "7.14",
    fixture: "rendering",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: { "typst-pdf.style": "theme", "typst-pdf.headerFooter": "none" },
  },
  {
    id: "7.14-pdf-header-full",
    plan: "7.14",
    fixture: "rendering",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: { "typst-pdf.style": "theme", "typst-pdf.headerFooter": "full" },
  },

  // ── Layout blocks across every format (TEST-PLAN 7.16) ──────────────
  {
    id: "7.16-html-layout",
    plan: "7.16",
    fixture: "layout",
    exporter: "html",
    theme: "atom-one-light",
    options: {},
  },
  {
    id: "7.16-odt-layout",
    plan: "7.16",
    fixture: "layout",
    exporter: "odt",
    theme: "atom-one-light",
    options: {},
  },
  {
    id: "7.16-docx-layout",
    plan: "7.16",
    fixture: "layout",
    exporter: "docx",
    theme: "atom-one-light",
    options: {},
  },
  {
    id: "7.16-pdf-layout",
    webkit: true,
    plan: "7.16",
    fixture: "layout",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: { "typst-pdf.style": "theme", "typst-pdf.headerFooter": "pages" },
  },
  // Math/layout PDF regression fixture (Examples 1–6).
  {
    id: "7.16-pdf-mathlayout",
    webkit: true,
    plan: "7.16",
    fixture: "mathlayout",
    exporter: "typst-pdf",
    theme: "atom-one-light",
    options: { "typst-pdf.style": "theme", "typst-pdf.headerFooter": "pages" },
  },
  {
    id: "7.16-odt-mathlayout-raster",
    plan: "7.16",
    fixture: "mathlayout",
    exporter: "odt",
    theme: "atom-one-light",
    options: { "odt.rasterizeMath": true },
  },
  {
    id: "7.16-docx-mathlayout-raster",
    plan: "7.16",
    fixture: "mathlayout",
    exporter: "docx",
    theme: "atom-one-light",
    options: { "docx.rasterizeMath": true },
  },
];

/**
 * Render entries (walkthroughs): the fixture × theme combinations the plan
 * has a human read through. The runner screenshots the rendered document
 * and runs the structural checks in checks.mjs.
 */
export const RENDERS = [
  { id: "1.7-rendering", plan: "1.7", fixture: "rendering", theme: "atom-one-light" },
  { id: "1.7-rendering-dark", plan: "1.7", fixture: "rendering", theme: "atom-one-dark" },
  { id: "1.11-skill", plan: "1.11", fixture: "skill", theme: "atom-one-light" },
  { id: "2.2-mathchem", plan: "2.2", fixture: "mathchem", theme: "atom-one-light" },
  { id: "2.2-mathchem-dark", plan: "2.2", fixture: "mathchem", theme: "atom-one-dark" },
  { id: "2.6-vega", plan: "2.6", fixture: "vega", theme: "atom-one-light" },
  { id: "2.6-vega-dark", plan: "2.6", fixture: "vega", theme: "atom-one-dark" },
  { id: "2b.1-layout", plan: "2b.1", fixture: "layout", theme: "atom-one-light" },
  { id: "2.2-mathlayout", plan: "2.2", fixture: "mathlayout", theme: "atom-one-light" },
  // S0 "Language highlighting": the full fence corpus, in both skins and one
  // custom theme — the review sheet's pages for "every block shows token
  // colours".
  { id: "s0-languages", plan: "S0", fixture: "languages", theme: "atom-one-light" },
  { id: "s0-languages-dark", plan: "S0", fixture: "languages", theme: "atom-one-dark" },
  { id: "s0-languages-winter", plan: "S0", fixture: "languages", theme: "winter" },
];

/**
 * Comparative gates that need two artifacts (run by run.mjs once every
 * entry has produced its output). `size` asserts A's file is smaller than
 * B's (raster resolution ladder); `metrics` compares a numeric gate metric
 * (e.g. embedded-image count) captured by gates.mjs.
 */
export const COMPARISONS = [
  {
    id: "7.5-raster-resolution-ladder",
    plan: "7.5",
    kind: "size",
    a: "7.5-odt-mathchem-raster-1x",
    b: "7.5-odt-mathchem-raster-2x",
  },
  {
    id: "7.4d-raster-embeds-more-images",
    plan: "7.4d",
    kind: "metric",
    metric: "drawImage",
    a: "7.4-odt-mathchem-default",
    b: "7.4d-odt-mathchem-raster-dark",
  },
  {
    id: "7.10-docx-raster-math-no-omml",
    plan: "7.10",
    kind: "metric",
    metric: "omml",
    a: "7.10-docx-mathchem-raster-3x",
    b: "7.9-docx-mathchem-default",
  },
];
