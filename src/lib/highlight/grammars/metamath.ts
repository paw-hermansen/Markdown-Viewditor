/**
 * Metamath — the formal-language database format (.mm).
 *
 * Statement keywords transcribed from the Metamath book ("Metamath
 * Language", set.mm conventions) — checked 2026-12-26. Comments do not
 * nest; labels are the words directly before a `$`-statement.
 */
import type { LanguageFn } from "highlight.js";

const metamath: LanguageFn = function (hljs) {
  return {
    name: "Metamath",
    disableAutodetect: true,
    contains: [
      // comments are `$( … $)` (set.mm convention) and do not nest
      hljs.COMMENT(/\$\(/, /\$\)/),
      {
        className: "keyword",
        begin: /\$(?:[cvfeapd]|[=.{}])/,
      },
      // labels: the token directly before a statement keyword
      // (`$f $e $a $p $d` — `$c`/`$v` statements and terminators have none)
      { className: "title", begin: /\b[\w.$-]+(?=\s+\$[feapd])/ },
      // proof placeholders (`?p`) and unknown steps
      { className: "variable", begin: /\?[\w.$-]+/ },
    ],
  };
};

export default metamath;
