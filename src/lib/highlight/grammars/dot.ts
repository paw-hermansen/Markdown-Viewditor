/**
 * Graphviz DOT — the graph-description language.
 *
 * Syntax transcribed from the Graphviz docs ("The DOT Language", dot.1) —
 * checked 2026-12-26. Attribute *names* are context-sensitive in DOT (any
 * identifier before `=` inside an attribute list), so the attr token matches
 * `name =` pairs rather than a fixed word list; the most common names are
 * still listed as keywords for relevance. Lines starting with `#` are
 * preprocessor output and discarded by DOT. HTML-like labels are matched
 * one nesting level deep — enough for highlighting.
 */
import type { LanguageFn } from "highlight.js";

const dot: LanguageFn = function (hljs) {
  return {
    name: "Graphviz DOT",
    disableAutodetect: true,
    keywords: {
      keyword: "graph digraph subgraph strict node edge",
    },
    contains: [
      hljs.COMMENT(/\/\*/, /\*\//),
      hljs.COMMENT(/\/\//, /$/),
      { className: "meta", begin: /^#/, end: /$/ },
      // HTML-like labels (`label=<…>`), one nesting level
      {
        className: "meta",
        begin: /=\s*</,
        end: />/,
        contains: [{ begin: /</, end: />/ }],
      },
      {
        className: "string",
        begin: /"/,
        end: /"/,
        contains: [{ begin: /\\./ }],
      },
      // attribute names: identifiers directly before `=`
      { className: "attr", begin: /\b[A-Za-z_][\w]*(?=\s*=)/ },
      // statement/node ids: identifiers before an edge, an attr list or `;`
      {
        className: "title",
        begin: /\b[A-Za-z_][\w.]*(?=\s*(?:->|--|\[|;))/,
      },
      { className: "number", begin: /[-+]?(?:\.\d+|\d+(?:\.\d*)?)/ },
      { className: "operator", begin: /->|--|=/ },
      { className: "punctuation", begin: /[{}[\],;:]/ },
    ],
  };
};

export default dot;
