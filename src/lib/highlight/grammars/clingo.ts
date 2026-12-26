/**
 * ASP/Clingo — answer set programming (Potassco/clingo, DLV).
 *
 * Directive list transcribed from the clingo guide ("Grounding" / control
 * and inference control literals) and the DLV documentation — checked
 * 2026-12-26. Aggregates are matched before the general `#`-directive rule
 * so `#count` and friends keep their own class.
 */
import type { LanguageFn } from "highlight.js";

const clingo: LanguageFn = function (hljs) {
  return {
    name: "ASP (Clingo)",
    disableAutodetect: true,
    keywords: {
      keyword: "not",
      literal: "true false",
    },
    contains: [
      hljs.COMMENT(/%/, /$/),
      hljs.COMMENT(/\/\*/, /\*\//),
      // aggregates before the general `#`-directives
      { className: "keyword", begin: /#(?:count|sum|max|min|avg)\b/ },
      {
        className: "meta",
        begin:
          /#(?:show|const|minimize|maximize|include|compute|project|heuristic|edge|theory|program|optimize)\b/,
      },
      {
        className: "string",
        begin: /"/,
        end: /"/,
        contains: [hljs.BACKSLASH_ESCAPE],
      },
      // `:-` rule operator
      { className: "operator", begin: /:-|<=|>=|!=/ },
      // intervals (`1..3`) before plain numbers
      { className: "number", begin: /-?\d+(?:\.\d+)?\.\.-?\d+(?:\.\d+)?/ },
      { className: "number", begin: /-?\d+(?:\.\d+)?/ },
      // variables are UpperCase
      { className: "variable", begin: /\b[A-Z][A-Za-z0-9_]*\b/ },
      { className: "punctuation", begin: /[(){},.;:/=]/ },
    ],
  };
};

export default clingo;
