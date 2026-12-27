import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("isabelle grammar", () => {
  it("colors keywords, statement names and attention markers", async () => {
    const html = await highlightText(
      "isabelle",
      'theorem t: "P"\n  sorry\n@{term x}',
    );
    expect(html).toContain('class="hljs-keyword">theorem ');
    expect(html).toContain('<span class="hljs-title function_">t</span>');
    expect(html).toContain('<span class="hljs-literal">sorry</span>');
    expect(html).toContain('<span class="hljs-subst">@{term x}</span>');
  });

  it("nests (* *) comments without ending early", async () => {
    const html = await highlightText(
      "isabelle",
      "(* outer (* inner *) *)\nlemma l: True",
    );
    expect(html).toContain('<span class="hljs-comment">(* inner *)</span>');
    expect(html).toContain("(* outer ");
    expect(html).toContain('class="hljs-keyword">lemma ');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("apply simp", "isabelle");
    expect(spans.find((s) => s.text === "apply")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
