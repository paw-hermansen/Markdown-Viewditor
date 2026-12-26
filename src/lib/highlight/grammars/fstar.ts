/**
 * F* — the verification-oriented language (Project Everest).
 *
 * Keyword list transcribed from the F* tutorial / language reference
 * ("Lexical syntax" and the standard library effect names) — checked
 * 2026-12-26. `(* *)` comments nest (`self` contains); `///` doc comments
 * are matched first. `#set-options`-style options are meta.
 */
import type { LanguageFn } from "highlight.js";

const fstar: LanguageFn = function (hljs) {
  return {
    name: "F*",
    disableAutodetect: true,
    keywords: {
      keyword:
        "module namespace open include let rec in match with if then else fun function begin end new assume val type of forall exists assert assume effect total reifiable sub_effect polymonadic returns decreases",
    },
    contains: [
      { className: "doctag", begin: /\/\/\//, end: /$/ },
      hljs.COMMENT(/\(\*/, /\*\)/, { contains: ["self"] }),
      hljs.COMMENT(/\/\//, /$/),
      // options: `#set-options "--fuel 2"`
      {
        className: "meta",
        begin: /#(?:set-options|push-options|pop-options|restart-solver)\b/,
      },
      // effect names and standard types
      {
        className: "type",
        begin:
          /\b(?:Lemma|Tot|ML|Ghost|Tac|Type|int|bool|string|seq|list|unit|nat|pos)\b|\b[A-Z][A-Za-z0-9_']*/,
      },
      {
        className: "operator",
        begin: /∧|∨|¬|⇒|↔|∀|∃|⊆|∈|≤|≥|≠|\/\\|\\\/|~>|==>|<==>|=>|->/,
      },
      { className: "punctuation", begin: /[()[\]{},;:.|]/ },
    ],
  };
};

export default fstar;
