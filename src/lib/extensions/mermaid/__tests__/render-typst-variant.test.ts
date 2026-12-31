/**
 * The typeset-PDF Mermaid variant (plan §5.5): the shared export pipeline
 * (label conversion → paint/font materialization → id namespacing), but
 * theme-aware — dark app themes get dark diagrams — with label math inked
 * in the diagram theme's color. Also guards the neutral-export contract of
 * the shared `ensureInitialized` config this variant extends.
 */
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearMermaidCache,
  renderMermaidSvgForExport,
  renderMermaidSvgForTypst,
} from "../renderer";

/** Fixture with a root style rule (label ink) and a text node (font stamping). */
const RAW_SVG =
  '<svg id="root1" width="100%" height="auto" style="max-width: 640px;" viewBox="0 0 640 320"><style>#root1 { font-family: sans-serif; font-size: 16px; fill: #e6edf3; }</style><g><text x="0" y="10">A</text></g></svg>';

const order = vi.hoisted(() => [] as string[]);
const convertOptions = vi.hoisted(() => [] as unknown[]);

const mermaidMock = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock("mermaid", () => ({ default: mermaidMock }));

vi.mock("../text-offsets", () => ({
  normalizeSvgTextOffsets: vi.fn((svg: string) => {
    order.push("normalize");
    return svg;
  }),
}));

vi.mock("../svg-css", () => ({
  clampNegativeStrokeWidths: vi.fn((svg: string) => {
    order.push("clamp");
    return svg;
  }),
}));

vi.mock("../label-paint", () => ({
  pinLabelMathPaint: vi.fn((svg: string) => {
    order.push("pin");
    return svg;
  }),
  pinLabelInkFloor: (svg: string) => svg,
}));

vi.mock("../math-labels", () => ({
  rasterizeMermaidLabelMath: vi.fn(async (svg: string) => {
    order.push("rasterize");
    return svg;
  }),
}));

vi.mock("$lib/export/svg-fonts", () => ({
  bakeSvgTextStyles: vi.fn((svg: string) => {
    order.push("bake");
    return svg;
  }),
}));

vi.mock("../fo-labels", () => ({
  convertForeignObjectLabels: vi.fn(async (svg: string, options?: unknown) => {
    order.push("convert");
    convertOptions.push(options);
    return svg;
  }),
}));

function setAppTheme(type: "dark" | "light"): void {
  if (type === "dark") {
    document.documentElement.setAttribute("data-theme", "dark");
    document.documentElement.setAttribute("data-theme-id", "github-dark");
  } else {
    document.documentElement.setAttribute("data-theme", "light");
    document.documentElement.setAttribute("data-theme-id", "github-light");
  }
}

describe("renderMermaidSvgForTypst", () => {
  beforeEach(() => {
    clearMermaidCache();
    order.length = 0;
    convertOptions.length = 0;
    mermaidMock.initialize.mockReset();
    mermaidMock.render.mockReset();
    mermaidMock.render.mockResolvedValue({ svg: RAW_SVG });
    setAppTheme("dark");
  });

  it("runs the shared chain: normalize → clamp → pin → convert → bake font sizes", async () => {
    await renderMermaidSvgForTypst("graph LR; A-->B");

    // The font bake runs last, while the SVG's <style> cascade is still
    // live (svg-fonts.ts) — it is what keeps C4 sublabels at the browser's
    // 10.5px instead of the compounded attribute chain.
    expect(order).toEqual(["normalize", "clamp", "pin", "convert", "bake"]);
  });

  it("renders in the app theme — dark themes get dark diagrams", async () => {
    await renderMermaidSvgForTypst("graph LR; A-->B");
    expect(mermaidMock.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        theme: "base",
        themeVariables: expect.objectContaining({ background: "#15171c" }),
      }),
    );

    await renderMermaidSvgForTypst("graph LR; A-->C");
    setAppTheme("light");
    await renderMermaidSvgForTypst("graph LR; A-->D");
    expect(mermaidMock.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        theme: "base",
        themeVariables: expect.objectContaining({ background: "#fafafa" }),
      }),
    );
  });

  it("uses the concrete export font stack (standalone-SVG safe)", async () => {
    await renderMermaidSvgForTypst("graph LR; A-->B");
    const config = mermaidMock.initialize.mock.calls[0][0];
    expect(config.fontFamily).toContain("trebuchet");
    expect(config.fontFamily).not.toBe("inherit");
  });

  it("inks label math in the diagram theme's text color", async () => {
    await renderMermaidSvgForTypst("graph LR; A-->B");

    // themeTextColorFromSvg reads `#root1 { … fill: #e6edf3 … }`.
    expect(convertOptions).toEqual([{ labelColor: "#e6edf3" }]);
  });

  it("materializes paint and fonts for usvg/resvg consumers", async () => {
    const svg = await renderMermaidSvgForTypst("graph LR; A-->B");

    expect(svg).not.toContain("<style");
    expect(svg).toContain("font-family=");
    expect(svg).toContain("mmd-typst-");
  });

  it("pins an explicit render width for standalone downloads", async () => {
    const gantt =
      "gantt\n    title Plan\n    section S\n    Task :a1, 2024-01-01, 2d";
    await renderMermaidSvgForTypst(gantt, {}, 512);
    expect(mermaidMock.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        gantt: expect.objectContaining({ useWidth: 512 }),
      }),
    );
    // A different pinned width must reinitialize (the cache key includes it).
    await renderMermaidSvgForTypst(gantt, {}, 640);
    expect(mermaidMock.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        gantt: expect.objectContaining({ useWidth: 640 }),
      }),
    );
  });

  it("keeps the export variant in the theme's light form (contract of the shared config)", async () => {
    setAppTheme("dark");
    await renderMermaidSvgForExport("graph LR; A-->B");
    // The document's themes are kept — in the theme's light form: the
    // accent hue follows the theme, but surfaces stay light so a dark
    // theme's export prints like a light one's page.
    expect(mermaidMock.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        theme: "base",
        themeVariables: expect.objectContaining({ background: "#fafafa" }),
      }),
    );
  });
});
