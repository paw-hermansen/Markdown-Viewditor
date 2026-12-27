/**
 * Idris 2 — the dependently typed language.
 *
 * Keyword list transcribed from the Idris 2 documentation ("Syntax
 * Overview" / keywords) — checked 2026-12-26. `{- -}` comments nest
 * (`self` contains); `|||` doc comments are matched before ordinary
 * operators; `%`-directives are meta.
 */
import type { LanguageFn } from "highlight.js";

const idris: LanguageFn = function (hljs) {
  return {
    name: "Idris 2",
    disableAutodetect: true,
    keywords: {
      keyword:
        "module namespace where data record interface implementation public export private export total partial covering assert default parameters auto implicit mutual with rewrite using infix infixl infixr do let case of if then else in import open",
    },
    contains: [
      // doc comments before operators (`|||` vs `||`)
      { className: "doctag", begin: /\|\|\|/, end: /$/ },
      hljs.COMMENT(/\{-/, /-\}/, { contains: ["self"] }),
      hljs.COMMENT(/--/, /$/),
      // `%default`, `%language`, … directives
      { className: "meta", begin: /%[\w]+/ },
      { className: "type", begin: /\b[A-Z][A-Za-z0-9_']*/ },
      { className: "literal", begin: /\?[\w'.]+/ },
      { className: "operator", begin: /->|=>|:=|=|:|\||\+\+|::/ },
      { className: "punctuation", begin: /[()[\]{},;.]/ },
    ],
  };
};

export default idris;
