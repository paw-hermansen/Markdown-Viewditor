/**
 * The highlight.js language registry — the single source of truth for which
 * grammars the app can highlight in fenced code blocks.
 *
 * Entries are lazy (dynamic imports so the entry bundle stays small — grammars
 * load as separate chunks):
 *
 * - `BUNDLED_HLJS_LANGUAGES` — grammars that ship inside
 *   `highlight.js/lib/languages/*`.
 * - `CUSTOM_HLJS_LANGUAGES` — hand-written grammars from
 *   `src/lib/highlight/grammars/` (none yet).
 *
 * `loadHljsLanguages()` (see `./load`) registers everything on the shared
 * highlight.js core, aliases last so the explicit pins below always win over
 * the grammars' own built-in aliases.
 */

export type LanguageLoader = () => Promise<{ default: unknown }>;

// --- bundled grammars -----------------------------------------------------

const BUNDLED_HLJS_LANGUAGES: Record<string, LanguageLoader> = {
  javascript: () => import("highlight.js/lib/languages/javascript"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  python: () => import("highlight.js/lib/languages/python"),
  css: () => import("highlight.js/lib/languages/css"),
  xml: () => import("highlight.js/lib/languages/xml"),
  json: () => import("highlight.js/lib/languages/json"),
  bash: () => import("highlight.js/lib/languages/bash"),
  markdown: () => import("highlight.js/lib/languages/markdown"),
  sql: () => import("highlight.js/lib/languages/sql"),
};

// --- custom grammars ------------------------------------------------------

/**
 * Hand-written grammars from `src/lib/highlight/grammars/`. Empty so far.
 */
export const CUSTOM_HLJS_LANGUAGES: Record<string, LanguageLoader> = {};

// --- aliases --------------------------------------------------------------

/**
 * Explicit fence-ID aliases, registered *after* the grammars so they always
 * win. `javascript` and `typescript` both claim `js`/`jsx`/`mjs`/`cjs`
 * as built-in aliases — without a pin, the winner is whatever registers last.
 */
const BUNDLED_HLJS_ALIASES: Record<string, string> = {
  html: "xml",
  shell: "bash",
  shellscript: "bash",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
};

/**
 * Aliases for custom grammars. Reserved fence IDs of the extension system
 * (`mermaid`, `math`, `smiles`, `smi`, `vega-lite`, `vegalite`) must never
 * appear here — extensions claim those before highlighting runs.
 */
export const CUSTOM_HLJS_ALIASES: Record<string, string> = {};

// --- merged views ---------------------------------------------------------

/** Every language the app registers (bundled first, custom overrides). */
export const HLJS_LANGUAGES: Record<string, LanguageLoader> = {
  ...BUNDLED_HLJS_LANGUAGES,
  ...CUSTOM_HLJS_LANGUAGES,
};

/** Every explicit alias the app registers (custom overrides bundled). */
export const HLJS_ALIASES: Record<string, string> = {
  ...BUNDLED_HLJS_ALIASES,
  ...CUSTOM_HLJS_ALIASES,
};
