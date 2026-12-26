import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("baml grammar", () => {
  it("colors blocks, types, meta attributes and substitutions", async () => {
    const html = await highlightText(
      "baml",
      'function Classify(text: string) -> Category {\n  prompt #"hi {{ ctx.x }}"#\n  @@assert(#"{{ ctx.y }}")\n}',
    );
    expect(html).toContain('<span class="hljs-keyword">function</span>');
    expect(html).toContain('<span class="hljs-type">string</span>');
    expect(html).toContain('<span class="hljs-type">Category</span>');
    expect(html).toContain('<span class="hljs-meta">@@assert</span>');
    expect(html).toContain('<span class="hljs-subst">{{ ctx.x }}</span>');
    expect(html).toContain('<span class="hljs-attr">text</span>');
  });

  it("swallows keywords inside comments and strings", async () => {
    const html = await highlightText(
      "baml",
      '// function note\nprompt #"function here"#',
    );
    expect(html).toContain(
      '<span class="hljs-comment">// function note</span>',
    );
    expect(html).toContain('class="hljs-string">#"function here"#');
    expect(html).not.toContain('<span class="hljs-keyword">function</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("function F()", "baml");
    expect(spans.find((s) => s.text === "function")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
