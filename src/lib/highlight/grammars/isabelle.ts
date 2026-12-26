/**
 * Isabelle/Isar — the proof-assistant language.
 *
 * Keyword list transcribed from the Isabelle system reference ("Isar
 * Elements" / theory syntax) — checked 2026-12-26. Isabelle/ML comments
 * nest, modelled with hljs's `self` contains. `\<sym>` symbol escapes are
 * scoped as substitutions: the Isabelle symbol encoding is display sugar
 * for the glyph (the future pretty-symbol mapping is the same material).
 */
import type { LanguageFn } from "highlight.js";

const isabelle: LanguageFn = function (hljs) {
  return {
    name: "Isabelle",
    disableAutodetect: true,
    keywords: {
      keyword:
        "theory imports begin end theorem lemma corollary proposition definition abbreviation fun function primrec where apply done proof qed by using have show thus hence then also moreover ultimately obtain fix assume presume let case of in with from note interpret locale class instance datatype codatatype record typedef unfolding",
    },
    contains: [
      hljs.COMMENT(/\(\*/, /\*\)/, { contains: ["self"] }),
      // attention markers
      { className: "literal", begin: /\b(?:sorry|oops)\b/ },
      // statement names after theorem-like keywords
      {
        className: "keyword",
        begin: /\b(?:theorem|lemma|corollary|proposition)\s+/,
        end: /(?=[\s:({]|$)/,
        contains: [{ className: "title function_", begin: /[\w'.?]+/ }],
      },
      // antiquotations `@{…}`, cartouches `‹…›`, symbol escapes `\<…>`
      { className: "subst", begin: /@\{/, end: /\}/ },
      { className: "subst", begin: /‹/, end: /›/ },
      { className: "subst", begin: /\\</, end: />/ },
      // types after `::`
      {
        className: "operator",
        begin: /::\s+/,
        end: /(?=[\s)]|$)/,
        contains: [{ className: "type", begin: /[\w'.?]+/ }],
      },
      { className: "variable", begin: /\?[\w'.?]+/ },
      {
        className: "operator",
        begin: /⟹|≡|≃|⊢|∈|⊆|≤|≥|≠|∪|∩|⟶|↦|·|==>|\|/,
      },
      { className: "punctuation", begin: /[()[\]{},;:]/ },
    ],
  };
};

export default isabelle;
