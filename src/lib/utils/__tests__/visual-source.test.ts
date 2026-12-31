// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

// renderMarkdown -> markdown-it's local-image plugin calls `convertFileSrc`.
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { renderMarkdown } from "../markdown";
import {
  createVisualCollector,
  markVisualHtml,
  recordVisualHtml,
  visualFileKind,
  visualKindLabel,
} from "../visual-source";

describe("visual-source helpers", () => {
  it("stamps the first opening tag idempotently", () => {
    const html = '<p data-line="1" class="katex-block"><span></span></p>';
    const marked = markVisualHtml(html, 3);
    expect(marked).toBe(
      '<p data-visual-id="3" data-line="1" class="katex-block"><span></span></p>',
    );
    expect(markVisualHtml(marked, 9)).toBe(marked);
    expect(markVisualHtml("plain text", 0)).toBe("plain text");
  });

  it("records and marks only when a collector is attached", () => {
    const html = '<div class="mermaid-block"></div>';
    const meta = {
      kind: "mermaid",
      source: "graph LR\n A-->B",
      options: { theme: "quiet" },
    };
    expect(recordVisualHtml(html, meta, {})).toBe(html);

    const collector = createVisualCollector();
    const marked = recordVisualHtml(html, meta, {
      visualCollector: collector,
    });
    expect(marked).toContain('data-visual-id="0"');
    expect(collector.visuals).toEqual([{ ...meta, id: 0 }]);

    const second = recordVisualHtml(
      html,
      { ...meta, kind: "smiles" },
      {
        visualCollector: collector,
      },
    );
    expect(second).toContain('data-visual-id="1"');
    expect(collector.visuals.map((v) => v.id)).toEqual([0, 1]);
  });

  it("provides readable labels and file-name tokens", () => {
    expect(visualKindLabel("math")).toBe("math formula");
    expect(visualKindLabel("mermaid")).toBe("Mermaid diagram");
    expect(visualKindLabel("vega-lite")).toBe("Vega-Lite chart");
    expect(visualKindLabel("smiles")).toBe("SMILES structure");
    expect(visualKindLabel("unknown")).toBe("visual");
    expect(visualFileKind("vega-lite")).toBe("vega-lite");
    expect(visualFileKind("My Future Kind!")).toBe("my-future-kind");
    expect(visualFileKind("!!!")).toBe("visual");
  });
});

describe("renderMarkdown visual collection (math)", () => {
  it("is off by default and leaves rendered HTML byte-for-byte unchanged", async () => {
    const source = "$$\n\\frac{1}{2}\n$$";
    const plain = await renderMarkdown(source);
    const off = await renderMarkdown(source, null, { collectVisuals: false });
    expect(plain.visuals).toBeUndefined();
    expect(off.visuals).toBeUndefined();
    expect(off.html).toBe(plain.html);
    expect(plain.html).not.toContain("data-visual-id");
  });

  it("records block math with its source and resolved default options", async () => {
    const r = await renderMarkdown("$$\n\\frac{1}{2}\n$$", null, {
      collectVisuals: true,
    });
    expect(r.visuals).toHaveLength(1);
    const visual = r.visuals![0];
    expect(visual.kind).toBe("math");
    expect(visual.source.trimEnd()).toBe("\\frac{1}{2}");
    expect(visual.options).toMatchObject({
      align: "center",
      fontsize: 1,
      leqno: false,
      fleqn: false,
    });
    expect(visual.cellScale).toBeUndefined();
    expect(r.html).toContain('data-visual-id="0"');
    expect(r.html).toMatch(/<p[^>]*class="katex-block"[^>]*>/);
  });

  it("records bracketed display math and never inline math", async () => {
    const r = await renderMarkdown(
      "Inline $x^2$ and \\(y^2\\).\n\n\\[\n\\int_0^1 x\\,dx\n\\]",
      null,
      { collectVisuals: true },
    );
    expect(r.visuals).toHaveLength(1);
    expect(r.visuals![0].source).toContain("\\int_0^1");
    expect(r.html.match(/data-visual-id=/g)).toHaveLength(1);

    const inlineOnly = await renderMarkdown(
      "Only inline $x^2$ and \\(y^2\\).",
      null,
      { collectVisuals: true },
    );
    expect(inlineOnly.visuals).toEqual([]);
    expect(inlineOnly.html).not.toContain("data-visual-id");
  });

  it("records a bare \\begin{align} environment as one block visual", async () => {
    const source = "\\begin{align}\nx &= 1 \\\\\ny &= 2\n\\end{align}";
    const r = await renderMarkdown(source, null, { collectVisuals: true });
    expect(r.visuals).toHaveLength(1);
    const visual = r.visuals![0];
    expect(visual.kind).toBe("math");
    expect(visual.source).toBe(source);
    expect(r.html.match(/data-visual-id=/g)).toHaveLength(1);
    expect(r.html).toContain("katex-display");
  });

  it("records math fences with their resolved options, but not {source} fences", async () => {
    const r = await renderMarkdown(
      "```math {align=left}\nx^2\n```\n\n```math {source}\nx^2\n```",
      null,
      { collectVisuals: true },
    );
    expect(r.visuals).toHaveLength(1);
    expect(r.visuals![0].source.trim()).toBe("x^2");
    expect(r.visuals![0].options).toMatchObject({ align: "left" });
    expect(r.html.match(/data-visual-id=/g)).toHaveLength(1);
    expect(r.html).toContain("<pre");
  });

  it("records directive options and the enclosing layout cell scale", async () => {
    const source = [
      "<!-- math: fontsize=1.5 -->",
      "",
      "::: {cols=1 scale=1.5}",
      "$$",
      "x^2",
      "$$",
      ":::",
    ].join("\n");
    const r = await renderMarkdown(source, null, { collectVisuals: true });
    expect(r.visuals).toHaveLength(1);
    expect(r.visuals![0].options).toMatchObject({ fontsize: 1.5 });
    expect(r.visuals![0].cellScale).toBe(1.5);
  });

  it("does not record code fences or raw HTML", async () => {
    const source = [
      "```js",
      "const x = 1;",
      "```",
      "",
      '<div data-visual-id="99">raw</div>',
    ].join("\n");
    const r = await renderMarkdown(source, null, { collectVisuals: true });
    expect(r.visuals).toEqual([]);
  });
});
