import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("fstar grammar", () => {
  it("colors options, doc comments, types and keywords", async () => {
    const html = await highlightText(
      "fstar",
      '#set-options "--fuel 2"\n/// doc\nval f : x:int -> Lemma (x >= 0)',
    );
    expect(html).toContain('<span class="hljs-meta">#set-options</span>');
    expect(html).toContain('<span class="hljs-doctag">/// doc</span>');
    expect(html).toContain('<span class="hljs-keyword">val</span>');
    expect(html).toContain('<span class="hljs-type">Lemma</span>');
    expect(html).toContain('<span class="hljs-type">int</span>');
  });

  it("nests (* *) comments without ending early", async () => {
    const html = await highlightText("fstar", "(* a (* b *) *)\nlet x = 1");
    expect(html).toContain(
      '<span class="hljs-comment">(* b *)</span> *)</span>',
    );
    expect(html).toContain('<span class="hljs-keyword">let</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("let x = 1", "fstar");
    expect(spans.find((s) => s.text === "let")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
