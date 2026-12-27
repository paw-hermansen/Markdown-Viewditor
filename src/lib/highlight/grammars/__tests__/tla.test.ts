import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("tla grammar", () => {
  it("colors separators, keywords, statement names and operators", async () => {
    const html = await highlightText(
      "tla",
      "---- MODULE T ----\nTHEOREM Spec => []Inv\n====",
    );
    expect(html).toContain(
      '<span class="hljs-section">---- MODULE T ----</span>',
    );
    expect(html).toContain('class="hljs-keyword">THEOREM ');
    expect(html).toContain('<span class="hljs-title function_">Spec</span>');
    expect(html).toContain('<span class="hljs-operator">=></span>');
    expect(html).toContain('<span class="hljs-operator">[]</span>');
    expect(html).toContain('<span class="hljs-section">====</span>');
  });

  it("nests (* *) comments and swallows keywords inside them", async () => {
    const html = await highlightText(
      "tla",
      "(* THEOREM (* inner *) *)\\* x\nEXTENDS N",
    );
    expect(html).toContain(
      '<span class="hljs-comment">(* inner *)</span> *)</span>',
    );
    expect(html).not.toContain('<span class="hljs-keyword">THEOREM</span>');
    expect(html).toContain('<span class="hljs-keyword">EXTENDS</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("VARIABLE x", "tla");
    expect(spans.find((s) => s.text === "VARIABLE")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
