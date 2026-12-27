import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("idris grammar", () => {
  it("colors doc comments, directives, types and keywords", async () => {
    const html = await highlightText(
      "idris",
      "||| doc\n%default total\ninterface Show a where\n  show : a -> String",
    );
    expect(html).toContain('<span class="hljs-doctag">||| doc</span>');
    expect(html).toContain('<span class="hljs-meta">%default</span>');
    expect(html).toContain('<span class="hljs-keyword">interface</span>');
    expect(html).toContain('<span class="hljs-type">Show</span>');
    expect(html).toContain('<span class="hljs-type">String</span>');
  });

  it("nests {- -} comments without ending early", async () => {
    const html = await highlightText("idris", "{- a {- b -} -}\nmodule A");
    expect(html).toContain(
      '<span class="hljs-comment">{- b -}</span> -}</span>',
    );
    expect(html).toContain('<span class="hljs-keyword">module</span>');
  });

  it("exports the neutral palette colour for keywords", () => {
    const spans = hljsToSpans("data X", "idris");
    expect(spans.find((s) => s.text === "data")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
