import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import { analyzeTokens } from "$lib/utils/markdown-levels";
import { directivePlugin } from "../../directives";
import { extensionFencePlugin } from "../../fence-plugin";
import { registerExtension, resetExtensions } from "../../registry";
import type { FenceOptionSchema, MarkdownExtension } from "../../types";
import { layoutPlugin } from "../plugin";
import { layoutExtension } from "../index";

function createMd(): MarkdownIt {
  return new MarkdownIt({ html: true })
    .use(directivePlugin)
    .use(layoutPlugin)
    .use(extensionFencePlugin);
}

function render(content: string): string {
  return createMd().render(content);
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

const lines = (...rows: string[]) => rows.join("\n");

/** Fake diagram extension with a `scale` display-size option. */
function registerDiagExtension(): Array<Record<string, unknown>> {
  const calls: Array<Record<string, unknown>> = [];
  const schema: FenceOptionSchema = {
    align: {
      type: "string",
      default: "center",
      values: ["left", "center", "right"],
    },
    fitToWidth: { type: "boolean", default: true },
    scale: { type: "number", default: 1, min: 0.25, max: 4 },
  };
  const ext: MarkdownExtension = {
    id: "diag",
    label: "Diag test extension",
    triggerLanguages: ["diag"],
    detect: () => false,
    fenceOptionsSchema: schema,
    renderFence(_content, _language, options) {
      calls.push(options);
      return `<div class="diag-block"></div>`;
    },
  };
  registerExtension(ext);
  return calls;
}

/** Fake Mermaid-like extension with a `maxWidth` display-size option. */
function registerWideExtension(): Array<Record<string, unknown>> {
  const calls: Array<Record<string, unknown>> = [];
  const schema: FenceOptionSchema = {
    maxWidth: { type: "number", default: 800, min: 200, max: 2000 },
  };
  const ext: MarkdownExtension = {
    id: "wide",
    label: "Wide test extension",
    triggerLanguages: ["wide"],
    detect: () => false,
    fenceOptionsSchema: schema,
    renderFence(_content, _language, options) {
      calls.push(options);
      return `<div class="wide-block"></div>`;
    },
  };
  registerExtension(ext);
  return calls;
}

beforeEach(() => {
  resetExtensions();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("layoutPlugin — block rule", () => {
  it("renders a 2-column grid with two cells", () => {
    const html = render(lines("::: {cols=2}", "left", "|||", "right", ":::"));
    expect(html).toContain('class="md-layout md-layout-grid"');
    expect(html).toContain('data-cols="2"');
    expect(html).toContain("--layout-cols: repeat(2, minmax(0, 1fr))");
    expect(count(html, 'class="md-layout-cell"')).toBe(2);
  });

  it("wraps multi-row grids and numbers rows/columns", () => {
    const html = render(
      lines("::: {cols=2}", "a", "|||", "b", "|||", "c", ":::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(3);
    expect(count(html, 'data-row="1"')).toBe(2);
    expect(count(html, 'data-row="2"')).toBe(1);
  });

  it("renders ordinary fences inside cells", () => {
    const html = render(
      lines("::: {cols=1}", "```text", "hello", "```", ":::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).toContain("<pre");
    expect(html).toContain("hello");
  });

  it("renders containers inside list items (close at the item's indent)", () => {
    const html = render(lines("- item", "", "  ::: {cols=1}", "  x", "  :::"));
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).toContain("x");
  });

  it("closes containers at deeper indents inside list items", () => {
    // The close line is indented beyond the raw `^ {0,3}` a top-level rule
    // would see, but is flush content inside the list item — it must close.
    const html = render(
      lines("- item", "", "  ::: {cols=1}", "  x", "    :::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).not.toContain(":::");
  });

  it("renders containers in multi-digit ordered-list items", () => {
    // `10. ` items indent their content by 4 raw spaces — beyond the old
    // raw-indent caps for both the open and the close marker.
    const html = render(
      lines("10. item", "", "    ::: {cols=1}", "    x", "    :::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).not.toContain(":::");
  });

  it("renders containers in nested list items", () => {
    const html = render(
      lines("- a", "  - b", "", "    ::: {cols=1}", "    x", "    :::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).not.toContain(":::");
  });

  it("renders containers in blockquotes", () => {
    const html = render(lines("> ::: {cols=1}", "> x", "> :::"));
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).toContain("x");
    expect(html).not.toContain(":::");
  });

  it("treats deeper-indented ||| as cell dividers inside list items", () => {
    const html = render(
      lines("- item", "", "  ::: {cols=2}", "  a", "    |||", "  b", "  :::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(2);
  });

  it("treats indented-code :::/||| as literal content", () => {
    // Four raw spaces at the top level is an indented code block: its
    // `|||` is not a divider and its `:::` is not a close.
    const html = render(
      lines("::: {cols=2}", "a", "    |||", "|||", "b", ":::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(2);
    expect(html).toContain("|||");
  });

  it("treats ||| inside code fences as literal content", () => {
    const html = render(
      lines("::: {cols=1}", "```text", "|||", "```", "after", ":::"),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).toContain("|||");
    expect(html).toContain("after");
  });

  it("rejects nested containers (bare ::: closes, ::: {…} is text)", () => {
    const html = render(
      lines("::: {cols=2}", "::: {cols=3}", "inner", ":::", "after", ":::"),
    );
    expect(count(html, 'class="md-layout ')).toBe(1);
    expect(html).toContain("::: {cols=3}");
    expect(html).toContain("inner");
  });

  it("treats an unclosed ::: as plain text", () => {
    const html = render(lines("::: {cols=2}", "hello"));
    expect(html).not.toContain("md-layout");
    expect(html).toContain("::: {cols=2}");
    expect(html).toContain("hello");
  });

  it("supports the leading ||| form for cell-1 attributes", () => {
    const html = render(
      lines(
        "::: {cols=2}",
        "||| {span=2}",
        "head",
        "|||",
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect(count(html, 'class="md-layout-cell"')).toBe(3);
    expect(html).toContain('data-span="2"');
    expect(html).toContain("grid-column: span 2");
    expect(html).toContain("head");
  });

  it("keeps a zero-divider container valid as a single cell", () => {
    const html = render(lines("::: {border}", "solo", ":::"));
    expect(count(html, 'class="md-layout-cell"')).toBe(1);
    expect(html).toContain('data-border="true"');
    expect(html).toContain("solo");
  });

  it("creates explicit empty cells for consecutive dividers", () => {
    const html = render(lines("::: {cols=2}", "a", "|||", "|||", "b", ":::"));
    expect(count(html, 'class="md-layout-cell"')).toBe(3);
  });

  it("anchors data-line on the container and each cell", () => {
    const html = render(lines("::: {cols=2}", "a", "|||", "b", ":::"));
    expect(html).toContain('data-line="1"'); // container opener
    expect(html).toContain('data-line="2"'); // cell 0 first content line
    expect(html).toContain('data-line="4"'); // cell 1 first content line
  });
});

describe("layoutPlugin — resolve pass", () => {
  it("emits --cell-scale on scaled cells only", () => {
    const scaled = render(
      lines("::: {cols=2 scale=1.5}", "a", "||| {scale=0.8}", "b", ":::"),
    );
    expect(scaled).toContain("--cell-scale: 1.5");
    expect(scaled).toContain("--cell-scale: 0.8");

    const plain = render(lines("::: {cols=2}", "a", "|||", "b", ":::"));
    expect(plain).not.toContain("--cell-scale");
  });

  it("applies colN widths to the grid template", () => {
    const html = render(
      lines('::: {cols=2 col2="width=40"}', "a", "|||", "b", ":::"),
    );
    expect(html).toContain("--layout-cols: minmax(0, 60fr) minmax(0, 40fr)");
  });

  it("renders cols=auto as the flex flow mode", () => {
    const html = render(lines("::: {cols=auto}", "a", "|||", "$x$", ":::"));
    expect(html).toContain('class="md-layout md-layout-auto"');
    expect(html).toContain('data-cols="auto"');
  });

  it("emits data-col-width for natural-width columns", () => {
    const html = render(
      lines('::: {cols=2 col2="width=auto"}', "a", "|||", "b", ":::"),
    );
    expect(count(html, 'data-col-width="auto"')).toBe(1);

    const plain = render(lines("::: {cols=2}", "a", "|||", "b", ":::"));
    expect(plain).not.toContain("data-col-width");
  });

  it("resolves grid geometry onto the tokens for exporters", () => {
    const env: Record<string, unknown> = {};
    const tokens = createMd().parse(
      lines("::: {cols=2}", "a", "||| {scale=2}", "b", ":::"),
      env,
    ) as Array<{ type: string; meta?: Record<string, unknown> }>;
    const open = tokens.find((t) => t.type === "layout_open");
    const grid = open?.meta?.resolvedGrid as { colCount: number } | undefined;
    expect(grid?.colCount).toBe(2);
    const cells = tokens.filter((t) => t.type === "layout_cell_open");
    expect(
      cells.map((c) => (c.meta?.resolvedCell as { col: number }).col),
    ).toEqual([1, 2]);
    expect(
      (cells[1].meta?.resolvedCell as { scale: number }).scale,
    ).toBeCloseTo(2);
  });
});

describe("layoutPlugin — container id", () => {
  it("writes the #id sugar onto the grid div", () => {
    const html = render(
      lines("::: {cols=2 #demo-bullets}", "a", "|||", "b", ":::"),
    );
    expect(html).toContain('id="demo-bullets"');
    expect(count(html, 'id="demo-bullets"')).toBe(1);
  });

  it("omits the id attribute when the container has none", () => {
    const html = render(lines("::: {cols=2}", "a", "|||", "b", ":::"));
    expect(html).not.toContain('id="');
  });

  it("keeps ids off cell divs", () => {
    const html = render(
      lines("::: {cols=2}", "a", "||| {#cell-id}", "b", ":::"),
    );
    expect(html).not.toContain('id="cell-id"');
    expect(html).not.toContain('id="');
  });
});

describe("layoutPlugin — fence cell fallbacks (§6.3/§6.4)", () => {
  it("multiplies fence scale by the cell scale", () => {
    const calls = registerDiagExtension();
    render(
      lines("::: {cols=1 scale=2}", "```diag {scale=1.5}", "x", "```", ":::"),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].scale).toBeCloseTo(3);
  });

  it("clamps the effective scale to the option range", () => {
    const calls = registerDiagExtension();
    render(
      lines("::: {cols=1 scale=3}", "```diag {scale=2}", "x", "```", ":::"),
    );
    expect(calls[0].scale).toBe(4);
  });

  it("multiplies maxWidth-style size options", () => {
    const calls = registerWideExtension();
    render(lines("::: {cols=1 scale=1.5}", "```wide", "x", "```", ":::"));
    expect(calls[0].maxWidth).toBeCloseTo(1200);
  });

  it("falls back to the cell align unless fence attrs or directives set it", () => {
    const calls = registerDiagExtension();
    render(
      lines('::: {cols=1 col1="align=right"}', "```diag", "x", "```", ":::"),
    );
    expect(calls[0].align).toBe("right");

    render(
      lines(
        '::: {cols=1 col1="align=right"}',
        "```diag {align=left}",
        "x",
        "```",
        ":::",
      ),
    );
    expect(calls[1].align).toBe("left");

    render(
      lines(
        "<!-- diag: align=center -->",
        "",
        '::: {cols=1 col1="align=right"}',
        "```diag",
        "x",
        "```",
        ":::",
      ),
    );
    expect(calls[2].align).toBe("center");
  });

  it("leaves fences outside layout cells untouched", () => {
    const calls = registerDiagExtension();
    render(lines("```diag", "x", "```"));
    expect(calls[0].scale).toBe(1);
    expect(calls[0].align).toBe("center");
    expect(calls[0].fitToWidth).toBe(true);
  });

  it("maps cell overflow to the fitToWidth fallback, below explicit values", () => {
    const calls = registerDiagExtension();
    render(lines("::: {cols=1 overflow=scroll}", "```diag", "x", "```", ":::"));
    expect(calls[0].fitToWidth).toBe(false); // scroll keeps size

    render(
      lines(
        "::: {cols=1 overflow=scroll}",
        "```diag {fitToWidth=true}",
        "x",
        "```",
        ":::",
      ),
    );
    expect(calls[1].fitToWidth).toBe(true); // fence attr wins

    render(
      lines(
        "<!-- diag: fitToWidth=true -->",
        "",
        "::: {cols=1 overflow=scroll}",
        "```diag",
        "x",
        "```",
        ":::",
      ),
    );
    expect(calls[2].fitToWidth).toBe(true); // directive wins

    render(
      lines(
        "::: {cols=1}",
        "||| {overflow=scroll}",
        "```diag",
        "x",
        "```",
        ":::",
      ),
    );
    expect(calls[3].fitToWidth).toBe(false); // cell-level overflow
  });
});

describe("layoutPlugin — border regimes (§3/§6.2)", () => {
  /** Resolved per-cell `data-border` values in document order. */
  function cellBorders(html: string): string[] {
    return [
      ...html.matchAll(
        /class="md-layout-cell"[^>]*data-border="(true|false)"/g,
      ),
    ].map((m) => m[1]);
  }

  function containerBorder(html: string): string {
    return (
      /class="md-layout [^"]*"[^>]*data-border="(true|false)"/.exec(
        html,
      )?.[1] ?? ""
    );
  }

  it("draws the array grid for container border", () => {
    const html = render(lines("::: {cols=2 border}", "a", "|||", "b", ":::"));
    expect(containerBorder(html)).toBe("true"); // regime
    expect(cellBorders(html)).toEqual(["true", "true"]);
  });

  it("keeps the regime off for plain grids", () => {
    const html = render(lines("::: {cols=2}", "a", "|||", "b", ":::"));
    expect(containerBorder(html)).toBe("false");
    expect(cellBorders(html)).toEqual(["false", "false"]);
  });

  it("boxes a single cell (emphasis) and turns the regime on", () => {
    const html = render(
      lines("::: {cols=2}", "||| {border}", "a", "|||", "b", ":::"),
    );
    expect(containerBorder(html)).toBe("true");
    expect(cellBorders(html)).toEqual(["true", "false"]);
  });

  it("punches holes with border=false and bands columns", () => {
    const hole = render(
      lines(
        "::: {cols=2 border}",
        "||| {border=false}",
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect(cellBorders(hole)).toEqual(["false", "true"]);

    const band = render(
      lines('::: {cols=2 col2="border"}', "a", "|||", "b", ":::"),
    );
    expect(cellBorders(band)).toEqual(["false", "true"]);
  });
});

describe("layout detectors", () => {
  it("flags layout containers and attributed cells", () => {
    const env: Record<string, unknown> = {};
    const content = lines(
      "::: {cols=2}",
      "||| {span=2}",
      "a",
      "|||",
      "b",
      ":::",
    );
    const tokens = createMd().parse(content, env);
    const used = analyzeTokens(tokens, env);

    const layout = used.find((f) => f.id === "layout-blocks");
    expect(layout?.lines).toEqual([1]);

    const settings = used.find((f) => f.id === "extension-settings");
    expect(settings?.lines).toHaveLength(2);
    expect(settings?.lines).toEqual(expect.arrayContaining([1, 2]));
  });

  it("does not flag bare markers as extension settings", () => {
    const env: Record<string, unknown> = {};
    const tokens = createMd().parse(lines(":::", "a", "|||", "b", ":::"), env);
    const used = analyzeTokens(tokens, env);

    expect(used.find((f) => f.id === "layout-blocks")?.lines).toEqual([1]);
    expect(
      used.find((f) => f.id === "extension-settings")?.lines ?? [],
    ).toEqual([]);
  });

  it("detects layout documents through the extension pre-scan", () => {
    expect(layoutExtension.detect(lines("::: {cols=2}", "a", ":::"))).toBe(
      true,
    );
    expect(layoutExtension.detect("<!-- layout: gap=8 -->")).toBe(true);
    expect(layoutExtension.detect("plain text")).toBe(false);
  });
});
