// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("$lib/extensions/mermaid/renderer", () => ({
  preRenderMermaidBlocks: vi.fn(async () => undefined),
  renderMermaid: vi.fn(() => {
    throw new Error("source-only fence must not render mermaid");
  }),
  renderMermaidSvgForExport: vi.fn(async () => {
    throw new Error("source-only fence must not render mermaid");
  }),
  renderMermaidSvgForTypst: vi.fn(async () => {
    throw new Error("source-only fence must not render mermaid");
  }),
}));
vi.mock("$lib/extensions/vega-lite/renderer", () => ({
  preRenderVegaLiteBlocks: vi.fn(async () => undefined),
  renderVegaLiteFence: vi.fn(() => {
    throw new Error("source-only fence must not render vega-lite");
  }),
  ensureVegaLoaded: vi.fn(async () => undefined),
  renderVegaLiteSvgForExport: vi.fn(async () => {
    throw new Error("source-only fence must not render vega-lite");
  }),
  renderVegaLiteSvgForTypst: vi.fn(async () => {
    throw new Error("source-only fence must not render vega-lite");
  }),
}));
vi.mock("$lib/extensions/smiles/renderer", () => ({
  ensureSmilesLoaded: vi.fn(async () => undefined),
  renderSmilesFence: vi.fn(() => {
    throw new Error("source-only fence must not render smiles");
  }),
  resolveSmilesOptions: vi.fn((opts: Record<string, unknown>) => opts),
  renderSmilesSvg: vi.fn(() => {
    throw new Error("source-only fence must not render smiles");
  }),
}));
vi.mock("../svg-rasterize", () => ({
  rasterizeSvg: vi.fn(async () => new Uint8Array([1, 2, 3])),
}));
vi.mock("../math-render", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../math-render")>()),
  renderMathToPng: vi.fn(async () => {
    throw new Error("source-only math fence must not render");
  }),
  renderMathToMathml: vi.fn(async () => {
    throw new Error("source-only math fence must not render");
  }),
}));

import {
  exportToZip as docxZip,
  makeTokens,
  runDocxExport,
  zipText as docxText,
} from "./docx-harness";
import {
  exportToZip as odtZip,
  runOdtExport,
  zipText as odtText,
} from "./odt-harness";
import { generateTypst } from "../typst/generate";
import { renderMarkdown } from "$lib/utils/markdown";
import { loadHljsLanguages } from "$lib/highlight/load";
import { setPrettyMode } from "$lib/highlight/pretty/mode";
import { decodeHtmlEntities } from "$lib/utils/escape";

const lines = (...rows: string[]) => rows.join("\n");

const SOURCE = lines(
  "```lean4",
  "-- Nat -> Nat",
  'def s := "Nat -> Nat"',
  "x : Nat -> Nat",
  "y : Nat := 1 <= 2",
  "```",
  "",
  "```js",
  "/* multi",
  "   line */",
  "const v = 1;",
  "```",
  "",
  "> ```js",
  "> const quoted = 1;",
  "> ```",
  "",
  "- item",
  "",
  "    ```js",
  "    const listed = 1;",
  "    ```",
  "",
  "| A | B |",
  "|---|---|",
  "| `inline` | x |",
  "",
  "::: {cols=2}",
  "```js",
  "const cell = 1;",
  "```",
  "|||",
  "```lean4",
  "cell : Nat",
  "```",
  ":::",
  "",
  "```mermaid {source}",
  "flowchart TD",
  "  a --> b",
  "```",
  "",
  "```math {source}",
  "\\frac{1}{2}",
  "```",
  "",
  "```vega-lite {source}",
  '{"mark": "point"}',
  "```",
  "",
  "```smiles {source}",
  "CCO",
  "```",
);

function decodeXmlText(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripXml(xml: string): string {
  return decodeXmlText(xml.replace(/<[^>]+>/g, ""));
}

function stripHtml(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ""));
}

beforeAll(async () => {
  await loadHljsLanguages();
  setPrettyMode("names+operators");
});

afterEach(() => {
  setPrettyMode("names+operators");
});

describe("exported-code parity matrix", () => {
  it("DOCX renders pretty Lean, containers, separation and source-only fences", async () => {
    const zip = await docxZip(SOURCE, { plugins: ["layout"] });
    const xml = await docxText(zip, "word/document.xml");
    const text = stripXml(xml);
    expect(text).toContain("ℕ");
    expect(text).toContain("→");
    expect(text).toContain("≤");
    expect(text).toContain("-- Nat -> Nat");
    expect(text).toContain('"Nat -> Nat"');
    expect(text).toContain("/* multi");
    expect(text).toContain("line */");
    expect(text).toContain("const v = 1;");
    expect(text).toContain("const quoted = 1;");
    expect(text).toContain("const listed = 1;");
    expect(text).toContain("inline");
    expect(text).toContain("const cell = 1;");
    expect(text).toContain("cell : ℕ");
    expect(text).toContain("flowchart TD");
    expect(text).toContain("\\frac{1}{2}");
    expect(text).toContain('"mark": "point"');
    expect(text).toContain("CCO");
    expect(text).not.toContain("-- ℕ");
    expect(xml).not.toContain("<w:drawing");
    expect(xml).not.toContain("oMath");
    expect(xml).toContain('<w:color w:val="d73a49"/>');
    expect(xml).toContain('<w:color w:val="005cc5"/>');
    expect(xml).toContain('<w:color w:val="6a737d"/>');
    expect(xml).toContain('<w:color w:val="032f62"/>');
    expect(
      xml.split('<w:pStyle w:val="CodeBlockGap"/>').length - 1,
    ).toBeGreaterThanOrEqual(10);
  });

  it("ODT renders pretty Lean, containers, separation and source-only fences", async () => {
    const zip = await odtZip(SOURCE, { plugins: ["layout"] });
    const xml = await odtText(zip, "content.xml");
    const styles = await odtText(zip, "styles.xml");
    const text = stripXml(xml);
    expect(text).toContain("ℕ");
    expect(text).toContain("→");
    expect(text).toContain("≤");
    expect(text).toContain("-- Nat -> Nat");
    expect(text).toContain('"Nat -> Nat"');
    expect(text).toContain("/* multi");
    expect(text).toContain("line */");
    expect(text).toContain("const v = 1;");
    expect(text).toContain("const quoted = 1;");
    expect(text).toContain("const listed = 1;");
    expect(text).toContain("inline");
    expect(text).toContain("const cell = 1;");
    expect(text).toContain("cell : ℕ");
    expect(text).toContain("flowchart TD");
    expect(text).toContain("\\frac{1}{2}");
    expect(text).toContain('"mark": "point"');
    expect(text).toContain("CCO");
    expect(text).not.toContain("-- ℕ");
    expect(xml).not.toContain("<draw:frame");
    expect(xml).not.toContain("<draw:image");
    expect(xml).not.toContain("<math:");
    expect(xml).toContain('fo:color="#d73a49"');
    expect(xml).toContain('fo:color="#005cc5"');
    expect(xml).toContain('fo:color="#6a737d"');
    expect(xml).toContain('fo:color="#032f62"');
    expect(styles).toContain('style:name="CodeBlockGap"');
    expect(styles).not.toContain("Preformatted_20_Text_Last");
    expect(
      xml.split('<text:p text:style-name="CodeBlockGap"/>').length - 1,
    ).toBeGreaterThanOrEqual(10);
  });

  it("Typst PDF generation renders pretty Lean, containers and source-only code", async () => {
    const doc = await generateTypst(makeTokens(SOURCE, ["layout"]), {
      markdown: SOURCE,
    });
    const main = doc.main;
    expect(main).toContain('#"ℕ"');
    expect(main).toContain('#"→"');
    expect(main).toContain("≤");
    expect(main).toContain('#"-- Nat -> Nat"');
    expect(main).toContain("Nat -> Nat");
    expect(main).toContain('#"/* multi"');
    expect(main).toContain('#"   line */"');
    expect(main).toContain('#" v = "');
    expect(main).toContain('#" quoted = "');
    expect(main).toContain('#" listed = "');
    expect(main).toContain('#raw("inline")');
    expect(main).toContain('#" cell = "');
    expect(main).toContain('#"cell"');
    expect(main).toContain('#"ℕ"');
    expect(main).toContain('#"flowchart"');
    expect(main).toContain('#" TD"');
    expect(main).toContain("frac");
    expect(main).toContain("point");
    expect(main).toContain('#"CCO"');
    expect(main).not.toContain("-- ℕ");
    expect(main).not.toContain('image("image');
    expect(main).not.toContain("rendering failed");
    expect(main).not.toContain("Mermaid rendering failed");
    expect(doc.assets).toHaveLength(0);
    expect(main).toContain('rgb("#d73a49")');
    expect(main).toContain('rgb("#005cc5")');
    expect(main).toContain('rgb("#6a737d")');
    expect(main).toContain('rgb("#032f62")');
    expect(
      main.split("#block(inset: 8pt, radius: 4pt").length - 1,
    ).toBeGreaterThanOrEqual(10);
  });

  it("keeps {source} fences as code when exporting the tokens returned by renderMarkdown", async () => {
    const source = lines(
      "```mermaid {source}",
      "flowchart TD",
      "  a --> b",
      "```",
      "",
      "```math {source}",
      "\\frac{1}{2}",
      "```",
      "",
      "```vega-lite {source}",
      '{"mark": "point"}',
      "```",
      "",
      "```smiles {source}",
      "CCO",
      "```",
    );
    const rendered = await renderMarkdown(source, null, { forExport: true });
    const fenceInfos = rendered.tokens
      .filter((token) => token.type === "fence")
      .map((token) => token.info);
    expect(fenceInfos).toEqual([
      "mermaid {source}",
      "math {source}",
      "vega-lite {source}",
      "smiles {source}",
    ]);

    const docxResult = await runDocxExport(source, { preRendered: rendered });
    expect(docxResult.warnings).toEqual([]);
    const docxXml = await docxText(
      await docxZip(source, { preRendered: rendered }),
      "word/document.xml",
    );
    const docxTextFound = stripXml(docxXml);
    expect(docxXml).toContain('<w:pStyle w:val="CodeBlock"/>');
    expect(docxTextFound).toContain("flowchart TD");
    expect(docxTextFound).toContain("\\frac{1}{2}");
    expect(docxTextFound).toContain('"mark": "point"');
    expect(docxTextFound).toContain("CCO");
    expect(docxXml).not.toContain("<w:drawing");
    expect(docxXml).not.toContain("oMath");

    const odtResult = await runOdtExport(source, { preRendered: rendered });
    expect(odtResult.warnings).toEqual([]);
    const odtXml = await odtText(
      await odtZip(source, { preRendered: rendered }),
      "content.xml",
    );
    const odtTextFound = stripXml(odtXml);
    expect(odtXml).toContain("Preformatted_20_Text");
    expect(odtTextFound).toContain("flowchart TD");
    expect(odtTextFound).toContain("\\frac{1}{2}");
    expect(odtTextFound).toContain('"mark": "point"');
    expect(odtTextFound).toContain("CCO");
    expect(odtXml).not.toContain("<draw:frame");
    expect(odtXml).not.toContain("<draw:image");
    expect(odtXml).not.toContain("<math:");

    const typstDoc = await generateTypst(rendered.tokens, {
      markdown: source,
    });
    expect(typstDoc.warnings).toEqual([]);
    expect(typstDoc.main).toContain('#"flowchart"');
    expect(typstDoc.main).toContain('#" TD"');
    expect(typstDoc.main).toContain(String.raw`#"\\frac"`);
    expect(typstDoc.main).toContain("{1}{2}");
    expect(typstDoc.main).toContain("point");
    expect(typstDoc.main).toContain('#"CCO"');
    expect(typstDoc.main).not.toContain('image("image');
    expect(typstDoc.main).not.toContain("rendering failed");
    expect(typstDoc.assets).toHaveLength(0);
  });

  it("keeps directive-sourced fences as code across every export", async () => {
    const source = lines(
      "<!-- mermaid: source=true -->",
      "",
      "```mermaid",
      "flowchart TD",
      "  a --> b",
      "```",
      "",
      "<!-- math: source=true -->",
      "",
      "```math",
      "\\frac{1}{2}",
      "```",
      "",
      "<!-- vega-lite: source=true -->",
      "",
      "```vega-lite",
      '{"mark": "point"}',
      "```",
      "",
      "<!-- smiles: source=true -->",
      "",
      "```smiles",
      "CCO",
      "```",
    );
    const rendered = await renderMarkdown(source, null, { forExport: true });
    const fenceInfos = rendered.tokens
      .filter((token) => token.type === "fence")
      .map((token) => token.info);
    expect(fenceInfos).toEqual(["mermaid", "math", "vega-lite", "smiles"]);

    const docxXml = await docxText(
      await docxZip(source, { preRendered: rendered }),
      "word/document.xml",
    );
    expect(docxXml).toContain('<w:pStyle w:val="CodeBlock"/>');
    expect(docxXml).not.toContain("<w:drawing");
    expect(docxXml).not.toContain("oMath");
    const docxFound = stripXml(docxXml);
    expect(docxFound).toContain("flowchart TD");
    expect(docxFound).toContain("\\frac{1}{2}");
    expect(docxFound).toContain('"mark": "point"');
    expect(docxFound).toContain("CCO");

    const odtXml = await odtText(
      await odtZip(source, { preRendered: rendered }),
      "content.xml",
    );
    expect(odtXml).toContain("Preformatted_20_Text");
    expect(odtXml).not.toContain("<draw:frame");
    expect(odtXml).not.toContain("<draw:image");
    expect(odtXml).not.toContain("<math:");
    const odtFound = stripXml(odtXml);
    expect(odtFound).toContain("flowchart TD");
    expect(odtFound).toContain("\\frac{1}{2}");
    expect(odtFound).toContain('"mark": "point"');
    expect(odtFound).toContain("CCO");

    const typstDoc = await generateTypst(rendered.tokens, {
      markdown: source,
    });
    expect(typstDoc.warnings).toEqual([]);
    expect(typstDoc.main).toContain('#"flowchart"');
    expect(typstDoc.main).toContain(String.raw`#"\\frac"`);
    expect(typstDoc.main).toContain("point");
    expect(typstDoc.main).toContain('#"CCO"');
    expect(typstDoc.main).not.toContain('image("image');
    expect(typstDoc.main).not.toContain("rendering failed");
    expect(typstDoc.assets).toHaveLength(0);
  });

  it("HTML renders pretty Lean, containers and source-only code", async () => {
    const { html } = await renderMarkdown(SOURCE);
    const text = stripHtml(html);
    expect(html).toContain("language-lean4");
    expect(html).toContain("language-js");
    expect(html).toContain("language-mermaid");
    expect(html).toContain("language-latex");
    expect(html).toContain("language-json");
    expect(html).toContain("language-smiles");
    expect(text).toContain("ℕ");
    expect(text).toContain("→");
    expect(text).toContain("≤");
    expect(text).toContain("-- Nat -> Nat");
    expect(text).toContain('"Nat -> Nat"');
    expect(text).toContain("/* multi");
    expect(text).toContain("line */");
    expect(text).toContain("const v = 1;");
    expect(text).toContain("const quoted = 1;");
    expect(text).toContain("const listed = 1;");
    expect(text).toContain("inline");
    expect(text).toContain("const cell = 1;");
    expect(text).toContain("cell : ℕ");
    expect(text).toContain("flowchart TD");
    expect(text).toContain("\\frac{1}{2}");
    expect(text).toContain('"mark": "point"');
    expect(text).toContain("CCO");
    expect(text).not.toContain("-- ℕ");
    expect(html).not.toContain("mermaid-error");
    expect(html).not.toContain("katex");
    expect(html).not.toContain("<svg");
  });
});
