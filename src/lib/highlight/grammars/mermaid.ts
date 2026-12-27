/**
 * Mermaid — *source* highlighting for the diagram DSL (spec #15).
 *
 * `mermaid` is an extension trigger: the mermaid extension renders fences
 * with this ID, so this grammar never fires for normal fences. It serves
 * three consumers: ` {source} ` fences, the error-fallback blocks that show a
 * broken diagram's source, and the null-render fall-through in the fence
 * plugin. Tokenising only (no parsing) — `ignoreIllegals: true` keeps every
 * mistake cosmetic.
 *
 * The crux is ordering: bracketed labels must swallow their text before the
 * keyword system runs, so `end` inside `A[send end of file]` stays label
 * text. Keyword lists live in `./keywords/mermaid.ts` (source + date there).
 */
import type { LanguageFn } from "highlight.js";

import { MERMAID_KEYWORDS } from "./keywords/mermaid";

const mermaid: LanguageFn = function (hljs) {
  return {
    name: "Mermaid",
    disableAutodetect: true,
    keywords: {
      keyword: MERMAID_KEYWORDS,
      literal: "PK FK UK",
    },
    contains: [
      // diagram config frontmatter (`---` YAML `---`) — yaml highlights inside
      {
        className: "meta",
        begin: /^---\s*$/,
        end: /^---\s*$/,
        subLanguage: "yaml",
      },
      hljs.COMMENT(/%%/, /$/),
      // ER relationship arrows before the `|…|` label variant
      {
        className: "operator",
        begin: /\}o--o\{|\}o--\|\||\|\|--o\{|\|\|--o\||\|\|--\|\||\|\|--\|\{/,
      },
      // labels swallow their text — before everything that could match inside
      {
        className: "string",
        variants: [
          { begin: /\[/, end: /\]/ },
          { begin: /\(/, end: /\)/ },
          { begin: /\{/, end: /\}/ },
          { begin: />/, end: /\]/ },
          { begin: /\|/, end: /\|/ },
        ],
      },
      // node ids directly before a label
      { className: "title", begin: /\b[A-Za-z][\w-]*(?=\s*[[({>])/ },
      {
        className: "operator",
        begin: new RegExp(
          "-->>|--x|--o|-->|---|-\\\\.->|-\\\\.-|==>|==|o--o|x--x|&--&|~~~",
        ),
      },
      // gantt durations and numbers
      { className: "number", begin: /\b\d+(?:\.\d+)?[yMwdhms]?\b/ },
    ],
  };
};

export default mermaid;
