import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("pddl grammar", () => {
  it("colors sections, action names, variables and connectives", async () => {
    const html = await highlightText(
      "pddl",
      "(define (domain d)\n  (:requirements :strips)\n  (:action move\n    :parameters (?from - loc)\n    :effect (and (not (at ?from)))))",
    );
    expect(html).toContain('class="hljs-keyword">:action');
    expect(html).toContain('<span class="hljs-title function_">move</span>');
    expect(html).toContain('<span class="hljs-keyword">:parameters</span>');
    expect(html).toContain('<span class="hljs-variable">?from</span>');
    expect(html).toContain('<span class="hljs-keyword">and</span>');
    expect(html).toContain('<span class="hljs-keyword">not</span>');
  });

  it("reads requirement tokens as values of :requirements", async () => {
    const html = await highlightText("pddl", "(:requirements :strips :typing)");
    expect(html).toContain('class="hljs-keyword">:requirements');
    expect(html).toContain('<span class="hljs-literal">:strips</span>');
    expect(html).toContain('<span class="hljs-literal">:typing</span>');
  });

  it("swallows keywords inside comments; sections survive after", async () => {
    const html = await highlightText("pddl", "; (:action move\n(:action stay");
    expect(html).toContain('<span class="hljs-comment">; (:action move</span>');
    expect(html).toContain('class="hljs-keyword">:action');
    expect(html).toContain('<span class="hljs-title function_">stay</span>');
  });

  it("exports the neutral palette colour for section tokens", () => {
    const spans = hljsToSpans("(:action move", "pddl");
    expect(spans.find((s) => s.text.trim() === ":action")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
