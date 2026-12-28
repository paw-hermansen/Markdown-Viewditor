import { describe, it, expect, vi } from "vitest";
import MarkdownIt from "markdown-it";

// renderMarkdown -> markdown-it's local-image plugin calls `convertFileSrc`
// (see markdown.test.ts).
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { renderMarkdown } from "../markdown";
import { buildVisibleProjection, projectVisible } from "../visible-projection";
import { fenceLinesByLanguage } from "../markdown-levels";
import { initMarkdownIt } from "../markdown-it-setup";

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

  it("recognises {source=true} for every extension fence", async () => {
    const math = await renderMarkdown(
      "```math {source=true}\n\\frac{1}{2}\n```",
    );
    expect(math.html).not.toContain("katex");
    expect(math.html).toContain("language-latex");

    const mermaid = await renderMarkdown(
      "```mermaid {source=true}\nflowchart TD\n  a --> b\n```",
    );
    expect(mermaid.html).not.toContain("mermaid-block");
    expect(mermaid.html).toContain("language-mermaid");

    const vega = await renderMarkdown(
      '```vega-lite {source=true}\n{"mark": "point"}\n```',
    );
    expect(vega.html).toContain("language-json");

    const smiles = await renderMarkdown("```smiles {source=true}\nCCO\n```");
    expect(smiles.html).toContain("CCO");
    expect(smiles.html).not.toContain('<span class="hljs-');
  });

  it("still renders when source is explicitly false", async () => {
    const r = await renderMarkdown("```math {source=false}\n\\frac{1}{2}\n```");
    expect(r.html).toContain("katex");
  });

  it("honors source=true directives for every extension fence", async () => {
    const math = await renderMarkdown(
      "<!-- math: source=true -->\n\n```math\n\\frac{1}{2}\n```",
    );
    expect(math.html).not.toContain("katex");
    expect(math.html).toContain("language-latex");

    const mermaid = await renderMarkdown(
      "<!-- mermaid: source=true -->\n\n```mermaid\nflowchart TD\n  a --> b\n```",
    );
    expect(mermaid.html).not.toContain("mermaid-block");
    expect(mermaid.html).toContain("language-mermaid");

    const vega = await renderMarkdown(
      '<!-- vega-lite: source=true -->\n\n```vega-lite\n{"mark": "point"}\n```',
    );
    expect(vega.html).toContain("language-json");

    const smiles = await renderMarkdown(
      "<!-- smiles: source=true -->\n\n```smiles\nCCO\n```",
    );
    expect(smiles.html).toContain("CCO");
    expect(smiles.html).not.toContain('<span class="hljs-');
  });

  it("lets fence attrs override and !source reset a source directive", async () => {
    const overridden = await renderMarkdown(
      "<!-- math: source=true -->\n\n```math {source=false}\n\\frac{1}{2}\n```",
    );
    expect(overridden.html).toContain("katex");

    const reset = await renderMarkdown(
      "<!-- math: source=true -->\n\n<!-- math: !source -->\n\n```math\n\\frac{1}{2}\n```",
    );
    expect(reset.html).toContain("katex");
  });

  it("treats directive-sourced fences as visible text in the projection", async () => {
    const source =
      "<!-- mermaid: source=true -->\n\n```mermaid\nflowchart TD\n  a[send end of file]\n```";
    const projection = await projectVisible(source);
    expect(projection.text).toContain("send end of file");
  });

  it("does not report a directive-sourced extension fence at compatibility levels", async () => {
    const parser = await initMarkdownIt();
    const source =
      "<!-- mermaid: source=true -->\n\n```mermaid\nflowchart TD\n```";
    const env: Record<string, unknown> = {};
    const tokens = parser.parse(source, env);
    expect(fenceLinesByLanguage(tokens, ["mermaid"], env)).toEqual([]);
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
