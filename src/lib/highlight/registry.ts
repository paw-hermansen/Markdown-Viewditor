/**
 * The highlight.js language registry — the single source of truth for which
 * grammars the app can highlight in fenced code blocks.
 *
 * Two kinds of entries, both in the same lazy shape (dynamic imports so the
 * entry bundle stays small — grammars load as separate chunks):
 *
 * - `BUNDLED_HLJS_LANGUAGES` — grammars that ship inside
 *   `highlight.js/lib/languages/*`, registered in batches:
 *   [original] the nine the app started with,
 *   [popular]  selected from hljs's "common" build ∩ Stack Overflow survey ∩
 *              GitHub Octoverse usage,
 *   [round2]   further languages worth having for technical documents,
 *   [technical] config/build/wire formats around them,
 *   [ai-stats] AI, statistics and formal-reasoning coverage.
 * - `CUSTOM_HLJS_LANGUAGES` — hand-written grammars from
 *   `src/lib/highlight/grammars/` (none yet; the DSL grammars are added there
 *   and listed here).
 *
 * `loadHljsLanguages()` (see `./load`) registers everything on the shared
 * highlight.js core, aliases last so the explicit pins below always win over
 * the grammars' own built-in aliases.
 */

export type LanguageLoader = () => Promise<{ default: unknown }>;

// --- bundled grammars -----------------------------------------------------

const BUNDLED_HLJS_LANGUAGES: Record<string, LanguageLoader> = {
  // [original]
  javascript: () => import("highlight.js/lib/languages/javascript"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  python: () => import("highlight.js/lib/languages/python"),
  css: () => import("highlight.js/lib/languages/css"),
  xml: () => import("highlight.js/lib/languages/xml"),
  json: () => import("highlight.js/lib/languages/json"),
  bash: () => import("highlight.js/lib/languages/bash"),
  markdown: () => import("highlight.js/lib/languages/markdown"),
  sql: () => import("highlight.js/lib/languages/sql"),

  // [popular]
  yaml: () => import("highlight.js/lib/languages/yaml"),
  java: () => import("highlight.js/lib/languages/java"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  csharp: () => import("highlight.js/lib/languages/csharp"),
  go: () => import("highlight.js/lib/languages/go"),
  rust: () => import("highlight.js/lib/languages/rust"),
  php: () => import("highlight.js/lib/languages/php"),
  ruby: () => import("highlight.js/lib/languages/ruby"),
  swift: () => import("highlight.js/lib/languages/swift"),
  kotlin: () => import("highlight.js/lib/languages/kotlin"),
  dart: () => import("highlight.js/lib/languages/dart"),
  powershell: () => import("highlight.js/lib/languages/powershell"),
  r: () => import("highlight.js/lib/languages/r"),
  lua: () => import("highlight.js/lib/languages/lua"),
  scala: () => import("highlight.js/lib/languages/scala"),
  perl: () => import("highlight.js/lib/languages/perl"),
  objectivec: () => import("highlight.js/lib/languages/objectivec"),
  vbnet: () => import("highlight.js/lib/languages/vbnet"),
  x86asm: () => import("highlight.js/lib/languages/x86asm"),
  armasm: () => import("highlight.js/lib/languages/armasm"),
  matlab: () => import("highlight.js/lib/languages/matlab"),
  groovy: () => import("highlight.js/lib/languages/groovy"),
  elixir: () => import("highlight.js/lib/languages/elixir"),
  delphi: () => import("highlight.js/lib/languages/delphi"),
  lisp: () => import("highlight.js/lib/languages/lisp"),
  erlang: () => import("highlight.js/lib/languages/erlang"),
  fortran: () => import("highlight.js/lib/languages/fortran"),
  ada: () => import("highlight.js/lib/languages/ada"),
  fsharp: () => import("highlight.js/lib/languages/fsharp"),
  ocaml: () => import("highlight.js/lib/languages/ocaml"),
  prolog: () => import("highlight.js/lib/languages/prolog"),
  diff: () => import("highlight.js/lib/languages/diff"),
  less: () => import("highlight.js/lib/languages/less"),
  scss: () => import("highlight.js/lib/languages/scss"),
  ini: () => import("highlight.js/lib/languages/ini"),
  makefile: () => import("highlight.js/lib/languages/makefile"),
  plaintext: () => import("highlight.js/lib/languages/plaintext"),
  graphql: () => import("highlight.js/lib/languages/graphql"),
  wasm: () => import("highlight.js/lib/languages/wasm"),

  // [round2]
  haskell: () => import("highlight.js/lib/languages/haskell"),
  clojure: () => import("highlight.js/lib/languages/clojure"),
  scheme: () => import("highlight.js/lib/languages/scheme"),
  sml: () => import("highlight.js/lib/languages/sml"),
  crystal: () => import("highlight.js/lib/languages/crystal"),
  nim: () => import("highlight.js/lib/languages/nim"),
  haxe: () => import("highlight.js/lib/languages/haxe"),
  d: () => import("highlight.js/lib/languages/d"),
  tcl: () => import("highlight.js/lib/languages/tcl"),
  smalltalk: () => import("highlight.js/lib/languages/smalltalk"),
  vhdl: () => import("highlight.js/lib/languages/vhdl"),
  arduino: () => import("highlight.js/lib/languages/arduino"),
  processing: () => import("highlight.js/lib/languages/processing"),
  dos: () => import("highlight.js/lib/languages/dos"),
  autohotkey: () => import("highlight.js/lib/languages/autohotkey"),
  applescript: () => import("highlight.js/lib/languages/applescript"),
  vbscript: () => import("highlight.js/lib/languages/vbscript"),
  xquery: () => import("highlight.js/lib/languages/xquery"),
  properties: () => import("highlight.js/lib/languages/properties"),
  http: () => import("highlight.js/lib/languages/http"),
  coffeescript: () => import("highlight.js/lib/languages/coffeescript"),
  livescript: () => import("highlight.js/lib/languages/livescript"),
  pony: () => import("highlight.js/lib/languages/pony"),

  // [technical]
  dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
  cmake: () => import("highlight.js/lib/languages/cmake"),
  nix: () => import("highlight.js/lib/languages/nix"),
  protobuf: () => import("highlight.js/lib/languages/protobuf"),
  thrift: () => import("highlight.js/lib/languages/thrift"),
  llvm: () => import("highlight.js/lib/languages/llvm"),
  verilog: () => import("highlight.js/lib/languages/verilog"),
  glsl: () => import("highlight.js/lib/languages/glsl"),
  latex: () => import("highlight.js/lib/languages/latex"),
  awk: () => import("highlight.js/lib/languages/awk"),
  vim: () => import("highlight.js/lib/languages/vim"),
  nginx: () => import("highlight.js/lib/languages/nginx"),
  apache: () => import("highlight.js/lib/languages/apache"),
  handlebars: () => import("highlight.js/lib/languages/handlebars"),
  twig: () => import("highlight.js/lib/languages/twig"),
  django: () => import("highlight.js/lib/languages/django"),
  bnf: () => import("highlight.js/lib/languages/bnf"),
  ebnf: () => import("highlight.js/lib/languages/ebnf"),
  abnf: () => import("highlight.js/lib/languages/abnf"),

  // [ai-stats]
  julia: () => import("highlight.js/lib/languages/julia"),
  stan: () => import("highlight.js/lib/languages/stan"),
  coq: () => import("highlight.js/lib/languages/coq"),
  sas: () => import("highlight.js/lib/languages/sas"),
  stata: () => import("highlight.js/lib/languages/stata"),
};

// --- custom grammars ------------------------------------------------------

/**
 * Hand-written grammars from `src/lib/highlight/grammars/`, mirroring the
 * bundled map's shape. [custom]
 */
export const CUSTOM_HLJS_LANGUAGES: Record<string, LanguageLoader> = {
  // [custom]
  modelfile: () => import("./grammars/modelfile"),
  smtlib: () => import("./grammars/smtlib"),
  metamath: () => import("./grammars/metamath"),
  pddl: () => import("./grammars/pddl"),
  // Held back until the Graphviz render extension decides `dot`'s display
  // policy (plan: Appendix A display-policy contract). The grammar is built
  // and CI-verified — `grammars/__tests__/dot.test.ts` self-registers it — but
  // registering it here would establish a source display that rendering
  // would later flip. It becomes the `dot {source}` implementation of the
  // render extension instead.
  // dot: () => import("./grammars/dot"),
  lean4: () => import("highlightjs-lean4"),
  mermaid: () => import("./grammars/mermaid"),
  baml: () => import("./grammars/baml"),
  gptscript: () => import("./grammars/gptscript"),
  colang: () => import("./grammars/colang"),
  lmql: () => import("./grammars/lmql"),
  isabelle: () => import("./grammars/isabelle"),
  agda: () => import("./grammars/agda"),
  idris: () => import("./grammars/idris"),
  fstar: () => import("./grammars/fstar"),
  tla: () => import("./grammars/tla"),
  clingo: () => import("./grammars/clingo"),
};

// --- aliases --------------------------------------------------------------

/**
 * Explicit fence-ID aliases, registered *after* the grammars so they always
 * win. Most aliases come from the grammars' own built-in lists (`ts`, `py`,
 * `sh`, `yml`, `toml`, `json5`, `tex`, `docker`, …) and need no entry here.
 * Entries exist for:
 *
 * - collision pins — `javascript` and `typescript` both claim `js`/`jsx`/
 *   `mjs`/`cjs`, and `ocaml`/`sml` both claim `ml`; without a pin, the winner
 *   is whatever registers last.
 * - common tags with no built-in alias (`rs`, `text`, `vimscript`, …).
 */
const BUNDLED_HLJS_ALIASES: Record<string, string> = {
  html: "xml",
  shell: "bash",
  shellscript: "bash",
  // collision pins (see above)
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ml: "ocaml",
  // no built-in alias in the grammar
  rs: "rust",
  text: "plaintext",
  txt: "plaintext",
  vimscript: "vim",
  jinja2: "django",
  octave: "matlab",
  cuda: "cpp",
};

/**
 * Aliases for custom grammars. Reserved fence IDs of the extension system
 * (`mermaid`, `math`, `smiles`, `smi`, `vega-lite`, `vegalite`) must never
 * appear here — extensions claim those before highlighting runs. Note the
 * deliberate absence of `mm` for Metamath: `mm` is highlight.js's built-in
 * alias for Objective-C++ and the alias policy skips contested tags.
 */
export const CUSTOM_HLJS_ALIASES: Record<string, string> = {
  ollama: "modelfile",
  smt: "smtlib",
  z3: "smtlib",
  co: "colang",
  lean: "lean4",
  isar: "isabelle",
  idris2: "idris",
  idr: "idris",
  fst: "fstar",
  fsti: "fstar",
  tlaplus: "tla",
  asp: "clingo",
  dlv: "clingo",
  // Held back with the `dot` grammar (Appendix A display-policy contract).
  // graphviz: "dot",
  // gv: "dot",
};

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
