/**
 * Colang — the conversational-flow DSL (Rasa, 2.0 with the 1.0 legacy
 * surface).
 *
 * Keyword list lives in `./keywords/colang.ts` (source + date there).
 * Flow names after `define flow` read as function titles (scoped wrapper +
 * nested title, the pattern used in `pddl.ts`); `...` filler lines read as
 * comments.
 */
import type { LanguageFn } from "highlight.js";

import { COLANG_KEYWORDS } from "./keywords/colang";

const colang: LanguageFn = function (hljs) {
  return {
    name: "Colang",
    disableAutodetect: true,
    keywords: {
      keyword: COLANG_KEYWORDS,
    },
    contains: [
      hljs.COMMENT(/#/, /$/),
      // `...` filler lines
      { className: "comment", begin: /^\s*\.\.\.\s*$/ },
      // `define flow name` — the flow name reads as a function title
      {
        className: "keyword",
        begin: /\bdefine\s+flow\s+/,
        end: /(?=[\s#]|$)/,
        contains: [{ className: "title function_", begin: /[\w-]+/ }],
      },
      { className: "string", begin: /"""/, end: /"""/ },
      { className: "string", begin: /'''/, end: /'''/ },
      {
        className: "string",
        begin: /"/,
        end: /"/,
        contains: [hljs.BACKSLASH_ESCAPE],
      },
    ],
  };
};

export default colang;
