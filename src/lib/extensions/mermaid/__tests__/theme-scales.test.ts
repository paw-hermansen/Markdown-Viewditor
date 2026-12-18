import { describe, expect, it } from "vitest";
import {
  remapSankeyPalette,
  repairC4HardcodedPaint,
  repairTimelineHardcodedPaint,
} from "../renderer";
import {
  appC4Variables,
  appThemeVariables,
  contrastInk,
  mermaidScaleVariables,
} from "../theme";
import { contrastRatio, hexToHsl } from "$lib/utils/color";

describe("repairC4HardcodedPaint", () => {
  it("remaps C4's hard-coded relationship paint to the theme ink", () => {
    const svg =
      '<line stroke="#444444" x1="0"/><text fill="#444444">Uses</text>';
    expect(repairC4HardcodedPaint(svg, "#cccccc")).toBe(
      '<line stroke="#cccccc" x1="0"/><text fill="#cccccc">Uses</text>',
    );
  });

  it("leaves other paint alone", () => {
    const svg = '<rect fill="#4d1037"/><text fill="#cccccc">x</text>';
    expect(repairC4HardcodedPaint(svg, "#cccccc")).toBe(svg);
  });
});

describe("mermaidScaleVariables", () => {
  it("cycles the categorical palette through the 12 scales", () => {
    const vars = mermaidScaleVariables(["#111111", "#eeeeee"], "#fafafa");
    expect(vars.cScale0).toBe("#111111");
    expect(vars.cScale2).toBe("#111111");
    expect(vars.pie1).toBe("#111111");
    expect(vars.git0).toBe("#111111");
    // Label ink contrasts its fill.
    expect(vars.cScaleLabel0).not.toBe(vars.cScale0);
    expect(vars.cScaleLabel1).not.toBe(vars.cScale1);
  });

  it("carries the same wheel through gitGraph branches and journey actors", () => {
    const vars = mermaidScaleVariables(["#111111", "#eeeeee"], "#fafafa");
    for (let i = 0; i < 8; i++) {
      expect(vars[`git${i}`]).toBe(i % 2 === 0 ? "#111111" : "#eeeeee");
      expect(vars[`gitBranchLabel${i}`]).not.toBe(vars[`git${i}`]);
    }
    for (let i = 0; i < 6; i++) {
      expect(vars[`actor${i}`]).toBe(i % 2 === 0 ? "#111111" : "#eeeeee");
    }
  });

  it("gives the *Inv slots page-contrast inks (timeline/mindmap/git lines)", () => {
    for (const background of ["#fafafa", "#15171c"]) {
      const vars = mermaidScaleVariables(
        ["#4c78a8", "#e45756", "#eeca3b"],
        background,
      );
      for (let i = 0; i < 12; i++) {
        // Mermaid's invert() derivation kept the luminance and sank these
        // lines into the page — the ink variant must clear 4.5:1.
        expect(
          contrastRatio(vars[`cScaleInv${i}`], background)!,
          `cScaleInv${i} on ${background}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      for (let i = 0; i < 8; i++) {
        expect(
          contrastRatio(vars[`gitInv${i}`], background)!,
          `gitInv${i} on ${background}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("replaces pie black hairlines and translucency", () => {
    const vars = mermaidScaleVariables(["#4c78a8"], "#fafafa");
    expect(vars.pieStrokeColor).toBe("none");
    expect(vars.pieOuterStrokeColor).toBe("none");
    expect(vars.pieOpacity).toBe("1");
  });
});

describe("contrastInk", () => {
  it("picks dark ink on light fills and light ink on dark fills", () => {
    expect(contrastInk("#ffffff")).toBe("#1a1a1a");
    expect(contrastInk("#111111")).toBe("#f0f0f0");
    expect(contrastInk("#eee")).toBe("#1a1a1a");
    expect(contrastInk("rgb(1, 2, 3)")).toBe("#f0f0f0");
  });
});

describe("repairTimelineHardcodedPaint", () => {
  it("remaps the hard-coded axis and line paint on dark themes", () => {
    const svg =
      '<line stroke="black" stroke-dasharray="5,5"/><line stroke="#666"/><text fill="#666">2020</text>';
    expect(repairTimelineHardcodedPaint(svg, "#cccccc")).toBe(
      '<line stroke="#cccccc" stroke-dasharray="5,5"/><line stroke="#cccccc"/><text fill="#cccccc">2020</text>',
    );
  });
});

describe("remapSankeyPalette", () => {
  it("swaps d3's Tableau10 for the categorical palette in scheme order", () => {
    const palette = Array.from({ length: 10 }, (_, i) => `#0${i}0000`);
    const svg =
      '<rect fill="#4e79a7"/><rect fill="#f28e2c"/><path stroke="#BAB0AB" fill="url(#g)"/>';
    const out = remapSankeyPalette(svg, palette);
    expect(out).toBe(
      `<rect fill="${palette[0]}"/><rect fill="${palette[1]}"/>` +
        `<path stroke="${palette[9]}" fill="url(#g)"/>`,
    );
  });

  it("cycles a shorter palette and leaves non-scheme colors alone", () => {
    const svg =
      '<rect fill="#4e79a7"/><rect fill="#e15759"/><rect fill="#123456"/>';
    const out = remapSankeyPalette(svg, ["#111111", "#222222"]);
    // scheme index 2 cycles back to the first palette entry.
    expect(out).toBe(
      '<rect fill="#111111"/><rect fill="#111111"/><rect fill="#123456"/>',
    );
  });

  it("is a no-op without a palette", () => {
    const svg = '<rect fill="#4e79a7"/>';
    expect(remapSankeyPalette(svg, [])).toBe(svg);
  });
});

describe("schemes (quiet / tinted)", () => {
  it("quiet paints gray boxes and a gray series ramp", () => {
    const vars = appThemeVariables(false, "quiet");
    // Built-in light skin fallback: boxes in the secondary surface.
    expect(vars.mainBkg).toBe("#ffffff");
    expect(hexToHsl(vars.cScale0 as string)!.s).toBeLessThanOrEqual(12);
    expect(hexToHsl(vars.pie3 as string)!.s).toBeLessThanOrEqual(12);
    expect(hexToHsl(vars.fillType1 as string)!.s).toBeLessThanOrEqual(12);
  });

  it("tinted paints one muted accent-family box fill with wheel series", () => {
    const vars = appThemeVariables(false, "tinted");
    const fill = vars.mainBkg as string;
    const page = vars.background as string;
    // A soft tint (~1.5:1 off the page), not a saturated slab.
    const contrast = contrastRatio(fill, page)!;
    expect(contrast).toBeGreaterThanOrEqual(1.3);
    expect(contrast).toBeLessThanOrEqual(2.2);
    expect(hexToHsl(fill)!.s).toBeGreaterThanOrEqual(15);
    // The edge lifts off the page; series are the muted wheel.
    expect(vars.nodeBorder).not.toBe(vars.clusterBorder);
    expect(hexToHsl(vars.cScale0 as string)!.s).toBeGreaterThanOrEqual(15);
  });

  it("covers the C4 config palette per scheme (externals gray in both)", () => {
    for (const scheme of ["quiet", "tinted"] as const) {
      const c4 = appC4Variables(false, scheme);
      for (const key of [
        "person_bg_color",
        "system_bg_color",
        "system_db_bg_color",
        "system_queue_bg_color",
        "container_bg_color",
        "component_bg_color",
        "external_person_bg_color",
        "external_component_queue_bg_color",
        "rect_border_color",
        "person_border_color",
      ]) {
        expect(c4[key], `${scheme}: ${key}`).toBeDefined();
      }
      for (const key of [
        "external_person_bg_color",
        "external_system_bg_color",
        "external_container_bg_color",
        "external_component_bg_color",
      ]) {
        expect(hexToHsl(c4[key])!.s, `${scheme}: ${key}`).toBeLessThanOrEqual(
          12,
        );
      }
      // Internal roles are colored only in the tinted scheme.
      expect(hexToHsl(c4.person_bg_color)!.s <= 12).toBe(scheme === "quiet");
    }
  });
});

describe("appThemeVariables (dark surfaces)", () => {
  it("replaces the near-black tertiary derivation with a visible surface", () => {
    const vars = appThemeVariables(true);
    // Derived from the theme (not a fixed constant) — its derived twin
    // `tertiaryTextColor` must follow the theme too.
    expect(vars.tertiaryColor).toBe(vars.clusterBkg);
    expect(vars.darkMode).toBe(true);
    // Base derives these as literal light values even with darkMode —
    // white rows/sections would land on the dark page without the shim.
    expect(vars.altSectionBkgColor).toBe(vars.attributeBackgroundColorOdd);
    expect(vars.altSectionBkgColor).not.toBe("white");
    expect(vars.attributeBackgroundColorEven).not.toBe("#f2f2f2");
  });

  it("keeps the dark-only keys out of the light palette", () => {
    const vars = appThemeVariables(false);
    expect(vars.tertiaryColor).toBeUndefined();
    expect(vars.darkMode).toBeUndefined();
    // The surface rows follow the theme in both skins (base leaves them
    // literal light values either way).
    expect(vars.altSectionBkgColor).toBe(vars.clusterBkg);
    expect(vars.attributeBackgroundColorOdd).toBe(vars.clusterBkg);
  });

  it("fills the family token gaps no theme derives", () => {
    const vars = appThemeVariables(false);
    // state composite borders, gitGraph commit line, architecture edges,
    // and the shared label ink fallback.
    expect(vars.stateBorder).toBe(vars.nodeBorder);
    expect(vars.commitLineColor).toBe(vars.lineColor);
    expect(vars.archEdgeColor).toBe(vars.lineColor);
    expect(vars.archEdgeArrowColor).toBe(vars.lineColor);
    expect(vars.labelColor).toBe(vars.textColor);
    // Set in both skins — the gaps are skin-independent.
    expect(appThemeVariables(true).stateBorder).toBeDefined();
  });

  it("maps the treemap/packet nested object tokens", () => {
    const vars = appThemeVariables(false);
    // Their style providers destructure `treemap`/`packet` off the
    // themeVariables object — nested object tokens like xyChart, and
    // there are no flat-key dead-ends.
    expect((vars.treemap as Record<string, string>).sectionFillColor).toBe(
      vars.clusterBkg,
    );
    expect((vars.treemap as Record<string, string>).leafFillColor).toBe(
      vars.mainBkg,
    );
    expect((vars.packet as Record<string, string>).blockFillColor).toBe(
      vars.mainBkg,
    );
    expect((vars.packet as Record<string, string>).startByteColor).toBe(
      vars.textColor,
    );
    expect(vars.blockFillColor).toBeUndefined();
    expect(vars.leafFillColor).toBeUndefined();
    expect(vars.startByteColor).toBeUndefined();
  });
});
