/**
 * LMQL — the LLM query language (Python superset).
 *
 * Keyword and builtin lists live in `./keywords/lmql.ts` (source + date
 * there). Query operators are matched case-insensitively. Template
 * variables (`[WHO]`, `[GEN(…)]`) and `{ … }` expressions are substitutions
 * *inside strings only* — Python subscripts outside strings stay plain.
 */
import type { LanguageFn } from "highlight.js";

import { LMQL_BUILTINS, LMQL_OPS, LMQL_PY_KEYWORDS } from "./keywords/lmql";

const lmql: LanguageFn = function (hljs) {
  const SUBST = {
    variants: [
      // [GEN(max_tokens=5)]-style calls inside query strings
      { className: "subst", begin: /\[[A-Za-z_][\w]*\([^]]*\)\]/ },
      // [WHO]-style template variables
      { className: "subst", begin: /\[[A-Za-z_][\w]*\]/ },
      { className: "subst", begin: /\{/, end: /\}/ },
    ],
  };
  return {
    name: "LMQL",
    disableAutodetect: true,
    case_insensitive: true,
    keywords: {
      keyword: `${LMQL_PY_KEYWORDS} ${LMQL_OPS}`,
    },
    contains: [
      hljs.COMMENT(/#/, /$/),
      // decorators: `@lmql.query`, `@lmql.func`
      { className: "meta", begin: /@[\w.]+/ },
      {
        className: "built_in",
        begin: new RegExp(`\\b(?:${LMQL_BUILTINS.split(" ").join("|")})\\b`),
      },
      { className: "string", begin: /"""/, end: /"""/, contains: [SUBST] },
      { className: "string", begin: /'''/, end: /'''/, contains: [SUBST] },
      {
        className: "string",
        begin: /"/,
        end: /"/,
        contains: [SUBST, hljs.BACKSLASH_ESCAPE],
      },
      { className: "number", begin: /-?\d+(?:\.\d+)?\b/ },
    ],
  };
};

export default lmql;
