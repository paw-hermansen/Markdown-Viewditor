import { describe, expect, it } from "vitest";
import hljs from "highlight.js/lib/core";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";
import dotGrammar from "../dot";

// The DOT grammar is held back from the app registry (display-policy
// contract — the future Graphviz render extension owns the `dot` fence ID),
// so this test registers it directly: the grammar must stay healthy while
// the app does not expose it.
hljs.registerLanguage("dot", dotGrammar);

describe("dot grammar", () => {
  it("colors graph keywords, attribute names, ids and edges", async () => {
    const html = await highlightText(
      "dot",
      'digraph G {\n  rankdir=LR;\n  node [shape=box];\n  start -> end [label="go\\nnow"];\n}',
    );
    expect(html).toContain('<span class="hljs-keyword">digraph</span>');
    expect(html).toContain('<span class="hljs-attr">rankdir</span>');
    expect(html).toContain('<span class="hljs-attr">shape</span>');
    expect(html).toContain('<span class="hljs-operator">-></span>');
    expect(html).toContain('<span class="hljs-title">start</span>');
    expect(html).toContain('<span class="hljs-string">"go\\nnow"</span>');
  });

  it("swallows keywords inside comments and strings", async () => {
    const html = await highlightText("dot", '// digraph here\nlabel="digraph"');
    expect(html).toContain('<span class="hljs-comment">// digraph here</span>');
    expect(html).toContain('<span class="hljs-string">"digraph"</span>');
    expect(html).not.toContain('<span class="hljs-keyword">digraph</span>');
  });

  it("treats #-lines as preprocessor output", async () => {
    const html = await highlightText("dot", "# digraph generated\ngraph x {}");
    expect(html).toContain(
      '<span class="hljs-meta"># digraph generated</span>',
    );
    expect(html).toContain('<span class="hljs-keyword">graph</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("digraph G", "dot");
    expect(spans.find((s) => s.text === "digraph")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
