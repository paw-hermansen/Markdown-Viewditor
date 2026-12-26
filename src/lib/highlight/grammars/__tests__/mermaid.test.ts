import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("mermaid grammar (source highlighting)", () => {
  it("swallows keyword-looking text inside labels", async () => {
    const html = await highlightText(
      "mermaid",
      "flowchart TD\n  start[send end of file] --> check{ok?}",
    );
    expect(html).toContain(
      '<span class="hljs-string">[send end of file]</span>',
    );
    expect(html).toContain('<span class="hljs-string">{ok?}</span>');
    expect(html).not.toContain('<span class="hljs-keyword">end</span>');
  });

  it("colors the dispatcher, comments, titles and edge labels", async () => {
    const html = await highlightText(
      "mermaid",
      "flowchart TD\n  %% note\n  a[go] -->|yes| b",
    );
    expect(html).toContain('<span class="hljs-keyword">flowchart</span>');
    expect(html).toContain('<span class="hljs-comment">%% note</span>');
    expect(html).toContain('<span class="hljs-title">a</span>');
    expect(html).toContain('<span class="hljs-string">|yes|</span>');
    expect(html).toContain('<span class="hljs-operator">--></span>');
  });

  it("highlights the reserved `end` outside labels", async () => {
    const html = await highlightText(
      "mermaid",
      "flowchart TD\n  subgraph g\n    a\n  end",
    );
    expect(html).toContain('<span class="hljs-keyword">subgraph</span>');
    expect(html).toContain('<span class="hljs-keyword">end</span>');
  });

  it("nests the config frontmatter as YAML", async () => {
    const html = await highlightText(
      "mermaid",
      "---\ntitle: My Diagram\n---\nflowchart TD",
    );
    expect(html).toContain('class="hljs-meta"');
    expect(html).toContain('<span class="hljs-attr">title:</span>');
    expect(html).toContain('<span class="hljs-keyword">flowchart</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("sequenceDiagram", "mermaid");
    expect(spans.find((s) => s.text === "sequenceDiagram")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
