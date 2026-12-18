// @vitest-environment jsdom
/**
 * The Vega adapter (`theme-config.ts`): how a `theme=` choice becomes a
 * {@link VegaThemeContext} and how the universal {@link DiagramPalette} maps
 * onto Vega-Lite's config surface — ink for axes/legends/text marks and the
 * five `config.range` roles.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  buildVegaConfig,
  chooseCategoryBand,
  resolveVegaThemeContext,
} from "../theme-config";
import {
  buildDiagramPalette,
  FALLBACK_SEED_TOKENS,
  FIXED_DIAGRAM_THEMES,
} from "$lib/utils/diagram-colors";

function setDomTheme(type: "light" | "dark", tokens: Record<string, string>) {
  document.documentElement.setAttribute("data-theme", type);
  const host = document.createElement("div");
  host.id = "viewer-content";
  for (const [name, value] of Object.entries(tokens)) {
    host.style.setProperty(name, value);
  }
  document.body.appendChild(host);
  return host;
}

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-theme");
});

describe("resolveVegaThemeContext", () => {
  it("derives the adaptive voices from the live viewer tokens", () => {
    const host = setDomTheme("light", {
      "--accent": "#0077b6",
      "--bg-primary": "#f5f9fc",
      "--text-primary": "#1b3a4b",
    });
    const ctx = resolveVegaThemeContext({ theme: "tinted", variant: "viewer" });
    host.remove();
    expect(ctx.palette.surfaces.page).toBe("#f5f9fc");
    expect(ctx.palette.surfaces.ink).toBe("#1b3a4b");
    expect(ctx.palette.surfaces.accent).toBe("#0077b6");
    expect(ctx.palette.scheme).toBe("tinted");
    expect(ctx.paintBackground).toBe(false);
  });

  it("pins a fixed theme's palette and paints its own background", () => {
    const host = setDomTheme("dark", { "--bg-primary": "#000000" });
    const ctx = resolveVegaThemeContext({
      theme: "ocean-dark",
      variant: "viewer",
    });
    host.remove();
    const spec = FIXED_DIAGRAM_THEMES["ocean-dark"];
    expect(ctx.palette.surfaces.page).toBe(spec.tokens.bgPrimary);
    expect(ctx.palette.surfaces.ink).toBe(spec.tokens.textPrimary);
    expect(ctx.paintBackground).toBe(true);
    // Self-contained: the viewer's tokens are ignored entirely.
    expect(ctx.palette.surfaces.page).not.toBe("#000000");
  });

  it("renders the adaptive voices in the light form for exports", () => {
    const host = setDomTheme("dark", {
      "--accent": "#88c0d0",
      "--bg-primary": "#2e3440",
      "--text-primary": "#d8dee9",
    });
    const ctx = resolveVegaThemeContext({
      theme: "quiet",
      variant: "export",
    });
    host.remove();
    // Only the accent hue travels to paper; surfaces come from the light skin.
    expect(ctx.palette.surfaces.accent).toBe("#88c0d0");
    expect(ctx.palette.surfaces.page).toBe("#fafafa");
    expect(ctx.palette.surfaces.ink).toBe("#2d2d2d");
  });

  it("flattens everything to the neutral light look when the toggle is off", () => {
    const host = setDomTheme("dark", { "--text-primary": "#d8dee9" });
    const ctx = resolveVegaThemeContext({
      theme: "warm-dark",
      variant: "export",
      documentThemes: false,
    });
    host.remove();
    expect(ctx.palette.surfaces.ink).toBe("#333333");
    expect(ctx.palette.surfaces.page).toBe("#ffffff");
    expect(ctx.paintBackground).toBe(false);
    // The neutral look keeps the classic category palette whatever the
    // document says — a neutral export must not depend on the editor.
    expect(ctx.palette.scales.categoryMark[0]).toBe("#4c78a8");
    expect(ctx.palette.surfaces.ink).not.toBe("#d8dee9");
  });
});

describe("chooseCategoryBand (fill vs mark)", () => {
  it("takes the fill band for pie/donut slices", () => {
    expect(chooseCategoryBand({ mark: "arc" })).toBe("fill");
    expect(chooseCategoryBand({ mark: { type: "arc" } })).toBe("fill");
    expect(
      chooseCategoryBand({
        layer: [{ mark: "bar" }, { spec: { mark: "arc" } }],
      }),
    ).toBe("fill");
  });

  it("takes the fill band for text-carrying rect cell grids", () => {
    expect(
      chooseCategoryBand({ layer: [{ mark: "rect" }, { mark: "text" }] }),
    ).toBe("fill");
  });

  it("keeps the mark band for chart data marks", () => {
    expect(chooseCategoryBand({ mark: "bar" })).toBe("mark");
    expect(chooseCategoryBand({ mark: "line" })).toBe("mark");
    // A bare rect grid with no text is still data marks.
    expect(chooseCategoryBand({ mark: "rect" })).toBe("mark");
    // Bar + value labels: labels sit outside the marks, not on them.
    expect(
      chooseCategoryBand({ layer: [{ mark: "bar" }, { mark: "text" }] }),
    ).toBe("mark");
    expect(chooseCategoryBand({})).toBe("mark");
  });
});

describe("buildVegaConfig", () => {
  const palette = buildDiagramPalette(
    FALLBACK_SEED_TOKENS.light,
    false,
    "tinted",
  );

  it("maps every scale role, keeping ramps as interpolation schemes", () => {
    const config = buildVegaConfig({
      palette,
      paintBackground: false,
      categoryBand: "mark",
      font: "TestFont",
    });
    const range = config.range as Record<string, unknown>;
    // category is the exact spread-ordered slot list (ordinal scales take
    // slots in order, so the neighbors-must-differ contract holds).
    expect(range.category).toEqual(palette.scales.categoryMark);
    // The other roles are ramps: a bare array would make short domains take
    // the palest slots instead of sampling the whole range.
    for (const role of ["ordinal", "ramp", "heatmap", "diverging"] as const) {
      expect(range[role]).toEqual({
        scheme: palette.scales[role],
      });
    }
  });

  it("switches the category band for text-carrying colored areas", () => {
    const config = buildVegaConfig({
      palette,
      paintBackground: false,
      categoryBand: "fill",
      font: "TestFont",
    });
    const range = config.range as Record<string, unknown>;
    expect(range.category).toEqual(palette.scales.categoryFill);
  });

  it("paints the theme's own page only for self-contained themes", () => {
    const transparent = buildVegaConfig({
      palette,
      paintBackground: false,
      categoryBand: "mark",
      font: "TestFont",
    });
    expect(transparent.background).toBe("transparent");
    const painted = buildVegaConfig({
      palette,
      paintBackground: true,
      categoryBand: "mark",
      font: "TestFont",
    });
    expect(painted.background).toBe(palette.surfaces.page);
  });

  it("lets an explicit --diagram-category-scheme name drive the category range", () => {
    const config = buildVegaConfig({
      palette: {
        ...palette,
        scales: { ...palette.scales, categoryScheme: "set2" },
      },
      paintBackground: false,
      categoryBand: "mark",
      font: "TestFont",
    });
    expect((config.range as Record<string, unknown>).category).toEqual({
      scheme: "set2",
    });
    // The mark default still takes a concrete color (slot 0).
    expect((config.mark as { color: string }).color).toBe(
      palette.scales.categoryMark[0],
    );
  });
});
