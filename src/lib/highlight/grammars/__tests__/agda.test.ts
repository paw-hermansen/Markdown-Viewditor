import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("agda grammar", () => {
  it("colors pragmas, holes, types and keywords", async () => {
    const html = await highlightText(
      "agda",
      "{-# OPTIONS --safe #-}\ndata Bool : Set where\n  f : {!!}",
    );
    expect(html).toContain(
      '<span class="hljs-meta">{-# OPTIONS --safe #-}</span>',
    );
    expect(html).toContain('<span class="hljs-keyword">data</span>');
    expect(html).toContain('<span class="hljs-type">Bool</span>');
    expect(html).toContain('<span class="hljs-type">Set</span>');
    expect(html).toContain('<span class="hljs-literal">{!!}</span>');
  });

  it("nests {- -} comments without ending early", async () => {
    const html = await highlightText(
      "agda",
      "{- outer {- inner -} -}\nimport A",
    );
    expect(html).toContain(
      '<span class="hljs-comment">{- inner -}</span> -}</span>',
    );
    expect(html).toContain('<span class="hljs-keyword">import</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("module A", "agda");
    expect(spans.find((s) => s.text === "module")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
