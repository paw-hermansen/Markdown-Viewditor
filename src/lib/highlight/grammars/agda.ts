/**
 * Agda — the dependently typed proof language.
 *
 * Keyword list transcribed from the Agda documentation ("Language
 * Reference" / lexical syntax) — checked 2026-12-26. `{- -}` comments nest
 * (`self` contains); `{-# … #-}` pragmas and `{!! … !}` holes are matched
 * before the comment rule because both start with `{-`. Unicode binders
 * (`∀ ∃ λ`) live in the operator rule, not the keyword list: highlight.js
 * keyword matching is word-oriented and does not see symbol-only words.
 */
import type { LanguageFn } from "highlight.js";

const agda: LanguageFn = function (hljs) {
  return {
    name: "Agda",
    disableAutodetect: true,
    keywords: {
      keyword:
        "module open import data record where mutual abstract private public using renaming with rewrite postulate instance field constructor infix infixl infixr syntax macro primitive unquote unquoteDecl unquoteDef let in do",
    },
    contains: [
      // pragmas and holes first: both start with `{-`
      { className: "meta", begin: /\{-#/, end: /#-\}/ },
      { className: "literal", begin: /\{!!/, end: /!\}/ },
      hljs.COMMENT(/\{-/, /-\}/, { contains: ["self"] }),
      hljs.COMMENT(/--/, /$/),
      // types: UpperCamel names and the built-in sort symbols
      { className: "type", begin: /\b[A-Z][A-Za-z0-9_']*|[ℕℤ⊤⊥]/ },
      { className: "literal", begin: /\?[\w'.]+/ },
      {
        className: "operator",
        begin: /→|←|∀|∃|λ|∧|∨|¬|≠|≤|≥|∈|⊆|×|∘|⊎|∣|->|<-/,
      },
      { className: "punctuation", begin: /[()[\]{},;:|]/ },
    ],
  };
};

export default agda;
