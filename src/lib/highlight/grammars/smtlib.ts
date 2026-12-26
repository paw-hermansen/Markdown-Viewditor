/**
 * SMT-LIB2 — the SMT solver input language (Z3, cvc5, …).
 *
 * Command and sort lists transcribed from the SMT-LIB standard
 * (smt-lib.org, "Commands" / "Sorts") — checked 2026-12-26. Commands are
 * matched explicitly because the keyword lexeme rules split on hyphens.
 * Single-character tokens (`!`, `_`) stay unstyled on purpose.
 */
import type { LanguageFn } from "highlight.js";

const smtlib: LanguageFn = function (hljs) {
  const COMMANDS = {
    className: "keyword",
    begin:
      /\b(?:set-logic|set-option|set-info|push|pop|check-sat|check-sat-assuming|get-model|get-value|get-assertions|get-unsat-core|get-proof|declare-const|declare-fun|declare-sort|define-fun|define-fun-rec|define-sort|assert|echo|exit|reset|reset-assertions|minimize|maximize)\b/,
  };
  return {
    name: "SMT-LIB2",
    disableAutodetect: true,
    keywords: {
      keyword: "let forall exists match",
      type: "Int Real Bool String Array Seq RegLan FloatingPoint RoundingMode",
    },
    contains: [
      hljs.COMMENT(/;/, /$/),
      COMMANDS,
      { className: "symbol", begin: /\|/, end: /\|/ },
      {
        className: "string",
        begin: /"/,
        end: /"/,
        contains: [{ begin: /""/ }],
      },
      {
        className: "number",
        begin: /#[bB][01]+|#[xX][0-9a-fA-F]+|-?\d+(?:\.\d+)?\b/,
      },
      { className: "punctuation", begin: /[()]/ },
    ],
  };
};

export default smtlib;
