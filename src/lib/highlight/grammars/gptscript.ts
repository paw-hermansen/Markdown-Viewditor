/**
 * GPTScript — the agent-scripting DSL.
 *
 * Header-field list lives in `./keywords/gptscript.ts` (source + date
 * there). Body prose stays unhighlighted on purpose: GPTScript bodies are
 * natural language, and colouring words there would be noise. What gets
 * colour: step separators, header fields, `${…}` substitutions (including
 * `${!command}`), `!`-command lines and comments.
 */
import type { LanguageFn } from "highlight.js";

import { GPTSCRIPT_KEYS } from "./keywords/gptscript";

const gptscript: LanguageFn = function (hljs) {
  return {
    name: "GPTScript",
    disableAutodetect: true,
    contains: [
      // step separators
      { className: "section", begin: /^---\s*$/ },
      hljs.COMMENT(/#\(/, /\)#/),
      hljs.COMMENT(/#/, /$/),
      // `${var}`, `${!command}`, `${env.NAME}` substitutions
      { className: "subst", begin: /\$\{/, end: /\}/ },
      // numeric header values (`temperature: 0.7`)
      { className: "number", begin: /-?\d+(?:\.\d+)?\b/ },
      // `!`-prefixed shell command lines
      { className: "meta", begin: /^\s*!(?=\S)/, end: /$/ },
      // step header fields (`name: …`) at line start
      {
        className: "attr",
        begin: new RegExp(
          `^\\s*(?:${GPTSCRIPT_KEYS.split(" ").join("|")})(?=\\s*:)`,
        ),
      },
    ],
  };
};

export default gptscript;
