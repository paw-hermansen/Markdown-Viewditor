import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("colang grammar", () => {
  it("colors flows, keywords and utterance strings", async () => {
    const html = await highlightText(
      "colang",
      'define flow hello\n  user express greeting\n  bot say "hi"',
    );
    expect(html).toContain('class="hljs-keyword">define flow ');
    expect(html).toContain('<span class="hljs-title function_">hello</span>');
    expect(html).toContain('<span class="hljs-keyword">user</span>');
    expect(html).toContain('<span class="hljs-string">"hi"</span>');
  });

  it("swallows keywords inside comments and strings", async () => {
    const html = await highlightText(
      "colang",
      '# define flow hidden\nbot say "define flow"',
    );
    expect(html).toContain(
      '<span class="hljs-comment"># define flow hidden</span>',
    );
    expect(html).toContain('<span class="hljs-string">"define flow"</span>');
    expect(html).not.toContain('class="hljs-keyword">define flow ');
  });

  it("reads `...` filler lines as comments", async () => {
    const html = await highlightText("colang", "  ...");
    expect(html).toContain('<span class="hljs-comment">  ...</span>');
  });

  it("exports the neutral palette colour for flow headers", () => {
    const spans = hljsToSpans("define flow x", "colang");
    expect(spans.find((s) => s.text.trim() === "define flow")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
