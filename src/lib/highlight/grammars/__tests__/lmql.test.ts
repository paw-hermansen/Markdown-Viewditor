import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("lmql grammar", () => {
  it("colors operators, builtins, decorators and string interpolation", async () => {
    const html = await highlightText(
      "lmql",
      '@lmql.query\ndef q():\n  """Q: hi [WHO]\n  A: [GEN(5)]"""\n  select WHO\n  where STOPS_AT(WHO, "x")',
    );
    expect(html).toContain('<span class="hljs-meta">@lmql.query</span>');
    expect(html).toContain('<span class="hljs-keyword">def</span>');
    expect(html).toContain('<span class="hljs-keyword">select</span>');
    expect(html).toContain('<span class="hljs-built_in">STOPS_AT</span>');
    expect(html).toContain('<span class="hljs-subst">[WHO]</span>');
    expect(html).toContain('<span class="hljs-subst">[GEN(5)]</span>');
  });

  it("swallows keywords inside comments and strings", async () => {
    const html = await highlightText("lmql", '# select now\n"""select here"""');
    expect(html).toContain('<span class="hljs-comment"># select now</span>');
    expect(html).toContain('class="hljs-string">"""select here"""');
    expect(html).not.toContain('<span class="hljs-keyword">select</span>');
  });

  it("exports the neutral palette colour for operators", () => {
    const spans = hljsToSpans("select x", "lmql");
    expect(spans.find((s) => s.text === "select")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
