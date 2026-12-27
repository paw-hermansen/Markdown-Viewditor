import { beforeAll, describe, expect, it } from "vitest";
import { HLJS_COLORS, highlightToLines, hljsToSpans } from "../highlight";
import {
  prettyHighlightedHtml,
  prettyRulesFor,
} from "$lib/highlight/pretty/apply";
import { loadHljsLanguages } from "$lib/highlight/load";

beforeAll(async () => {
  await loadHljsLanguages();
});

describe("hljsToSpans / highlightToLines shared pipeline", () => {
  it("keeps multi-line block comments on the same class/color across lines", () => {
    const code = "/* line1\nline2 */\nint x = 1;";
    const spans = hljsToSpans(code, "c");
    const comments = spans
      .filter((s) => s.color === HLJS_COLORS["hljs-comment"])
      .map((s) => s.text)
      .join("");
    expect(comments).toBe("/* line1\nline2 */");
    expect(spans.map((s) => s.text).join("")).toBe(code);

    const lines = highlightToLines(code, "c");
    expect(lines).toHaveLength(3);
    expect(lines[0].every((s) => s.color === HLJS_COLORS["hljs-comment"])).toBe(
      true,
    );
    expect(lines[1].every((s) => s.color === HLJS_COLORS["hljs-comment"])).toBe(
      true,
    );
    expect(
      lines[2].some(
        (s) =>
          s.text.includes("int") && s.color === HLJS_COLORS["hljs-keyword"],
      ),
    ).toBe(true);
  });

  it("keeps multi-line template strings colored across lines", () => {
    const code = "const s = `line one\nline two`;\nconst y = 1;";
    const lines = highlightToLines(code, "javascript");
    expect(lines).toHaveLength(3);
    expect(
      lines[0].some(
        (s) =>
          s.text.includes("line one") && s.color === HLJS_COLORS["hljs-string"],
      ),
    ).toBe(true);
    expect(
      lines[1].some(
        (s) =>
          s.text.includes("line two") && s.color === HLJS_COLORS["hljs-string"],
      ),
    ).toBe(true);
  });

  it("decodes HTML entities without double escaping", () => {
    const code = `const s = "<a & b> 'q'";`;
    const spans = hljsToSpans(code, "javascript");
    const text = spans.map((s) => s.text).join("");
    expect(text).toBe(code);
    expect(text).not.toContain("&lt;");
    expect(text).not.toContain("&amp;");
    expect(text).not.toContain("&#x27;");
  });

  it("falls back to plain spans for unknown languages and attrs", () => {
    expect(hljsToSpans("x < y & z", "no-such-language")).toEqual([
      { text: "x < y & z", color: null },
    ]);
    expect(hljsToSpans('let x = "<";', "js {foo=1}")).toEqual([
      { text: 'let x = "<";', color: null },
    ]);
  });

  it("auto-detects when no language is given and returns plain text for plain input", () => {
    const spans = hljsToSpans("plain words only", "");
    expect(spans.map((s) => s.text).join("")).toBe("plain words only");
  });

  it("preserves empty code, tabs, leading spaces and internal blank lines", () => {
    expect(hljsToSpans("", "javascript")).toEqual([]);
    const lines = highlightToLines("  \tfoo\n\n  bar\n\n", "plaintext");
    expect(lines.map((l) => l.map((s) => s.text).join(""))).toEqual([
      "  \tfoo",
      "",
      "  bar",
    ]);
  });
});

const LEAN = '-- Nat ->\ndef s := "Nat ->"\nx : Nat -> Nat';

describe("pretty mode through the shared highlight pipeline", () => {
  it("applies names only in names mode, keeping colors and protected spans", () => {
    const spans = hljsToSpans(LEAN, "lean4", HLJS_COLORS, "names");
    const text = spans.map((s) => s.text).join("");
    expect(text).toContain("ℕ");
    expect(text).not.toContain("→");
    expect(text).toContain("-- Nat ->");
    expect(text).toContain('"Nat ->"');
    expect(spans.find((s) => s.text === "ℕ")?.color).toBe(
      HLJS_COLORS["hljs-type"],
    );
    expect(spans.find((s) => s.text.startsWith("--"))?.color).toBe(
      HLJS_COLORS["hljs-comment"],
    );
    expect(spans.find((s) => s.text.includes('"Nat ->"'))?.color).toBe(
      HLJS_COLORS["hljs-string"],
    );
  });

  it("applies operators in names+operators mode without touching comments or strings", () => {
    const spans = hljsToSpans(LEAN, "lean4", HLJS_COLORS, "names+operators");
    const text = spans.map((s) => s.text).join("");
    expect(text).toContain("ℕ");
    expect(text).toContain("→");
    expect(text).toContain("-- Nat ->");
    expect(text).toContain('"Nat ->"');
    expect(text).not.toContain("-- ℕ");
    expect(text).not.toContain('"ℕ');
    expect(spans.find((s) => s.text === "→")?.color).toBe(
      HLJS_COLORS["hljs-operator"],
    );
    // Pretty substitution changes text, never token colors.
    const plain = hljsToSpans(LEAN, "lean4", HLJS_COLORS, "off");
    expect(
      plain
        .map((s) => s.color)
        .filter(Boolean)
        .sort(),
    ).toEqual(
      spans
        .map((s) => s.color)
        .filter(Boolean)
        .sort(),
    );
    expect(highlightToLines(LEAN, "lean4", HLJS_COLORS, "off")).toEqual(
      highlightToLines(LEAN, "lean4"),
    );
  });

  it("leaves off mode byte-identical to the unpretty pipeline", () => {
    expect(prettyRulesFor("lean4")).not.toBeNull();
    expect(hljsToSpans(LEAN, "lean4", HLJS_COLORS, "off")).toEqual(
      hljsToSpans(LEAN, "lean4"),
    );
    const html = '<span class="hljs-type">Nat</span>';
    expect(prettyHighlightedHtml(html, "lean4", "off")).toBe(html);
  });

  it("prettyHighlightedHtml handles nested/multi-class spans, entities and idempotence", () => {
    const html =
      '<span class="hljs-type built_in">Nat</span>' +
      '<span class="hljs-keyword"><span class="hljs-title">And</span></span>' +
      '<span class="hljs-comment">-- Nat &lt; &amp; -&gt;</span>' +
      '<span class="hljs-string">&quot;Nat -&gt;&quot;</span>';
    const out = prettyHighlightedHtml(html, "lean4", "names+operators");
    expect(out).toContain('<span class="hljs-type built_in">ℕ</span>');
    expect(out).toContain('<span class="hljs-title">∧</span>');
    expect(out).toContain(
      '<span class="hljs-comment">-- Nat &lt; &amp; -&gt;</span>',
    );
    expect(out).toContain(
      '<span class="hljs-string">&quot;Nat -&gt;&quot;</span>',
    );
    expect(prettyHighlightedHtml(out, "lean4", "names+operators")).toBe(out);
  });
});
