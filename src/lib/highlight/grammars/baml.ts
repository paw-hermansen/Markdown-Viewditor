/**
 * BAML — the prompt-function DSL (BoundaryML).
 *
 * Keyword lists live in `./keywords/baml.ts` (source + date there — the
 * language moves fast). Scopes follow the plan: comments, `@attr`/`@@attr`
 * meta, `"…"` and raw `#"…"#` strings with `{{ … }}` substitutions, type
 * names (primitives and UpperCamel references), `name: Type` parameters.
 */
import type { LanguageFn } from "highlight.js";

import { BAML_KEYWORDS, BAML_TYPES } from "./keywords/baml";

const baml: LanguageFn = function (hljs) {
  const SUBST = {
    className: "subst",
    begin: /\{\{/,
    end: /\}\}/,
  };
  return {
    name: "BAML",
    disableAutodetect: true,
    keywords: {
      keyword: BAML_KEYWORDS,
      type: BAML_TYPES,
    },
    contains: [
      hljs.COMMENT(/\/\*/, /\*\//),
      hljs.COMMENT(/\/\//, /$/),
      // `@attr` field attributes and `@@attr` block attributes
      { className: "meta", begin: /@{1,2}[\w-]+/ },
      // raw strings `#"…"#` first so they win over normal strings
      { className: "string", begin: /#"/, end: /"#/, contains: [SUBST] },
      {
        className: "string",
        begin: /"/,
        end: /"/,
        contains: [SUBST, hljs.BACKSLASH_ESCAPE],
      },
      SUBST,
      // parameters and fields named before `:` / `,`
      { className: "attr", begin: /\b[A-Za-z_][\w-]*(?=\s*[:,])/ },
      // type references (UpperCamel)
      { className: "type", begin: /\b[A-Z][A-Za-z0-9_]*\b/ },
      { className: "number", begin: /-?\d+(?:\.\d+)?\b/ },
      { className: "punctuation", begin: /[(){}[\],|<>=]/ },
    ],
  };
};

export default baml;
