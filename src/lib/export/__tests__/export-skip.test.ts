// @vitest-environment jsdom
/**
 * `<!-- export: skip -->` — the export-only document directive.
 *
 * Covers the filter's stream surgery (balance, `!skip` re-enable, directive
 * state remap), the renderMarkdown `forExport` contract, and one regression
 * per exporter family (HTML, ODT, DOCX, Typst/PDF): a skipped region must
 * never reach exported output, while its surroundings always must.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

// Same Tauri/rasterization mock preamble as odt.test.ts / docx.test.ts —
// the family tests run the real exporters over plain-text documents.
const { mockRasterizeSvg, mockRenderMathToPng, mockRenderMathToMathml } =
  vi.hoisted(() => ({
    mockRasterizeSvg: vi.fn(async () => new Uint8Array([1, 2, 3])),
    mockRenderMathToPng: vi.fn(async () => ({
      png: new Uint8Array([1, 2, 3]),
      widthPx: 32,
      heightPx: 16,
    })),
    mockRenderMathToMathml: vi.fn(),
  }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("highlight.js", () => ({
  default: {
    highlight: vi.fn((code: string) => ({
      value: code
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#x27;"),
    })),
    highlightAuto: vi.fn((code: string) => ({
      value: code
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#x27;"),
    })),
  },
}));
vi.mock("../svg-rasterize", () => ({ rasterizeSvg: mockRasterizeSvg }));
vi.mock("../math-render", async (importOriginal) => {
  const original = await importOriginal<typeof import("../math-render")>();
  mockRenderMathToMathml.mockImplementation((tex, displayMode, opts) =>
    original.renderMathToMathml(tex, displayMode, opts),
  );
  return {
    ...original,
    renderMathToMathml: mockRenderMathToMathml,
    renderMathToPng: mockRenderMathToPng,
    MATH_HOST_WIDTH_PX: 600,
  };
});

import MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import { directivePlugin, getDirectiveState } from "$lib/extensions/directives";
import { registerExportDirectiveSchema } from "$lib/extensions/export-directive";
import { renderMarkdown } from "$lib/utils/markdown-render";
import { filterExportSkipped } from "../skip";
import { buildStandaloneHtml } from "../document";
import { generateTypst } from "../typst/generate";
import { getContentXml } from "./odt-harness";
import { getDocumentXml } from "./docx-harness";

/** Document with a skipped region between two exported paragraphs. */
const SRC = `# Title

before

<!-- export: skip -->

SKIPME

<!-- export: !skip -->

after
`;

/** Parse with directive support (the bare harness parser for unit tests). */
function parse(src: string): {
  md: MarkdownIt;
  tokens: Token[];
  env: Record<string, unknown>;
} {
  const md = new MarkdownIt({ html: true }).use(directivePlugin);
  const env: Record<string, unknown> = {};
  const tokens = md.parse(src, env);
  return { md, tokens, env };
}

/** Every open token must find its close; the walker must never go negative. */
function assertBalanced(tokens: Token[]): void {
  let depth = 0;
  for (const token of tokens) {
    depth += token.nesting;
    expect(depth).toBeGreaterThanOrEqual(0);
  }
  expect(depth).toBe(0);
}

beforeAll(() => {
  // Directive parsing needs the export schema registered (production gets
  // this from registerBuiltinExtensions at startup).
  registerExportDirectiveSchema();
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("filterExportSkipped", () => {
  it("drops the skipped region and keeps the surrounding blocks", () => {
    const { md, tokens, env } = parse(SRC);
    const filtered = filterExportSkipped(tokens, env);
    const html = md.renderer.render(filtered, md.options, env);
    expect(html).toContain("before");
    expect(html).toContain("after");
    expect(html).not.toContain("SKIPME");
    assertBalanced(filtered);
  });

  it("is a no-op without skip directives", () => {
    const { tokens, env } = parse("# T\n\none\n\ntwo\n");
    const filtered = filterExportSkipped(tokens, env);
    expect(filtered.length).toBe(tokens.length);
  });

  it("skips until !skip — a lone skip hides the rest of the document", () => {
    const { md, tokens, env } = parse(
      "before\n\n<!-- export: skip -->\n\nhidden\n",
    );
    const filtered = filterExportSkipped(tokens, env);
    const html = md.renderer.render(filtered, md.options, env);
    expect(html).toContain("before");
    expect(html).not.toContain("hidden");
    assertBalanced(filtered);
  });

  it("keeps pairs balanced when the directive lands inside a blockquote", () => {
    const src = `> before
>
> <!-- export: skip -->
>
> SKIPME
`;
    const { md, tokens, env } = parse(src);
    const filtered = filterExportSkipped(tokens, env);
    assertBalanced(filtered);
    const html = md.renderer.render(filtered, md.options, env);
    expect(html).toContain("before");
    expect(html).not.toContain("SKIPME");
  });

  it("remaps directive state onto the filtered stream positions", () => {
    const { tokens, env } = parse(SRC);
    const filtered = filterExportSkipped(tokens, env);
    // The stream shrank (the skipped region is gone)...
    expect(filtered.length).toBeLessThan(tokens.length);
    // ...so old stream positions no longer line up. The "after" paragraph
    // sits at a new index; its effective export state must be the `!skip`
    // one even though the directives were re-anchored.
    const afterIdx = filtered.findIndex(
      (t) => t.type === "inline" && t.content === "after",
    );
    expect(afterIdx).toBeGreaterThan(-1);
    expect(getDirectiveState(env, "export", afterIdx).skip).toBe(false);
  });
});

describe("renderMarkdown forExport", () => {
  it("keeps skipped regions in the normal (viewer) render", async () => {
    const r = await renderMarkdown(SRC);
    expect(r.html).toContain("SKIPME");
  });

  it("drops skipped regions from html and tokens when forExport", async () => {
    const r = await renderMarkdown(SRC, null, { forExport: true });
    expect(r.html).toContain("before");
    expect(r.html).toContain("after");
    expect(r.html).not.toContain("SKIPME");
    const texts = r.tokens.map((t) => t.content).join("\n");
    expect(texts).not.toContain("SKIPME");
    assertBalanced(r.tokens);
  });

  it("never emits the directive comments themselves", async () => {
    const normal = await renderMarkdown(SRC);
    const exported = await renderMarkdown(SRC, null, { forExport: true });
    for (const html of [normal.html, exported.html]) {
      expect(html).not.toContain("export: skip");
      expect(html).not.toContain("export: !skip");
    }
  });
});

describe("export: skip per exporter family", () => {
  it("HTML export omits the skipped region", async () => {
    const { html } = await renderMarkdown(SRC, null, { forExport: true });
    const { html: standalone } = await buildStandaloneHtml(html, null, "Doc", {
      cssText: "",
    });
    expect(standalone).toContain("before");
    expect(standalone).toContain("after");
    expect(standalone).not.toContain("SKIPME");
  });

  it("ODT export omits the skipped region", async () => {
    const contentXml = await getContentXml(SRC);
    expect(contentXml).toContain("before");
    expect(contentXml).toContain("after");
    expect(contentXml).not.toContain("SKIPME");
  });

  it("DOCX export omits the skipped region", async () => {
    const documentXml = await getDocumentXml(SRC);
    expect(documentXml).toContain("before");
    expect(documentXml).toContain("after");
    expect(documentXml).not.toContain("SKIPME");
  });

  it("Typst/PDF export omits the skipped region", async () => {
    const { tokens, env } = parse(SRC);
    const filtered = filterExportSkipped(tokens, env);
    const doc = await generateTypst(filtered, { markdown: SRC });
    expect(doc.main).toContain("before");
    expect(doc.main).toContain("after");
    expect(doc.main).not.toContain("SKIPME");
  });
});
