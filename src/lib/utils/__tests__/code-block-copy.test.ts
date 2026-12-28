import { afterEach, describe, expect, it, vi } from "vitest";

// renderMarkdown -> markdown-it's local-image plugin calls `convertFileSrc`.
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { renderMarkdown } from "../markdown";
import {
  codeCopyLabel,
  codeLanguageLabel,
  markCodeBlockHtml,
  normalizeCodeBlockLanguage,
  normalizeCodeBlockSource,
} from "../code-block-copy";
import { setPrettyMode } from "$lib/highlight/pretty/mode";

afterEach(() => {
  setPrettyMode("off");
});

describe("code-block copy helpers", () => {
  it("removes exactly one structural trailing newline", () => {
    expect(normalizeCodeBlockSource("x\n")).toBe("x");
    expect(normalizeCodeBlockSource("x\r\n")).toBe("x");
    expect(normalizeCodeBlockSource("x")).toBe("x");
    expect(normalizeCodeBlockSource("x\n\n")).toBe("x\n");
    expect(normalizeCodeBlockSource("")).toBe("");
  });

  it("normalizes fence languages and ignores attribute-only info", () => {
    expect(normalizeCodeBlockLanguage("Python {source}")).toBe("python");
    expect(normalizeCodeBlockLanguage("{source}")).toBe("");
    expect(normalizeCodeBlockLanguage("")).toBe("");
    expect(normalizeCodeBlockLanguage("   ")).toBe("");
    expect(normalizeCodeBlockLanguage("vega-lite width=400")).toBe("vega-lite");
  });

  it("builds readable language labels", () => {
    expect(codeLanguageLabel("python")).toBe("Python");
    expect(codeLanguageLabel("cpp")).toBe("C++");
    expect(codeLanguageLabel("ocaml")).toBe("Ocaml");
    expect(codeLanguageLabel("")).toBe("");
    expect(codeCopyLabel("python")).toBe("Copy Python code");
    expect(codeCopyLabel("")).toBe("Copy code");
  });

  it("stamps the first opening tag idempotently", () => {
    const html = '<pre data-line="1"><code class="language-js">x</code></pre>';
    const marked = markCodeBlockHtml(html, 3);
    expect(marked).toBe(
      '<pre data-code-copy="3" data-line="1"><code class="language-js">x</code></pre>',
    );
    expect(markCodeBlockHtml(marked, 9)).toBe(marked);
    expect(markCodeBlockHtml("plain text", 0)).toBe("plain text");
  });
});

describe("renderMarkdown code-block collection", () => {
  it("is off by default and leaves rendered HTML byte-for-byte unchanged", async () => {
    const source = "```python\ndef f():\n    return 1\n```";
    const plain = await renderMarkdown(source);
    const off = await renderMarkdown(source, null, {
      collectCodeBlocks: false,
    });
    expect(plain.codeBlocks).toBeUndefined();
    expect(off.codeBlocks).toBeUndefined();
    expect(off.html).toBe(plain.html);
    expect(plain.html).not.toContain("data-code-copy");
  });

  it("collects fenced source bodies with whitespace, tabs and blank lines intact", async () => {
    const source = [
      "```python",
      "\tdef f():",
      "",
      "  return '<&>'",
      "```",
    ].join("\n");
    const r = await renderMarkdown(source, null, {
      collectCodeBlocks: true,
    });
    expect(r.codeBlocks).toEqual([
      {
        id: 0,
        source: "\tdef f():\n\n  return '<&>'",
        language: "python",
      },
    ]);
    expect(r.html).toContain('<pre data-code-copy="0"');
  });

  it("keeps intentional trailing blank lines and empty blocks", async () => {
    const r = await renderMarkdown("```\na\n\n```\n\n```\n```", null, {
      collectCodeBlocks: true,
    });
    expect(r.codeBlocks?.map((b) => b.source)).toEqual(["a\n", ""]);
    expect(r.codeBlocks?.map((b) => b.language)).toEqual(["", ""]);
  });

  it("collects indented code blocks", async () => {
    const r = await renderMarkdown("    first\n    second\n", null, {
      collectCodeBlocks: true,
    });
    expect(r.codeBlocks).toEqual([
      { id: 0, source: "first\nsecond", language: "" },
    ]);
    expect(r.html).toContain('<pre data-code-copy="0"');
  });

  it("collects code nested in lists, blockquotes and footnotes", async () => {
    const source = [
      "- item",
      "",
      "  ```js",
      "  inList()",
      "  ```",
      "",
      "> ```js",
      "> quoted()",
      "> ```",
      "",
      "Text[^1].",
      "",
      "[^1]: ```js",
      "    foot()",
      "    ```",
    ].join("\n");
    const r = await renderMarkdown(source, null, {
      collectCodeBlocks: true,
    });
    expect(r.codeBlocks?.map((b) => b.source)).toEqual([
      "inList()",
      "quoted()",
      "foot()",
    ]);
    expect(r.codeBlocks?.map((b) => b.language)).toEqual(["js", "js", "js"]);
    for (const block of r.codeBlocks ?? []) {
      expect(r.html).toContain(`data-code-copy="${block.id}"`);
    }
  });

  it("collects code blocks inside layout cells in document order", async () => {
    const source = [
      "::: {cols=2}",
      "```js",
      "left()",
      "```",
      "|||",
      "```js",
      "right()",
      "```",
      ":::",
    ].join("\n");
    const r = await renderMarkdown(source, null, {
      collectCodeBlocks: true,
    });
    expect(r.codeBlocks).toEqual([
      { id: 0, source: "left()", language: "js" },
      { id: 1, source: "right()", language: "js" },
    ]);
    expect(r.html.match(/data-code-copy=/g)).toHaveLength(2);
  });

  it("tags {source} fences and leaves rendered extension fences untagged", async () => {
    const source = [
      "```mermaid {source}",
      "flowchart TD",
      "  a --> b",
      "```",
      "",
      "```math",
      "x^2",
      "```",
      "",
      "```math {source}",
      "\\frac{1}{2}",
      "```",
    ].join("\n");
    const r = await renderMarkdown(source, null, {
      collectCodeBlocks: true,
    });
    expect(r.codeBlocks).toEqual([
      {
        id: 0,
        source: "flowchart TD\n  a --> b",
        language: "mermaid",
      },
      { id: 1, source: "\\frac{1}{2}", language: "math" },
    ]);
    expect(r.html.match(/data-code-copy=/g)).toHaveLength(2);
    expect(r.html).toContain('data-code-copy="0"');
    expect(r.html).toContain('data-code-copy="1"');
    expect(r.html).toContain("katex");
  });

  it("never tags author-written raw HTML pre blocks", async () => {
    const r = await renderMarkdown(
      "<pre><code>raw()</code></pre>\n\n```js\nreal()\n```",
      null,
      { collectCodeBlocks: true },
    );
    expect(r.codeBlocks).toEqual([{ id: 0, source: "real()", language: "js" }]);
    expect(r.html).toContain("<pre><code>raw()</code></pre>");
  });

  it("keeps raw ASCII source when pretty symbols change the rendered text", async () => {
    setPrettyMode("names+operators");
    const r = await renderMarkdown("```lean4\nx : Nat\n```", null, {
      collectCodeBlocks: true,
    });
    expect(r.html).toContain("ℕ");
    expect(r.codeBlocks?.[0].source).toBe("x : Nat");
  });
});
