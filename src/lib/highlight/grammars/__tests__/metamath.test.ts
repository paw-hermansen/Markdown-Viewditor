import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("metamath grammar", () => {
  it("colors statement keywords, labels and proof placeholders", async () => {
    const html = await highlightText(
      "metamath",
      "$c wff $.\nwp $f wff p $.\nproof-1 $a wff p $. ?p",
    );
    expect(html).toContain('<span class="hljs-keyword">$c</span>');
    expect(html).toContain('<span class="hljs-keyword">$f</span>');
    expect(html).toContain('<span class="hljs-title">wp</span>');
    expect(html).toContain('<span class="hljs-title">proof-1</span>');
    expect(html).toContain('<span class="hljs-variable">?p</span>');
  });

  it("swallows statement keywords inside comments", async () => {
    const html = await highlightText(
      "metamath",
      "$( $c and wff are words here $) $c ok $.",
    );
    expect(html).toContain(
      '<span class="hljs-comment">$( $c and wff are words here $)</span>',
    );
    expect(html).toContain('<span class="hljs-keyword">$c</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("$c x $.", "metamath");
    expect(spans.find((s) => s.text === "$c")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
