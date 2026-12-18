// @vitest-environment jsdom
/**
 * The theme-derived palettes (theme-config): the muted categorical wheel
 * (`deriveCategoryPalette` — the marks band and the Vega-Lite chart
 * palette), the page-polarity fill palette, the mark palette, and the ink
 * variants. The accessibility targets are the contract — fills clear the
 * page band with label ink above 4.5:1, marks clear 3:1, the alternating
 * luminance bands keep colors distinguishable under red-green
 * color-vision deficiency and in grayscale, and the saturation ceiling
 * keeps the whole set in the Wong/ColorBrewer muted band.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  contrastInk,
  deriveCategoryPalette,
  deriveFillPalette,
  deriveMarkPalette,
  fillCategorySlots,
  inkVariant,
  readCategoryOverrides,
} from "$lib/utils/diagram-colors";
import { contrastRatio, hexToHsl, relativeLuminance } from "$lib/utils/color";

const SKINS = [
  { name: "light", accent: "#e94560", background: "#fafafa", dark: false },
  { name: "dark", accent: "#ff6b81", background: "#15171c", dark: true },
] as const;

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

describe("deriveCategoryPalette", () => {
  for (const skin of SKINS) {
    it(`${skin.name}: 12 distinct colors that clear the contrast targets`, () => {
      const palette = deriveCategoryPalette(
        skin.accent,
        skin.background,
        skin.dark,
      );
      expect(palette).toHaveLength(12);
      expect(new Set(palette).size).toBe(12);

      for (const color of palette) {
        // WCAG 1.4.11 — graphical objects against their background.
        expect(
          contrastRatio(color, skin.background)!,
          `${color} vs page`,
        ).toBeGreaterThanOrEqual(3);
        // WCAG 1.4.3 for the label ink painted on the fill.
        expect(
          contrastRatio(color, contrastInk(color))!,
          `${color} label ink`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${skin.name}: luminance bands alternate (CVD / grayscale separation)`, () => {
      const palette = deriveCategoryPalette(
        skin.accent,
        skin.background,
        skin.dark,
      );
      for (let i = 0; i < palette.length; i++) {
        const a = relativeLuminance(palette[i])!;
        const b = relativeLuminance(palette[(i + 1) % palette.length])!;
        expect(
          Math.max(a, b) / Math.max(Math.min(a, b), 1e-6),
          `colors ${i} and ${(i + 1) % palette.length}`,
        ).toBeGreaterThanOrEqual(1.25);
      }
    });
  }

  it("stays in the muted band — saturation must not creep back up", () => {
    for (const skin of SKINS) {
      const palette = deriveCategoryPalette(
        skin.accent,
        skin.background,
        skin.dark,
      );
      for (const color of palette) {
        // Wong/ColorBrewer muted categorical band; the palette's earlier
        // 55–75% reading was the "too bright and colorful" report.
        const saturation = hexToHsl(color)!.s;
        expect(saturation, color).toBeGreaterThanOrEqual(15);
        expect(saturation, color).toBeLessThanOrEqual(50);
      }
    }
  });

  it("rotates hues around the theme's accent, ≥ 25° apart", () => {
    for (const skin of SKINS) {
      const palette = deriveCategoryPalette(
        skin.accent,
        skin.background,
        skin.dark,
      );
      const accentHue = hexToHsl(skin.accent)!.h;
      expect(
        hueDistance(hexToHsl(palette[0])!.h, accentHue),
      ).toBeLessThanOrEqual(1);
      for (let i = 0; i < palette.length; i++) {
        for (let j = i + 1; j < palette.length; j++) {
          // 25° nominal (CATEGORY_HUE_OFFSETS); ≥ 24 tolerates the 8-bit
          // hex quantization of the solved colors (~0.6° hue error).
          expect(
            hueDistance(hexToHsl(palette[i])!.h, hexToHsl(palette[j])!.h),
            `colors ${i} and ${j}`,
          ).toBeGreaterThanOrEqual(24);
        }
      }
    }
  });

  it("is deterministic and follows a foreign accent hue", () => {
    const first = deriveCategoryPalette("#0000ff", "#fafafa", false);
    const second = deriveCategoryPalette("#0000ff", "#fafafa", false);
    expect(first).toEqual(second);
    // Pure blue anchor: the wheel starts at hue 240.
    expect(hueDistance(hexToHsl(first[0])!.h, 240)).toBeLessThanOrEqual(1);
  });
});

describe("deriveFillPalette / deriveMarkPalette", () => {
  for (const skin of SKINS) {
    it(`${skin.name}: fills hug the page, marks take the middle band`, () => {
      for (const scheme of ["quiet", "tinted"] as const) {
        const fills = deriveFillPalette(
          skin.accent,
          skin.background,
          skin.dark,
          scheme,
        );
        const marks = deriveMarkPalette(
          skin.accent,
          skin.background,
          skin.dark,
          scheme,
        );
        expect(fills).toHaveLength(12);
        expect(marks).toHaveLength(12);
        for (const color of fills) {
          // Page polarity: large areas read light-on-light / dark-on-dark,
          // and the band's top end keeps the theme ink ≥ 4.5:1 on them.
          const contrast = contrastRatio(color, skin.background)!;
          expect(contrast, `${scheme} fill ${color}`).toBeGreaterThanOrEqual(
            1.1,
          );
          expect(contrast, `${scheme} fill ${color}`).toBeLessThanOrEqual(2.75);
          expect(
            contrastRatio(color, contrastInk(color))!,
            `${scheme} fill ${color} ink`,
          ).toBeGreaterThanOrEqual(4.5);
        }
        for (const color of marks) {
          const contrast = contrastRatio(color, skin.background)!;
          expect(contrast, `${scheme} mark ${color}`).toBeGreaterThanOrEqual(3);
          expect(contrast, `${scheme} mark ${color}`).toBeLessThanOrEqual(9.5);
        }
      }
    });

    it(`${skin.name}: adjacent series draw distant palette steps`, () => {
      for (const scheme of ["quiet", "tinted"] as const) {
        const fills = deriveFillPalette(
          skin.accent,
          skin.background,
          skin.dark,
          scheme,
        );
        // A two-slice pie takes slots 0 and 1 — they must never look
        // monochrome (the "extremely low contrast between slice colors"
        // report). Contrast distance, since hues can be CVD-collapsed.
        const contrast = (color: string): number =>
          contrastRatio(color, skin.background)!;
        const gap = Math.abs(contrast(fills[0]) - contrast(fills[1]));
        expect(gap, `${scheme} slice gap`).toBeGreaterThanOrEqual(0.35);
      }
    });
  }

  it("keeps slot 0 on the accent hue in every palette", () => {
    for (const skin of SKINS) {
      for (const palette of [
        deriveFillPalette(skin.accent, skin.background, skin.dark, "tinted"),
        deriveMarkPalette(skin.accent, skin.background, skin.dark, "tinted"),
      ]) {
        expect(
          hueDistance(hexToHsl(palette[0])!.h, hexToHsl(skin.accent)!.h),
        ).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("inkVariant (on-page lines and markers)", () => {
  it("keeps the hue but clears 4.5:1 against the page", () => {
    for (const skin of SKINS) {
      const palette = deriveCategoryPalette(
        skin.accent,
        skin.background,
        skin.dark,
      );
      for (const color of palette.slice(0, 4)) {
        const ink = inkVariant(color, skin.background);
        expect(
          contrastRatio(ink, skin.background)!,
          `${color} ink on ${skin.background}`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          hueDistance(hexToHsl(ink)!.h, hexToHsl(color)!.h),
        ).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe("readCategoryOverrides / fillCategorySlots (custom themes)", () => {
  function setViewerTokens(tokens: Record<string, string>): void {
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

  it("reads the 8-slot palette from --diagram-category-*, honoring the --vega-category-* alias", () => {
    setViewerTokens({
      "--diagram-category-1": "#111111",
      "--vega-category-1": "#999999",
      "--vega-category-3": "#333333",
    });
    const overrides = readCategoryOverrides();
    expect(overrides.colors).toHaveLength(8);
    // The primary hook wins over the deprecated alias on the same slot.
    expect(overrides.colors![0]).toBe("#111111");
    expect(overrides.colors![1]).toBeNull();
    expect(overrides.colors![2]).toBe("#333333");
  });

  it("reports no overrides when the theme sets none", () => {
    setViewerTokens({ "--accent": "#e94560", "--bg-primary": "#fafafa" });
    expect(readCategoryOverrides().colors).toBeNull();
  });

  it("fills unset slots from each band's own palette, never off-band", () => {
    const fills = deriveFillPalette("#e94560", "#fafafa", false, "quiet");
    const marks = deriveMarkPalette("#e94560", "#fafafa", false, "quiet");
    const explicit = ["#111111", null, "#333333", null, null, null, null, null];
    const filledFills = fillCategorySlots(fills, explicit)!;
    const filledMarks = fillCategorySlots(marks, explicit)!;
    expect(filledFills[0]).toBe("#111111");
    expect(filledFills[1]).toBe(fills[1]);
    expect(filledMarks[1]).toBe(marks[1]);
    expect(filledMarks[1]).not.toBe(filledFills[1]);
  });

  it("returns null when there is nothing to overlay", () => {
    expect(fillCategorySlots(["a"], null)).toBeNull();
    expect(fillCategorySlots(["a"], undefined)).toBeNull();
  });
});
