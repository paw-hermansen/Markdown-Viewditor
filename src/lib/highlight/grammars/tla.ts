/**
 * TLA+ — the temporal logic of actions (Lamport).
 *
 * Keyword list transcribed from "Specifying Systems" (Summary of TLA+) and
 * the TLA+ syntax cheat sheet — checked 2026-12-26. `(* *)` comments nest
 * (`self` contains); `\*` line comments; module/section separator lines
 * (`---- MODULE T ----`, `====`) are sections. Operator names after
 * THEOREM/LEMMA/DEF read as function titles.
 */
import type { LanguageFn } from "highlight.js";

const tla: LanguageFn = function (hljs) {
  return {
    name: "TLA+",
    disableAutodetect: true,
    keywords: {
      keyword:
        "MODULE EXTENDS INSTANCE LOCAL THEOREM LEMMA COROLLARY PROOF ASSUME ASSUMPTION AXIOM DEF DEFINE RECURSIVE VARIABLES VARIABLE CONSTANTS CONSTANT CHOOSE ENABLED UNCHANGED WF SF SUBSET UNION DOMAIN BY QED OMITTED LAMBDA LET IN IF THEN ELSE CASE OTHER",
    },
    contains: [
      // separator lines before anything else
      { className: "section", begin: /^[-=]{4,}.*$/ },
      hljs.COMMENT(/\\\*/, /$/),
      hljs.COMMENT(/\(\*/, /\*\)/, { contains: ["self"] }),
      // names after THEOREM/LEMMA/DEF
      {
        className: "keyword",
        begin: /\b(?:THEOREM|LEMMA|COROLLARY|DEF)\s+/,
        end: /(?=[\s:=()!]|$)/,
        contains: [{ className: "title function_", begin: /[\w!_']+/ }],
      },
      {
        className: "operator",
        begin:
          /\[\]|<>|~>|=>|==>|\|=|\*\*|!!|\+\+|∈|⊆|∧|∨|¬|⇒|∀|∃|≜|·|↦|×|≤|≥|≠/,
      },
      { className: "punctuation", begin: /[()[\]{},;:]/ },
    ],
  };
};

export default tla;
