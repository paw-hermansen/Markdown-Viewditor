import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("gptscript grammar", () => {
  it("colors separators, header fields, substitutions and command lines", async () => {
    const html = await highlightText(
      "gptscript",
      "name: demo\n---\ntemperature: 0.7\nGreet ${env.USER} now\n!echo done",
    );
    expect(html).toContain('<span class="hljs-section">---</span>');
    expect(html).toContain('<span class="hljs-attr">name</span>');
    expect(html).toContain('<span class="hljs-subst">${env.USER}</span>');
    expect(html).toContain('<span class="hljs-meta">!echo done</span>');
    expect(html).toContain('<span class="hljs-number">0.7</span>');
  });

  it("swallows header fields inside block comments", async () => {
    const html = await highlightText("gptscript", "#( name: hidden )#\nbody");
    expect(html).toContain('class="hljs-comment">');
    expect(html).not.toContain('<span class="hljs-attr">name</span>');
  });

  it("leaves body prose unhighlighted", async () => {
    const html = await highlightText("gptscript", "Just prose words.");
    expect(html).not.toContain("<span");
  });

  it("exports the neutral palette colour for header fields", () => {
    const spans = hljsToSpans("name: demo", "gptscript");
    expect(spans.find((s) => s.text === "name")?.color).toBe(
      HLJS_COLORS["hljs-attr"],
    );
  });
});
