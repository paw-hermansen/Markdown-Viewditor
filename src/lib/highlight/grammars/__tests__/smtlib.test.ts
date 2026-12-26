import { describe, expect, it } from "vitest";

import { highlightText } from "../../__tests__/helpers";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";

describe("smtlib grammar", () => {
  it("colors commands, sorts, symbols and numbers", async () => {
    const html = await highlightText(
      "smtlib",
      "(set-logic QF_UF)\n(declare-const x Int)\n(assert (= x 42))",
    );
    expect(html).toContain('<span class="hljs-keyword">set-logic</span>');
    expect(html).toContain('<span class="hljs-keyword">declare-const</span>');
    expect(html).toContain('<span class="hljs-type">Int</span>');
    expect(html).toContain('<span class="hljs-number">42</span>');
  });

  it('treats |escaped symbols| as symbols and "" as an escape', async () => {
    const html = await highlightText(
      "smtlib",
      '(define-fun |my const| () String "a""b")',
    );
    expect(html).toContain('<span class="hljs-symbol">|my const|</span>');
    expect(html).toContain('class="hljs-string">"a""b"');
  });

  it("swallows commands inside comments and strings", async () => {
    const html = await highlightText(
      "smtlib",
      '; assert now\n(String "assert")',
    );
    expect(html).toContain('<span class="hljs-comment">; assert now</span>');
    expect(html).toContain('<span class="hljs-string">"assert"</span>');
    expect(html).not.toContain('<span class="hljs-keyword">assert</span>');
  });

  it("exports the neutral palette colour for commands", () => {
    const spans = hljsToSpans("(check-sat)", "smtlib");
    expect(spans.find((s) => s.text === "check-sat")?.color).toBe(
      HLJS_COLORS["hljs-keyword"],
    );
  });
});
