import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("clingo grammar", () => {
  it("colors directives, aggregates, rules, variables and intervals", async () => {
    const html = await highlightText(
      "clingo",
      "#show a/1.\na :- not b.\n{ c } :- #count { X : d(X) } = 1.\np(1..3).",
    );
    expect(html).toContain('<span class="hljs-meta">#show</span>');
    expect(html).toContain('<span class="hljs-operator">:-</span>');
    expect(html).toContain('<span class="hljs-keyword">not</span>');
    expect(html).toContain('<span class="hljs-keyword">#count</span>');
    expect(html).toContain('<span class="hljs-variable">X</span>');
    expect(html).toContain('<span class="hljs-number">1..3</span>');
  });

  it("swallows keywords inside comments and strings", async () => {
    const html = await highlightText(
      "clingo",
      '% not a rule\np("not :- here").',
    );
    expect(html).toContain('<span class="hljs-comment">% not a rule</span>');
    expect(html).toContain('<span class="hljs-string">"not :- here"</span>');
    expect(html).not.toContain('<span class="hljs-keyword">not</span>');
    expect(html).not.toContain('<span class="hljs-operator">:-</span>');
  });

  it("exports the neutral palette colour for rule operators", () => {
    const spans = hljsToSpans("a :- b.", "clingo");
    expect(spans.find((s) => s.text === ":-")?.color).toBe(
      HLJS_COLORS["hljs-operator"],
    );
  });
});
