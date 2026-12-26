import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("modelfile grammar", () => {
  it("colors commands, numbers and template substitutions", async () => {
    const html = await highlightText(
      "modelfile",
      'FROM llama3\nPARAMETER temperature 0.7\nTEMPLATE """{{ .Prompt }}"""',
    );
    expect(html).toContain('<span class="hljs-keyword">FROM</span>');
    expect(html).toContain('<span class="hljs-keyword">PARAMETER</span>');
    expect(html).toContain('<span class="hljs-number">0.7</span>');
    expect(html).toContain('<span class="hljs-subst">{{ .Prompt }}</span>');
  });

  it("swallows keywords inside comments and strings", async () => {
    const html = await highlightText(
      "modelfile",
      '# FROM comment\nSYSTEM "FROM inside"',
    );
    expect(html).toContain('<span class="hljs-comment"># FROM comment</span>');
    expect(html).toContain('<span class="hljs-string">"FROM inside"</span>');
    expect(html).not.toContain('<span class="hljs-keyword">FROM</span>');
  });

  it("keeps case-insensitive commands highlighted", async () => {
    const html = await highlightText("modelfile", "from model");
    expect(html).toContain('<span class="hljs-keyword">from</span>');
  });

  it("exports the neutral palette colour for commands", () => {
    const spans = hljsToSpans("FROM x", "modelfile");
    expect(spans.find((s) => s.text === "FROM")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });

  it("opts out of auto-detection", async () => {
    await highlightText("modelfile", "x");
    const hljs = (await import("highlight.js/lib/core")).default;
    const lang = hljs.getLanguage("modelfile") as
      { disableAutodetect?: boolean } | undefined;
    expect(lang?.disableAutodetect).toBe(true);
  });
});
