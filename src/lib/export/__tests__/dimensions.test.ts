import { describe, expect, it } from "vitest";
import {
  LINE_CENTER_ABOVE_BASELINE_PX,
  computeMermaidFrameDims,
  computeVegaLiteFrameDims,
  fitFrameToPage,
  inlineMathShiftPx,
  viewerToPageScale,
} from "../dimensions";
import { VIEWER_CONTENT_MAX_WIDTH_PX } from "$lib/constants/layout";

describe("fitFrameToPage", () => {
  it("passes through drawings that fit the page content width", () => {
    expect(fitFrameToPage(600, 400, 200)).toEqual({
      frameWidthPx: 400,
      frameHeightPx: 200,
    });
  });

  it("clamps wider drawings to the page content width, preserving aspect", () => {
    const frame = fitFrameToPage(600, 1200, 300);
    expect(frame.frameWidthPx).toBe(600);
    expect(frame.frameHeightPx).toBe(150);
  });
});

describe("computeMermaidFrameDims", () => {
  it("scales the natural size by the viewer-to-page ratio when fitting", () => {
    const frame = computeMermaidFrameDims({
      pageContentWidthPx: 600,
      naturalWidthPx: 800,
      naturalHeightPx: 400,
      maxWidth: Number.POSITIVE_INFINITY,
      fitToWidth: true,
    });
    // 800px natural is capped at the viewer column (800) and mapped onto
    // the 600px page content width.
    expect(frame.frameWidthPx).toBe(600);
    expect(frame.frameHeightPx).toBe(300);
  });

  it("honors maxWidth when smaller than the viewer column", () => {
    const frame = computeMermaidFrameDims({
      pageContentWidthPx: 600,
      naturalWidthPx: 800,
      naturalHeightPx: 400,
      maxWidth: 400,
      fitToWidth: true,
    });
    expect(frame.frameWidthPx).toBeCloseTo(400 * viewerToPageScale(600));
    expect(frame.frameHeightPx).toBeCloseTo(200 * viewerToPageScale(600));
  });

  it("maps natural size to the page scale for fitToWidth:false, clamping to the page", () => {
    const wide = computeMermaidFrameDims({
      pageContentWidthPx: 600,
      naturalWidthPx: 1200,
      naturalHeightPx: 300,
      maxWidth: 400,
      fitToWidth: false,
    });
    expect(wide.frameWidthPx).toBe(600);
    expect(wide.frameHeightPx).toBe(150);

    // Even the non-fit path is mapped onto the page scale (600/800 = 0.75).
    const narrow = computeMermaidFrameDims({
      pageContentWidthPx: 600,
      naturalWidthPx: 100,
      naturalHeightPx: 50,
      maxWidth: 400,
      fitToWidth: false,
    });
    expect(narrow).toEqual({ frameWidthPx: 75, frameHeightPx: 37.5 });
  });

  it("scales by the page width, then clamps to a narrow cell", () => {
    const frame = computeMermaidFrameDims({
      pageContentWidthPx: 600,
      availableWidthPx: 224,
      naturalWidthPx: 320,
      naturalHeightPx: 160,
      maxWidth: Number.POSITIVE_INFINITY,
      fitToWidth: true,
    });
    // 320 · 600/800 = 240px page-space content; clamp to the 224px cell.
    expect(frame.frameWidthPx).toBe(224);
    expect(frame.frameHeightPx).toBe(112);
  });

  it("keeps the natural page-space size when it fits the cell", () => {
    const frame = computeMermaidFrameDims({
      pageContentWidthPx: 600,
      availableWidthPx: 300,
      naturalWidthPx: 320,
      naturalHeightPx: 160,
      maxWidth: Number.POSITIVE_INFINITY,
      fitToWidth: true,
    });
    expect(frame.frameWidthPx).toBe(240);
    expect(frame.frameHeightPx).toBe(120);
  });

  it("returns invalid natural sizes unchanged", () => {
    expect(
      computeMermaidFrameDims({
        pageContentWidthPx: 600,
        naturalWidthPx: 0,
        naturalHeightPx: 400,
        maxWidth: 400,
        fitToWidth: true,
      }),
    ).toEqual({ frameWidthPx: 0, frameHeightPx: 400 });
  });
});

describe("computeVegaLiteFrameDims", () => {
  it("ignores maxWidth (charts size from their spec)", () => {
    expect(
      computeVegaLiteFrameDims({
        pageContentWidthPx: 600,
        naturalWidthPx: 800,
        naturalHeightPx: 400,
        fitToWidth: true,
      }),
    ).toEqual(
      computeMermaidFrameDims({
        pageContentWidthPx: 600,
        naturalWidthPx: 800,
        naturalHeightPx: 400,
        maxWidth: Number.POSITIVE_INFINITY,
        fitToWidth: true,
      }),
    );
    expect(
      computeVegaLiteFrameDims({
        pageContentWidthPx: 600,
        naturalWidthPx: 800,
        naturalHeightPx: 400,
        fitToWidth: true,
      }),
    ).not.toEqual(
      computeMermaidFrameDims({
        pageContentWidthPx: 600,
        naturalWidthPx: 800,
        naturalHeightPx: 400,
        maxWidth: 1,
        fitToWidth: true,
      }),
    );
  });
});

describe("inlineMathShiftPx", () => {
  it("centers the frame and lifts it to the line-box center height", () => {
    expect(inlineMathShiftPx(20)).toBe(10 - LINE_CENTER_ABOVE_BASELINE_PX);
    expect(inlineMathShiftPx(0)).toBe(-LINE_CENTER_ABOVE_BASELINE_PX);
  });
});

describe("viewerToPageScale", () => {
  it("maps the viewer column onto the page content width", () => {
    expect(viewerToPageScale(VIEWER_CONTENT_MAX_WIDTH_PX)).toBe(1);
    expect(viewerToPageScale(600)).toBe(600 / VIEWER_CONTENT_MAX_WIDTH_PX);
  });
});
