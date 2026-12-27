import { describe, it, expect, vi } from "vitest";
import MarkdownIt from "markdown-it";

// renderMarkdown -> markdown-it's local-image plugin calls `convertFileSrc`
// (see markdown.test.ts).
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { renderMarkdown } from "../markdown";
import { buildVisibleProjection } from "../visible-projection";
import { fenceLinesByLanguage } from "../markdown-levels";

const md = new MarkdownIt();

/**
 * The `{source}` attribute: extension fences render their source instead of
 * the diagram/formula, highlighted where a grammar exists. Acceptance matrix
 * from the plan: math -> latex, vega-lite -> json, mermaid -> its source
 * grammar, smiles -> plain; un-attributed fences unchanged.
 */
describe("fence {source} attribute", () => {
  it("shows math source as LaTeX instead of rendering", async () => {
    const r = await renderMarkdown("```math {source}\n\\frac{1}{2}\n```");
    expect(r.html).not.toContain("katex");
    // highlighted source interleaves token spans — assert on the visible text
    expect(r.html.replace(/<[^>]+>/g, "")).toContain("\\frac{1}{2}");
    expect(r.html).toContain('<span class="hljs-');
    expect(r.html).toContain("language-latex");
  });

  it("renders math without the attribute, exactly as before", async () => {
    const r = await renderMarkdown("```math\n\\frac{1}{2}\n```");
    expect(r.html).toContain("katex");
  });

  it("shows vega-lite source as JSON", async () => {
    const r = await renderMarkdown(
      '```vega-lite {source}\n{"mark": "point", "title": "t"}\n```',
    );
    expect(r.html).toContain('<span class="hljs-attr">');
    expect(r.html).toContain("language-json");
  });

  it("shows mermaid source with the source grammar", async () => {
    const r = await renderMarkdown(
      "```mermaid {source}\nflowchart TD\n  a[send end of file] --> b\n```",
    );
    expect(r.html).not.toContain("mermaid-block");
    expect(r.html).toContain('<span class="hljs-keyword">flowchart</span>');
    expect(r.html).toContain(
      '<span class="hljs-string">[send end of file]</span>',
    );
    expect(r.html).not.toContain('<span class="hljs-keyword">end</span>');
  });

  it("shows smiles source as plain code", async () => {
    const r = await renderMarkdown("```smiles {source}\nCCO\n```");
    expect(r.html).toContain("CCO");
    expect(r.html).not.toContain('<span class="hljs-');
  });

  it("leaves ordinary code fences unchanged and ignores extra attrs", async () => {
    const plain = await renderMarkdown("```python\ndef f(): pass\n```");
    const withSource = await renderMarkdown(
      "```python {source}\ndef f(): pass\n```",
    );
    const smilesAttrs = await renderMarkdown(
      "```smiles {source width=400}\nCCO\n```",
    );
    expect(withSource.html).toContain('<span class="hljs-keyword">def</span>');
    expect(plain.html).toContain('<span class="hljs-keyword">def</span>');
    expect(smilesAttrs.html).toContain("CCO");
    expect(smilesAttrs.html).not.toContain('<span class="hljs-');
  });

  it("leaves fence token info intact after HTML rendering for exporters", async () => {
    for (const info of [
      "mermaid {source}",
      "math {source}",
      "vega-lite {source}",
      "smiles {source}",
    ]) {
      const rendered = await renderMarkdown(`\`\`\`${info}\ngraph LR\n\`\`\``);
      const fence = rendered.tokens.find((token) => token.type === "fence");
      expect(fence?.info).toBe(info);
    }
  });

  it("treats a {source} fence as visible text in the find/replace projection", () => {
    const shown =
      "```mermaid {source}\nflowchart TD\n  a[send end of file]\n```";
    const rendered = "```mermaid\nflowchart TD\n  a[send end of file]\n```";
    expect(buildVisibleProjection(shown, md.parse(shown, {})).text).toContain(
      "send end of file",
    );
    expect(
      buildVisibleProjection(rendered, md.parse(rendered, {})).text,
    ).not.toContain("send end of file");
  });

  it("does not report the extension as used at compatibility levels", () => {
    const shown = "```mermaid {source}\nflowchart TD\n```";
    const rendered = "```mermaid\nflowchart TD\n```";
    expect(fenceLinesByLanguage(md.parse(shown, {}), ["mermaid"])).toEqual([]);
    expect(fenceLinesByLanguage(md.parse(rendered, {}), ["mermaid"])).toEqual([
      1,
    ]);
  });
});
