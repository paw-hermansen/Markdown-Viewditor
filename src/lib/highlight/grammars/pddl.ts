/**
 * PDDL — the Planning Domain Definition Language.
 *
 * Section and connective lists transcribed from the PDDL reference
 * (Ghallab et al., "PDDL — The Planning Domain Definition Language", and
 * the IPC domain-library conventions) — checked 2026-12-26. `:`-prefixed
 * section tokens are matched explicitly: the keyword lexeme rules stop at
 * the colon. Requirement tokens (`:strips`, `:typing`, …) are read as
 * values of `:requirements`.
 */
import type { LanguageFn } from "highlight.js";

const pddl: LanguageFn = function (hljs) {
  return {
    name: "PDDL",
    disableAutodetect: true,
    keywords: {
      keyword:
        "and or not implies forall exists when assign increase decrease define either",
    },
    contains: [
      hljs.COMMENT(/;/, /$/),
      // `:action name` / `:durative-action name` / `:function name` — the
      // section token reads as keyword, the name as a function title
      // (scoped wrapper + nested title).
      {
        className: "keyword",
        begin: /:(?:durative-action|action|function)\s+/,
        end: /(?=[\s()])/,
        contains: [{ className: "title function_", begin: /[\w-]+/ }],
      },
      // requirement tokens are values of `:requirements`
      {
        className: "keyword",
        begin: /:requirements/,
        end: /(?=\))/,
        contains: [{ className: "literal", begin: /:[\w-]+/ }],
      },
      { className: "keyword", begin: /:[\w-]+/ },
      { className: "variable", begin: /\?[\w-]+/ },
      { className: "number", begin: /-?\d+(?:\.\d+)?\b/ },
      { className: "punctuation", begin: /[()]/ },
    ],
  };
};

export default pddl;
