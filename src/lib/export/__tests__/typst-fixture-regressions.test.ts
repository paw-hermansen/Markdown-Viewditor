import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import katex from "katex";
import vscodeKatex from "@vscode/markdown-it-katex";
import mathBracketsPlugin from "$lib/extensions/katex/math-brackets";
import { KATEX_OPTIONS_SCHEMA } from "$lib/extensions/katex";
import { registerExtensionSchema } from "$lib/extensions/registry";
import { directivePlugin } from "$lib/extensions/directives";
import { layoutPlugin } from "$lib/extensions/layout/plugin";
import { generateTypst } from "../typst/generate";
import { clearMathCache } from "../typst/math";

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../testing/MathLayout-PdfRegressions.md",
);

const { mockRenderMathToPng } = vi.hoisted(() => ({
  mockRenderMathToPng: vi.fn<
    (opts: Record<string, unknown>) => Promise<{
      png: Uint8Array;
      widthPx: number;
      heightPx: number;
    }>
  >(async () => ({
    png: new Uint8Array([1, 2, 3]),
    widthPx: 32,
    heightPx: 16,
  })),
}));

vi.mock("../math-render", () => ({
  renderMathToPng: mockRenderMathToPng,
  warmMathRasterCache: vi.fn(async () => {}),
  clearMathRasterCache: vi.fn(),
  MATH_HOST_WIDTH_PX: 600,
}));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("../highlight", () => ({
  HLJS_COLORS: {},
  hljsToSpans: (code: string) => [{ text: code, color: null }],
  highlightToLines: (code: string) =>
    code
      .replace(/\n+$/, "")
      .split("\n")
      .map((line) => (line ? [{ text: line, color: null }] : [])),
}));
vi.mock("$lib/extensions/smiles/renderer", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/extensions/smiles/renderer")>();
  return {
    ...actual,
    ensureSmilesLoaded: vi.fn(async () => undefined),
    renderSmilesSvg: vi.fn(
      async () =>
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="25" viewBox="0 0 80 25"></svg>',
    ),
  };
});

const md = new MarkdownIt({ html: true })
  .use(vscodeKatex, {
    katex,
    enableBareBlocks: true,
    enableFencedBlocks: true,
  })
  .use(mathBracketsPlugin)
  .use(directivePlugin)
  .use(layoutPlugin);

beforeAll(() => {
  registerExtensionSchema("math", KATEX_OPTIONS_SCHEMA);
});

beforeEach(() => {
  clearMathCache();
  mockRenderMathToPng.mockClear();
  mockRenderMathToPng.mockImplementation(async () => ({
    png: new Uint8Array([1, 2, 3]),
    widthPx: 32,
    heightPx: 16,
  }));
});

async function renderFixture() {
  const source = readFileSync(fixturePath, "utf8");
  return generateTypst(md.parse(source, {}), { markdown: source });
}

describe("MathLayout-PdfRegressions fixture", () => {
  it("routes each regression example through the fixed layout/math paths", async () => {
    const doc = await renderFixture();
    const calls = mockRenderMathToPng.mock.calls.map(
      (c) => c[0] as Record<string, unknown>,
    );
    const display = calls.filter((o) => o.displayMode === true);
    const inline = calls.filter((o) => o.displayMode === false);

    // Example 1 + 2: untagged display math in natural/auto cells captures
    // intrinsically with hugging static tags and compact framing.
    const natural = display.filter(
      (o) => o.tex === "+" || o.tex === "\\rightleftharpoons",
    );
    expect(natural.length).toBeGreaterThan(0);
    for (const o of natural) {
      expect(o.intrinsicDisplay).toBe(true);
      expect(o.hugTag).toBe(true);
      expect(o.compactDisplay).toBe(true);
    }

    // Example 3: page-level display math (tagged and untagged) stays on
    // "auto" sizing — untagged intrinsic, tagged boxed — with compact height.
    const wide = display.filter((o) => String(o.tex).includes("\\mathcal{L}"));
    expect(wide).toHaveLength(3);
    for (const o of wide) {
      expect(o.intrinsicDisplay).toBe("auto");
      expect(o.compactDisplay).toBe(true);
      expect(o.layoutWidthPx).toBeCloseTo(((210 - 20) / 25.4) * 96, 1);
    }

    // Example 4 + 5: tagged display math in 4-column layout cells gets the
    // real content width (track share minus the gap) and boxed "auto" sizing.
    const cellMath = display.filter((o) =>
      String(o.tex).includes("\\frac{x^2}{y^2}"),
    );
    expect(cellMath.length).toBeGreaterThanOrEqual(3);
    for (const o of cellMath) {
      expect(o.intrinsicDisplay).toBe("auto");
      expect(o.compactDisplay).toBe(true);
      expect(o.layoutWidthPx).toBeCloseTo(
        (((210 - 20) / 25.4) * 96) / 4 - 16,
        1,
      );
    }

    // Example 6: inline chemistry keeps inline framing (no display-only
    // options) — the capture-side phantom fix handles its spacing.
    expect(inline.map((o) => o.tex)).toEqual(
      expect.arrayContaining(["\\ce{H2O}", "\\ce{H2SO4}", "\\ce{C6H12O6}"]),
    );
    for (const o of inline) {
      expect(o).not.toHaveProperty("intrinsicDisplay");
      expect(o).not.toHaveProperty("compactDisplay");
      expect(o).not.toHaveProperty("layoutWidthPx");
    }

    // Generated Typst carries the fit-content cols=auto row and the numeric
    // cell widths are embedded in the raster width hints (mock returns 32px
    // logical, so assert the structural layout markup and auto gutters).
    expect(doc.main).toContain("#align(center, block(width: auto, table(");
    expect(doc.main).toContain("column-gutter: 9.00pt");
    expect(doc.main).toContain("row-gutter: 9.00pt");
    expect(doc.main).toContain("inset: 0.00pt");
    expect(doc.main).toContain("columns: (1fr, auto, 1fr)");
  });
});
