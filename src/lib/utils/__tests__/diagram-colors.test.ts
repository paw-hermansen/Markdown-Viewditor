// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildDiagramPalette,
  contrastInk,
  deriveDivergingRamp,
  deriveFillPalette,
  deriveHeatmapRamp,
  deriveSequentialRamp,
  fillCategorySlots,
  FIXED_DIAGRAM_THEME_NAMES,
  FIXED_DIAGRAM_THEMES,
  isDiagramScheme,
  isFixedDiagramTheme,
  readCategoryOverrides,
  readViewerSeedTokens,
  resolveFixedDiagramTheme,
} from "../diagram-colors";
import { contrastRatio, hexToHsl, relativeLuminance } from "$lib/utils/color";

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

describe("fixed diagram themes catalog", () => {
  it("defines all 14 non-overlapping universal fixed themes (7 light/dark pairs)", () => {
    expect(FIXED_DIAGRAM_THEME_NAMES).toEqual([
      "paper",
      "charcoal",
      "mono",
      "mono-dark",
      "pine",
      "pine-dark",
      "ocean",
      "ocean-dark",
      "warm",
      "warm-dark",
      "nord-light",
      "nord",
      "github-light",
      "github-dark",
    ]);
    for (const name of FIXED_DIAGRAM_THEME_NAMES) {
      expect(isFixedDiagramTheme(name)).toBe(true);
      const spec = FIXED_DIAGRAM_THEMES[name];
      expect(isDiagramScheme(spec.scheme)).toBe(true);
      // Every fixed theme's primary ink must be readable on its own page.
      expect(
        contrastRatio(spec.tokens.textPrimary, spec.tokens.bgPrimary)!,
        `${name} textPrimary vs bgPrimary`,
      ).toBeGreaterThanOrEqual(7);
    }
  });

  it("resolves aliases (`light` → `paper`, `dark` → `charcoal` only when allowed)", () => {
    expect(resolveFixedDiagramTheme("light")).toBe("paper");
    expect(resolveFixedDiagramTheme("light", false)).toBe("paper");
    expect(resolveFixedDiagramTheme("dark", true)).toBe("charcoal");
    // Mermaid keeps `dark` as its upstream stock theme.
    expect(resolveFixedDiagramTheme("dark", false)).toBeNull();
    expect(resolveFixedDiagramTheme("ocean")).toBe("ocean");
    expect(resolveFixedDiagramTheme("forest")).toBeNull();
  });

  it.each(FIXED_DIAGRAM_THEME_NAMES)(
    "builds a valid DiagramPalette for fixed theme %s",
    (name) => {
      const spec = FIXED_DIAGRAM_THEMES[name];
      const palette = buildDiagramPalette(spec.tokens, spec.dark, spec.scheme);
      expect(palette.polarity).toBe(spec.dark ? "dark" : "light");
      expect(palette.surfaces.page).toBe(spec.tokens.bgPrimary);
      expect(palette.scales.categoryFill).toHaveLength(12);
      expect(palette.scales.categoryMark).toHaveLength(12);
      expect(palette.scales.ordinal).toHaveLength(9);
      expect(palette.scales.ramp).toHaveLength(9);
      expect(palette.scales.heatmap).toHaveLength(9);
      expect(palette.scales.diverging).toHaveLength(9);

      for (const fill of palette.scales.categoryFill) {
        const cr = contrastRatio(fill, palette.surfaces.page)!;
        expect(cr).toBeGreaterThanOrEqual(1.1);
        expect(cr).toBeLessThanOrEqual(2.75);
        expect(contrastRatio(fill, contrastInk(fill))!).toBeGreaterThanOrEqual(
          4.5,
        );
      }
      for (const mark of palette.scales.categoryMark) {
        expect(
          contrastRatio(mark, palette.surfaces.page)!,
        ).toBeGreaterThanOrEqual(3);
      }
    },
  );
});

describe("sequential, heatmap, and diverging ramps", () => {
  const SKINS = [
    { name: "light", accent: "#0077b6", background: "#f5f9fc", dark: false },
    { name: "dark", accent: "#48cae4", background: "#121d2b", dark: true },
  ] as const;

  for (const skin of SKINS) {
    for (const scheme of ["quiet", "tinted"] as const) {
      it(`${skin.name}/${scheme}: sequential ramp is strictly monotonic in contrast and luminance`, () => {
        const ramp = deriveSequentialRamp(
          skin.accent,
          skin.background,
          skin.dark,
          scheme,
        );
        expect(ramp).toHaveLength(9);
        for (let i = 1; i < ramp.length; i++) {
          const prevContrast = contrastRatio(ramp[i - 1], skin.background)!;
          const nextContrast = contrastRatio(ramp[i], skin.background)!;
          expect(nextContrast).toBeGreaterThan(prevContrast);

          const prevLum = relativeLuminance(ramp[i - 1])!;
          const nextLum = relativeLuminance(ramp[i])!;
          // Light skin: higher magnitude = darker; dark skin: higher magnitude = brighter.
          if (skin.dark) {
            expect(nextLum).toBeGreaterThan(prevLum);
          } else {
            expect(nextLum).toBeLessThan(prevLum);
          }
        }
      });

      it(`${skin.name}/${scheme}: heatmap ramp spans near-surface (≤ 1.2) to high contrast (≥ 7.5)`, () => {
        const heatmap = deriveHeatmapRamp(
          skin.accent,
          skin.background,
          skin.dark,
          scheme,
        );
        expect(heatmap).toHaveLength(9);
        expect(contrastRatio(heatmap[0], skin.background)!).toBeLessThanOrEqual(
          1.2,
        );
        expect(
          contrastRatio(heatmap[heatmap.length - 1], skin.background)!,
        ).toBeGreaterThanOrEqual(7.5);
        if (scheme === "tinted") {
          // Gentle ~35° hue shift from start to end in tinted mode.
          const startHue = hexToHsl(heatmap[0])!.h;
          const endHue = hexToHsl(heatmap[heatmap.length - 1])!.h;
          expect(hueDistance(startHue, endHue)).toBeGreaterThanOrEqual(20);
          expect(hueDistance(startHue, endHue)).toBeLessThanOrEqual(45);
        }
      });

      it(`${skin.name}/${scheme}: diverging ramp has a quiet midpoint and symmetric arms`, () => {
        const div = deriveDivergingRamp(
          skin.accent,
          skin.background,
          skin.dark,
          scheme,
        );
        expect(div).toHaveLength(9);
        const mid = 4;
        const midContrast = contrastRatio(div[mid], skin.background)!;
        expect(midContrast).toBeGreaterThanOrEqual(1.05);
        expect(midContrast).toBeLessThanOrEqual(1.25);

        for (let offset = 1; offset <= mid; offset++) {
          const negC = contrastRatio(div[mid - offset], skin.background)!;
          const posC = contrastRatio(div[mid + offset], skin.background)!;
          const prevNegC = contrastRatio(
            div[mid - offset + 1],
            skin.background,
          )!;
          expect(negC).toBeGreaterThan(prevNegC);
          expect(Math.abs(negC - posC)).toBeLessThanOrEqual(0.35);
        }
        // Ends sit in opposite hue families.
        const negHue = hexToHsl(div[0])!.h;
        const posHue = hexToHsl(div[div.length - 1])!.h;
        expect(hueDistance(negHue, posHue)).toBeGreaterThanOrEqual(140);
      });
    }
  }
});

describe("readCategoryOverrides & readViewerSeedTokens", () => {
  function stubViewerCss(tokens: Record<string, string>): void {
    const viewerEl = { id: "viewer-content" };
    vi.stubGlobal("document", {
      documentElement: { getAttribute: () => "light" },
      getElementById: (id: string) =>
        id === "viewer-content" ? viewerEl : null,
    });
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: (prop: string) => tokens[prop] ?? "",
    }));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads --diagram-category-1..8 and falls back to --vega-category-1..8 per slot", () => {
    stubViewerCss({
      "--diagram-category-1": "#112233",
      "--vega-category-1": "#999999",
      "--vega-category-2": "#223344",
      "--diagram-category-scheme": "set2",
    });
    const overrides = readCategoryOverrides();
    expect(overrides.colors).toHaveLength(8);
    // Primary --diagram-category-1 beats legacy --vega-category-1.
    expect(overrides.colors![0]).toBe("#112233");
    // Slot 2 falls back to --vega-category-2.
    expect(overrides.colors![1]).toBe("#223344");
    // Unset slots stay unset; fillCategorySlots layers them per band.
    expect(overrides.colors![2]).toBeNull();
    expect(overrides.scheme).toBe("set2");
    const derived = deriveFillPalette("#e94560", "#fafafa", false, "tinted");
    expect(fillCategorySlots(derived, overrides.colors)![2]).toBe(derived[2]);
  });

  it("returns scheme override when only --diagram-category-scheme is set", () => {
    stubViewerCss({
      "--diagram-category-scheme": '"tableau10"',
    });
    const overrides = readCategoryOverrides();
    expect(overrides.colors).toBeNull();
    expect(overrides.scheme).toBe("tableau10");
  });

  it("projects only --accent onto light surfaces when lightProjection is true", () => {
    stubViewerCss({
      "--accent": "#88c0d0",
      "--bg-primary": "#2e3440",
      "--bg-secondary": "#3b4252",
      "--text-primary": "#d8dee9",
      "--mermaid-main-bkg": "#111111",
    });
    const liveDark = readViewerSeedTokens(true, false);
    expect(liveDark.bgPrimary).toBe("#2e3440");
    expect(liveDark.mainBkgOverride).toBe("#111111");

    const projected = readViewerSeedTokens(true, true);
    expect(projected.accent).toBe("#88c0d0");
    expect(projected.bgPrimary).toBe("#fafafa");
    expect(projected.textPrimary).toBe("#2d2d2d");
    expect(projected.mainBkgOverride).toBeNull();
  });

  it("propagates explicit slot overrides into both categoryFill and categoryMark", () => {
    const seed = FIXED_DIAGRAM_THEMES.paper.tokens;
    stubViewerCss({
      "--diagram-category-1": "#abcdef",
    });
    const overrides = readCategoryOverrides();
    const palette = buildDiagramPalette(seed, false, "quiet", overrides);
    expect(palette.scales.categoryFill[0]).toBe("#abcdef");
    expect(palette.scales.categoryMark[0]).toBe("#abcdef");
    expect(palette.scales.categoryScheme).toBeNull();
    // A partial override keeps each band's remaining slots derived — the
    // fill slots stay page-polarity while the mark slots stay mid-contrast.
    expect(palette.scales.categoryFill[1]).not.toBe(
      palette.scales.categoryMark[1],
    );
  });
});
