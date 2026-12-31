// @vitest-environment node
import { describe, it, expect } from "vitest";
import { imageOptionGroups, RESOLUTION_CHOICES } from "../image-options";
import { neutralDocumentOptionGroups } from "../options-copy";
import {
  IMAGE_RESOLUTION_OPTION_ID,
  IMAGE_TRANSPARENT_BG_OPTION_ID,
} from "../option-ids";
import type { ExportContext } from "../types";

const CTX: ExportContext = {
  markdown: "",
  html: "",
  frontmatter: null,
  fileName: "test.md",
  tokens: [],
};

describe("image option groups", () => {
  it("declares the PNG resolution and transparent-background options", () => {
    const [group] = imageOptionGroups();
    expect(group.label).toBe("PNG image");
    const resolution = group.options.find(
      (o) => o.id === IMAGE_RESOLUTION_OPTION_ID,
    );
    const transparent = group.options.find(
      (o) => o.id === IMAGE_TRANSPARENT_BG_OPTION_ID,
    );
    expect(resolution?.kind).toBe("select");
    expect(resolution?.value).toBe(2);
    expect(resolution?.choices).toEqual(RESOLUTION_CHOICES);
    expect(transparent?.kind).toBe("toggle");
    expect(transparent?.value).toBe(false);
  });

  it("shares the exact resolution choices with the export dialogs", () => {
    const groups = neutralDocumentOptionGroups({
      ctx: CTX,
      ids: {
        includeFrontmatter: "x.frontmatter",
        rasterizeMath: "x.math",
        svgOption: "x.svg",
        diagramThemes: "x.themes",
        rasterResolution: "x.resolution",
      },
      copy: {
        svgGroupLabel: "SVG",
        mathHint: "",
        svgLabel: "SVG",
        svgHint: "",
        svgDefault: false,
        resolutionHint: "",
      },
    });
    const resolution = groups
      .flatMap((g) => g.options)
      .find((o) => o.id === "x.resolution");
    expect(resolution?.value).toBe(2);
    expect(resolution?.choices).toEqual(RESOLUTION_CHOICES);
    expect(RESOLUTION_CHOICES.map((c) => c.label)).toEqual([
      "1× (96 DPI)",
      "2× (192 DPI) (default)",
      "3× (288 DPI)",
      "4× (384 DPI)",
    ]);
  });
});
