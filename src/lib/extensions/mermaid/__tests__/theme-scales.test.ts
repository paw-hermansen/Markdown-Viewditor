import { describe, expect, it } from "vitest";
import {
  remapSankeyPalette,
  repairC4HardcodedPaint,
  repairTimelineHardcodedPaint,
} from "../renderer";
import {
  appThemeVariables,
  contrastInk,
  mermaidScaleVariables,
} from "../theme";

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
    const vars = mermaidScaleVariables(["#111111", "#eeeeee"]);
    expect(vars.cScale0).toBe("#111111");
    expect(vars.cScale2).toBe("#111111");
    expect(vars.pie1).toBe("#111111");
    expect(vars.git0).toBe("#111111");
    // Label ink contrasts its fill.
    expect(vars.cScaleLabel0).not.toBe(vars.cScale0);
    expect(vars.cScaleLabel1).not.toBe(vars.cScale1);
  });

  it("carries the same wheel through gitGraph branches and journey actors", () => {
    const vars = mermaidScaleVariables(["#111111", "#eeeeee"]);
    for (let i = 0; i < 8; i++) {
      expect(vars[`git${i}`]).toBe(i % 2 === 0 ? "#111111" : "#eeeeee");
      expect(vars[`gitBranchLabel${i}`]).not.toBe(vars[`git${i}`]);
    }
    for (let i = 0; i < 6; i++) {
      expect(vars[`actor${i}`]).toBe(i % 2 === 0 ? "#111111" : "#eeeeee");
    }
  });

  it("replaces pie black hairlines and translucency", () => {
    const vars = mermaidScaleVariables(["#4c78a8"]);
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
    // state composite borders, gitGraph commit line, fishbone/packet blocks,
    // and the shared label ink fallback.
    expect(vars.stateBorder).toBe(vars.nodeBorder);
    expect(vars.commitLineColor).toBe(vars.lineColor);
    expect(vars.archEdgeColor).toBe(vars.lineColor);
    expect(vars.archEdgeArrowColor).toBe(vars.lineColor);
    expect(vars.labelColor).toBe(vars.textColor);
    expect(vars.leafFillColor).toBe(vars.mainBkg);
    expect(vars.leafStrokeColor).toBe(vars.nodeBorder);
    expect(vars.sectionFillColor).toBe(vars.clusterBkg);
    expect(vars.blockFillColor).toBe(vars.mainBkg);
    expect(vars.startByteColor).toBe(vars.textColor);
    expect(vars.endByteColor).toBe(vars.textColor);
    // Set in both skins — the gaps are skin-independent.
    expect(appThemeVariables(true).stateBorder).toBeDefined();
  });
});
