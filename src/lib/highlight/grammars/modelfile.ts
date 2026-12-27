/**
 * Ollama Modelfile — the model-definition DSL (`Modelfile`).
 *
 * Keyword list transcribed from the Ollama docs ("Modelfile", api/modelfile.md)
 * — checked 2026-12-26. Commands are case-insensitive.
 */
import type { LanguageFn } from "highlight.js";

const modelfile: LanguageFn = function (hljs) {
  const SUBST = {
    className: "subst",
    begin: /\{\{/,
    end: /\}\}/,
  };
  return {
    name: "Modelfile",
    disableAutodetect: true,
    case_insensitive: true,
    keywords: {
      keyword:
        "FROM PARAMETER TEMPLATE SYSTEM ADAPTER LICENSE MESSAGE OVERRIDE",
    },
    contains: [
      hljs.COMMENT(/#/, /$/),
      {
        className: "string",
        begin: /"""/,
        end: /"""/,
        contains: [SUBST],
      },
      {
        className: "string",
        begin: /"/,
        end: /"/,
        contains: [SUBST, hljs.BACKSLASH_ESCAPE],
      },
      SUBST,
      { className: "literal", begin: /\b(?:true|false)\b/ },
      { className: "number", begin: /-?\d+(?:\.\d+)?\b/ },
      { className: "operator", begin: /=/ },
    ],
  };
};

export default modelfile;
