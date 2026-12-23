import { describe, it, expect } from "vitest";

vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { vi } from "vitest";
import { renderMarkdown, analyzeContent } from "$lib/utils/markdown";

describe("KaTeX directive rendering", () => {
  it("applies leqno directive to $$...$$ block math", async () => {
    const src = "<!-- math: leqno -->\n\n$$\nx^2\n$$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    // leqno adds the "leqno" CSS class to katex-display
    expect(r.html).toContain("leqno");
  });

  it("applies fontsize directive to inline math", async () => {
    const src = "<!-- math: fontsize=2.0 -->\n\n$x^2$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).toContain("--katex-font-scale: 2");
  });

  it("applies fontsize directive to block math", async () => {
    const src = "<!-- math: fontsize=1.5 -->\n\n$$\nx^2\n$$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).toContain("--katex-font-scale: 1.5");
  });

  it("does not apply fontsize wrapper when fontsize=1.0", async () => {
    const src = "<!-- math: fontsize=1.0 -->\n\n$x^2$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).not.toContain("--katex-font-scale");
  });

  it("applies directive to \\(...\\) inline math", async () => {
    const src = "<!-- math: fontsize=1.5 -->\n\n\\(x^2\\)";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).toContain("--katex-font-scale: 1.5");
  });

  it("applies directive to \\[...\\] block math", async () => {
    const src = "<!-- math: leqno -->\n\n\\[\nx^2\n\\]";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).toContain("leqno");
  });

  it("applies directive to ```math fenced block", async () => {
    const src = "<!-- math: fontsize=2.0 -->\n\n```math\nx^2\n```";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).toContain("--katex-font-scale: 2");
  });

  it("falls back to the layout cell's align for ```math fences", async () => {
    const src = '::: {cols=1 col1="align=right"}\n\n```math\nx^2\n```\n\n:::';
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).toContain('class="katex-block" data-align="right"');
  });

  it("keeps fleqn above the cell align fallback for ```math fences", async () => {
    // fleqn is an alias of align=left: the user's explicit choice stays
    // above the cell fallback (same precedence as the exporters).
    const src =
      '::: {cols=1 col1="align=right"}\n\n```math {fleqn}\nx^2\n```\n\n:::';
    const r = await renderMarkdown(src);
    expect(r.html).toContain('class="katex-block" data-align="left"');
    expect(r.html).not.toContain('class="katex-block" data-align="right"');
  });

  it("renders an attributed ```math fence as math even with unusable attrs", async () => {
    // The bare ```math info is all the default @vscode renderer matches —
    // anything else on the fence must take the options path or the fence
    // degrades to a code block.
    const r = await renderMarkdown("```math {nope=1}\nx^2\n```");
    expect(r.html).toContain("katex");
    expect(r.html).not.toContain("language-math");
  });

  it("renders a reset-only ```math fence as math with defaults", async () => {
    const src =
      "<!-- math: fontsize=2.0 -->\n\n```math { !fontsize }\nx^2\n```";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).not.toContain("--katex-font-scale");
  });

  it("applies the layout cell's align to $$ display math", async () => {
    // The cell fallbacks govern the cell's content — `$$` blocks included
    // (§6.3), matching what the export engines have always emitted.
    const src = '::: {cols=1 col1="align=right"}\n\n$$\nx^2\n$$\n\n:::';
    const r = await renderMarkdown(src);
    expect(r.html).toContain('class="katex-block" data-align="right"');
  });

  it("keeps math directives above the cell align for $$ display math", async () => {
    // The directive tier is above the cell: align=left must survive the
    // right-aligned cell (align=center would render the default path —
    // it IS the schema default).
    const src =
      '<!-- math: align=left -->\n\n::: {cols=1 col1="align=right"}\n\n$$\nx^2\n$$\n\n:::';
    const r = await renderMarkdown(src);
    expect(r.html).toContain('class="katex-block" data-align="left"');
    expect(r.html).not.toContain('class="katex-block" data-align="right"');
  });

  it("keeps fleqn above the cell align for $$ display math", async () => {
    const src =
      '<!-- math: fleqn -->\n\n::: {cols=1 col1="align=right"}\n\n$$\nx^2\n$$\n\n:::';
    const r = await renderMarkdown(src);
    // fleqn is the alias of align=left: the display renders left even in
    // the right-aligned cell.
    expect(r.html).toContain("fleqn");
    expect(r.html).toContain('class="katex-block" data-align="left"');
    expect(r.html).not.toContain('class="katex-block" data-align="right"');
  });

  it("keeps fence attrs above the cell align fallback for ```math fences", async () => {
    const src =
      '::: {cols=1 col1="align=right"}\n\n```math {align=left}\nx^2\n```\n\n:::';
    const r = await renderMarkdown(src);
    expect(r.html).toContain('class="katex-block" data-align="left"');
    expect(r.html).not.toContain('class="katex-block" data-align="right"');
  });

  it("directive persists across multiple math blocks", async () => {
    const src = "<!-- math: leqno -->\n\n$$\na\n$$\n\n$$\nb\n$$";
    const r = await renderMarkdown(src);
    // Both blocks should have leqno class
    const leqnoCount = (r.html.match(/leqno/g) || []).length;
    expect(leqnoCount).toBeGreaterThanOrEqual(2);
  });

  it("directive can be changed mid-document", async () => {
    const src =
      "<!-- math: fontsize=2.0 -->\n\n$x$\n\n<!-- math: fontsize=1.0 -->\n\n$y$";
    const r = await renderMarkdown(src);
    // First math should have fontsize=2.0, second should not
    expect(r.html).toContain("--katex-font-scale: 2");
    const scaleMatches = r.html.match(/--katex-font-scale/g) || [];
    expect(scaleMatches.length).toBe(1); // only the first one
  });

  it("resets non-boolean directive with !key", async () => {
    const src =
      "<!-- math: fontsize=2.0 -->\n\n$x$\n\n<!-- math: !fontsize -->\n\n$y$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("--katex-font-scale: 2");
    const scaleMatches = r.html.match(/--katex-font-scale/g) || [];
    expect(scaleMatches.length).toBe(1);
  });

  it("resets boolean directive with !key", async () => {
    const src =
      "<!-- math: leqno -->\n\n$$\na\n$$\n\n<!-- math: !leqno -->\n\n$$\nb\n$$";
    const r = await renderMarkdown(src);
    // First should have leqno class, second should not
    const leqnoMatches = r.html.match(/\bleqno\b/g) || [];
    expect(leqnoMatches.length).toBe(1);
  });

  it("does not render HTML comments in output", async () => {
    const src = "<!-- math: leqno -->\n\n$x^2$";
    const r = await renderMarkdown(src);
    // The directive comment should not appear in rendered output
    expect(r.html).not.toContain("<!-- math:");
  });

  it("ignores unknown namespaces", async () => {
    const src = "<!-- unknown: foo=bar -->\n\n$x^2$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex"); // math still renders
  });

  it("ignores unknown keys for known namespaces", async () => {
    const src = "<!-- math: unknownkey=value -->\n\n$x^2$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex"); // math still renders
  });

  it("multiple directives on one line", async () => {
    const src = "<!-- math: leqno fontsize=2.0 -->\n\n$$\nx^2\n$$";
    const r = await renderMarkdown(src);
    expect(r.html).toContain("katex");
    expect(r.html).toContain("leqno");
    expect(r.html).toContain("--katex-font-scale: 2");
  });

  it("analyseContent still works with directives", async () => {
    const src = "<!-- math: leqno -->\n\n$x^2$";
    const used = await analyzeContent(src);
    const t = used.find((u) => u.id === "math-dollar");
    expect(t).toBeDefined();
    expect(t!.lines.length).toBeGreaterThan(0);
  });

  it("applies fleqn directive to $$...$$ block math", async () => {
    const r = await renderMarkdown(
      "<!-- math: fleqn -->\n\n$$\n\\int_0^1 f(x) dx\n$$",
    );
    expect(r.html).toContain("katex");
    expect(r.html).toContain("fleqn");
  });

  it("applies leqno directive to \\begin{} bare block", async () => {
    const r = await renderMarkdown(
      "<!-- math: leqno -->\n\n\\begin{align}\nx &= 1\n\\end{align}",
    );
    expect(r.html).toContain("katex");
    expect(r.html).toContain("leqno");
  });

  it("applies fontsize directive to \\begin{} bare block", async () => {
    const r = await renderMarkdown(
      "<!-- math: fontsize=1.5 -->\n\n\\begin{align}\nx &= 1\n\\end{align}",
    );
    expect(r.html).toContain("katex");
    expect(r.html).toContain("--katex-font-scale: 1.5");
  });

  it("applies combined leqno + fontsize to $$...$$", async () => {
    const r = await renderMarkdown(
      "<!-- math: leqno fontsize=1.5 -->\n\n$$\nx^2 \\tag{1}\n$$",
    );
    expect(r.html).toContain("katex");
    expect(r.html).toContain("leqno");
    expect(r.html).toContain("--katex-font-scale: 1.5");
  });

  it("applies combined fleqn + fontsize to $$...$$", async () => {
    const r = await renderMarkdown(
      "<!-- math: fleqn fontsize=2.0 -->\n\n$$\n\\int_0^1 f(x) dx\n$$",
    );
    expect(r.html).toContain("katex");
    expect(r.html).toContain("fleqn");
    expect(r.html).toContain("--katex-font-scale: 2");
  });

  it("applies combined fleqn + leqno to $$...$$", async () => {
    const r = await renderMarkdown(
      "<!-- math: fleqn leqno -->\n\n$$\nx + y = z \\tag{2}\n$$",
    );
    expect(r.html).toContain("katex");
    expect(r.html).toContain("fleqn");
    expect(r.html).toContain("leqno");
  });

  it("renders ```math {fleqn} with flush-left alignment", async () => {
    const r = await renderMarkdown("```math {fleqn}\n\\int_0^1 f(x) dx\n```");
    expect(r.html).toContain("katex");
    expect(r.html).toContain("fleqn");
  });

  it("renders ```math {leqno fontsize=2.0} with combined fence attrs", async () => {
    const r = await renderMarkdown(
      "```math {leqno fontsize=2.0}\nx^2 \\tag{1}\n```",
    );
    expect(r.html).toContain("katex");
    expect(r.html).toContain("leqno");
    expect(r.html).toContain("--katex-font-scale: 2");
  });

  it("applies align=right directive to block math", async () => {
    const r = await renderMarkdown("<!-- math: align=right -->\n\n$$\nx^2\n$$");
    expect(r.html).toContain("katex");
    expect(r.html).toContain('data-align="right"');
  });

  it("renders ```math {align=right} with right alignment", async () => {
    const r = await renderMarkdown("```math {align=right}\nx^2\n```");
    expect(r.html).toContain('data-align="right"');
  });

  it("align=left is an alias for fleqn", async () => {
    const r = await renderMarkdown("<!-- math: align=left -->\n\n$$\nx^2\n$$");
    expect(r.html).toContain("fleqn");
    expect(r.html).toContain('data-align="left"');
  });

  it("fleqn implies align=left", async () => {
    const r = await renderMarkdown("<!-- math: fleqn -->\n\n$$\nx^2\n$$");
    expect(r.html).toContain('data-align="left"');
    expect(r.html).toContain("fleqn");
  });

  it("align=right overrides fleqn", async () => {
    const r = await renderMarkdown(
      "<!-- math: fleqn -->\n\n```math {align=right}\nx^2\n```",
    );
    expect(r.html).toContain('data-align="right"');
    expect(r.html).not.toContain("fleqn");
  });

  it("resets align with !align (reset-only state renders the default path)", async () => {
    const src =
      "<!-- math: align=right -->\n\n$$\na\n$$\n\n<!-- math: !align -->\n\n$$\nb\n$$";
    const r = await renderMarkdown(src);
    const rights = r.html.match(/data-align="right"/g) || [];
    expect(rights.length).toBe(1);
    // The reset block carries no custom settings again: it renders through
    // the plain default renderer (bare `class="katex-block"`, no data-align).
    expect(r.html).toContain('class="katex-block"');
    expect(r.html.match(/data-align=/g) ?? []).toHaveLength(1);
  });

  it("align=right keeps leqno tag placement", async () => {
    const r = await renderMarkdown(
      "<!-- math: align=right leqno -->\n\n$$\nx^2 \\tag{1}\n$$",
    );
    expect(r.html).toContain('data-align="right"');
    expect(r.html).toContain("leqno");
  });
});
