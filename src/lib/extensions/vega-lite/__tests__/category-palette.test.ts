// @vitest-environment jsdom
/**
 * The derived categorical palette (theme-config's `deriveCategoryPalette`):
 * the accent-hued wheel every theme falls back to when it does not set
 * `--vega-category-*`. Accessibility targets are the contract — fills clear
 * WCAG 1.4.11's 3:1 against the page, label ink clears 4.5:1 against its
 * fill, and the alternating luminance bands keep the wheel distinguishable
 * under red-green color-vision deficiency and in grayscale.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deriveCategoryPalette,
  deriveGrayPalette,
  inkVariant,
  readCategoryPalette,
} from "../theme-config";
import { contrastInk } from "../../mermaid/theme";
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

describe("deriveGrayPalette (quiet scheme)", () => {
  it("gives 12 distinct theme-tinted grays stepping off the page", () => {
    for (const skin of SKINS) {
      const ramp = deriveGrayPalette(skin.accent, skin.background, skin.dark);
      expect(new Set(ramp).size).toBe(12);
      const contrasts = ramp.map((color) =>
        contrastRatio(color, skin.background)!,
      );
      // Slot 0 stands far off the page, slot 11 clears the 3:1 graphical
      // floor, and the ramp is strictly ordered between them.
      expect(Math.max(...contrasts)).toBeGreaterThanOrEqual(7);
      expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < contrasts.length; i++) {
        expect(contrasts[i], `slot ${i}`).toBeLessThan(contrasts[i - 1]);
      }
      // Grays, not colors — the accent shows only as a faint tint.
      for (const color of ramp) {
        expect(hexToHsl(color)!.s, color).toBeLessThanOrEqual(12);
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

describe("readCategoryPalette (resolution)", () => {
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

  it("falls back to the full 12-color derived wheel", () => {
    setViewerTokens({ "--accent": "#e94560", "--bg-primary": "#fafafa" });
    expect(readCategoryPalette()).toEqual(
      deriveCategoryPalette("#e94560", "#fafafa", false),
    );
  });

  it("keeps the documented 8-slot palette when --vega-category-* is set, filling gaps from the derivation", () => {
    setViewerTokens({
      "--accent": "#e94560",
      "--bg-primary": "#fafafa",
      "--vega-category-1": "#111111",
      "--vega-category-3": "#333333",
    });
    const derived = deriveCategoryPalette("#e94560", "#fafafa", false);
    const palette = readCategoryPalette();
    expect(palette).toHaveLength(8);
    expect(palette[0]).toBe("#111111");
    expect(palette[1]).toBe(derived[1]);
    expect(palette[2]).toBe("#333333");
  });
});
