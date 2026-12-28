/**
 * Markdown code-block copy metadata.
 *
 * The Viewer copies a code block from the Markdown token that produced it,
 * never from the rendered DOM: pretty-symbol mode and syntax highlighting
 * change displayed characters (for example `Nat` → `ℕ`), so `textContent`
 * is not the source. Collection is opt-in at render time; exporters and the
 * default render path stay byte-for-byte unchanged.
 *
 * The renderer also stamps the code-producing `<pre>` with
 * `data-code-copy="<id>"`. The Viewer uses that marker to find only blocks
 * that actually rendered as code — extension diagrams/charts/math and raw
 * HTML `<pre>` elements are never collected or tagged.
 */

export interface CodeBlockSource {
  /** Unique within one render (the DOM is replaced wholesale on re-render). */
  id: number;
  /** Source body: one structural trailing newline removed, everything else kept. */
  source: string;
  /** Normalized fence language, or "" for language-less/indented blocks. */
  language: string;
}

export interface CodeBlockCollector {
  readonly blocks: CodeBlockSource[];
  /** Record one rendered code block and return its marker id. */
  add(content: string, languageInfo: string): number;
}

/** Structural environment surface used by the renderer helpers. */
export interface CodeBlockRenderEnv {
  codeBlockCollector?: CodeBlockCollector;
}

export function normalizeCodeBlockSource(content: string): string {
  if (content.endsWith("\r\n")) return content.slice(0, -2);
  if (content.endsWith("\n")) return content.slice(0, -1);
  return content;
}

/**
 * First token of a fence info string (`python {source}` → `python`).
 * Attribute-only strings and indented blocks normalize to "".
 */
export function normalizeCodeBlockLanguage(info: string): string {
  const raw = info.trim();
  if (!raw || raw.startsWith("{")) return "";
  const first = raw.split(/\s+/)[0] ?? "";
  if (!first || first.startsWith("{")) return "";
  return first.toLowerCase();
}

const LANGUAGE_NAMES: Record<string, string> = {
  bash: "Bash",
  c: "C",
  cpp: "C++",
  cs: "C#",
  csharp: "C#",
  css: "CSS",
  go: "Go",
  html: "HTML",
  java: "Java",
  javascript: "JavaScript",
  js: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  kotlin: "Kotlin",
  latex: "LaTeX",
  lean: "Lean",
  lean4: "Lean 4",
  lua: "Lua",
  markdown: "Markdown",
  math: "LaTeX",
  md: "Markdown",
  mermaid: "Mermaid",
  php: "PHP",
  py: "Python",
  python: "Python",
  r: "R",
  rb: "Ruby",
  rs: "Rust",
  rust: "Rust",
  scss: "SCSS",
  sh: "Shell",
  shell: "Shell",
  smiles: "SMILES",
  sql: "SQL",
  swift: "Swift",
  tex: "LaTeX",
  ts: "TypeScript",
  tsx: "TSX",
  typescript: "TypeScript",
  vega: "Vega",
  "vega-lite": "Vega-Lite",
  vegalite: "Vega-Lite",
  xml: "XML",
  yaml: "YAML",
  yml: "YAML",
  zsh: "Zsh",
};

/** Human-readable language label for tooltips/accessible names. */
export function codeLanguageLabel(language: string): string {
  if (!language) return "";
  const known = LANGUAGE_NAMES[language.toLowerCase()];
  if (known) return known;
  return language.charAt(0).toUpperCase() + language.slice(1);
}

/** Accessible name / tooltip for the idle Copy button. */
export function codeCopyLabel(language: string): string {
  const label = codeLanguageLabel(language);
  return label ? `Copy ${label} code` : "Copy code";
}

export function createCodeBlockCollector(): CodeBlockCollector {
  const blocks: CodeBlockSource[] = [];
  return {
    blocks,
    add(content, languageInfo) {
      const id = blocks.length;
      blocks.push({
        id,
        source: normalizeCodeBlockSource(content),
        language: normalizeCodeBlockLanguage(languageInfo),
      });
      return id;
    },
  };
}

const FIRST_OPENING_TAG = /<([a-zA-Z][\w-]*)(?=[\s/>])/;

/**
 * Stamp the first opening tag of rendered code HTML with
 * `data-code-copy="<id>"`. Idempotent; returns the HTML unchanged when it has
 * no opening tag (which should not happen for a code-producing renderer).
 */
export function markCodeBlockHtml(html: string, id: number): string {
  const match = FIRST_OPENING_TAG.exec(html);
  if (!match || match.index === undefined) return html;
  const firstTag = html.slice(match.index).match(/^[^>]*>/)?.[0] ?? "";
  if (/\bdata-code-copy\s*=/i.test(firstTag)) return html;
  const insertAt = match.index + match[0].length;
  return (
    html.slice(0, insertAt) + ` data-code-copy="${id}"` + html.slice(insertAt)
  );
}

/**
 * Record a rendered code block and mark its `<pre>` when collection is on.
 * No-op when collection is off, keeping the default render path untouched.
 */
export function collectCodeBlockHtml(
  html: string,
  content: string,
  languageInfo: string,
  env: CodeBlockRenderEnv,
): string {
  const collector = env.codeBlockCollector;
  if (!collector) return html;
  const id = collector.add(content, languageInfo);
  return markCodeBlockHtml(html, id);
}
