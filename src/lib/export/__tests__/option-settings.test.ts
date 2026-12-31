// @vitest-environment node
/**
 * The export-option ↔ persisted-setting map must stay complete: every option
 * every registered exporter puts in the dialog has to have a mapping here,
 * or the dialog silently shows a default and forgets what the user picked.
 * The two switch statements this replaced had exactly that gap — HTML
 * Bundle's frontmatter toggle — and nothing caught it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@tauri-apps/plugin-store", () => ({
  Store: {
    load: vi.fn(() =>
      Promise.resolve({ get: vi.fn(), set: vi.fn(), save: vi.fn() }),
    ),
  },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("highlight.js", () => ({
  default: { highlight: vi.fn(), highlightAuto: vi.fn() },
}));
vi.mock("../svg-rasterize", () => ({ rasterizeSvg: vi.fn() }));
vi.mock("../math-render", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../math-render")>()),
  renderMathToPng: vi.fn(),
}));

import type { ExportContext } from "../types";
import { OPTION_SETTING } from "../option-settings";
import { IMAGE_OPTION_IDS, PRINT_ONLY_OPTION_IDS } from "../option-ids";
import { listExporters, ensureExporters } from "../registry.svelte";
import { settingsState } from "$lib/stores/settings.svelte";

const CTX: ExportContext = {
  markdown: "",
  html: "",
  frontmatter: { title: "t" },
  fileName: "test",
  tokens: [],
};

async function declaredOptionIds(): Promise<string[]> {
  await ensureExporters();
  return [
    ...listExporters().flatMap((e) =>
      (e.optionGroups?.(CTX) ?? []).flatMap((g) => g.options.map((o) => o.id)),
    ),
    // The Print button's dialog declares options of its own (not through
    // an exporter) — same completeness contract.
    ...PRINT_ONLY_OPTION_IDS,
    // Viewer “Download as PNG” options — remembered through the same map.
    ...IMAGE_OPTION_IDS,
  ];
}

describe("OPTION_SETTING", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("has an entry for every option the exporters declare", async () => {
    const ids = await declaredOptionIds();
    const missing = ids.filter((id) => !(id in OPTION_SETTING));
    expect(missing).toEqual([]);
  });

  it("declares more than one exporter's worth of options", async () => {
    // Guards against the enumeration silently returning nothing, which
    // would make the two completeness assertions vacuous.
    const ids = await declaredOptionIds();
    expect(ids.length).toBeGreaterThanOrEqual(7);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has no entry that no exporter declares", async () => {
    const ids = new Set(await declaredOptionIds());
    const orphans = Object.keys(OPTION_SETTING).filter((id) => !ids.has(id));
    expect(orphans).toEqual([]);
  });

  it("reads the persisted value for each mapped option", async () => {
    for (const id of await declaredOptionIds()) {
      expect(OPTION_SETTING[id].get()).not.toBeUndefined();
    }
  });

  it("coerces toggle values to booleans on write", () => {
    OPTION_SETTING["odt.rasterizeMath"].set(1);
    expect(settingsState.odtRasterizeMath).toBe(true);
    OPTION_SETTING["odt.rasterizeMath"].set(0);
    expect(settingsState.odtRasterizeMath).toBe(false);
  });

  it("inverts the persisted docxRasterizeSvg setting for the vector-SVG toggle", () => {
    // The dialog checkbox is "Keep vector SVG"; the persisted setting keeps
    // its historical PNG-only meaning, so returning users keep their choice.
    settingsState.docxRasterizeSvg = true;
    expect(OPTION_SETTING["docx.vectorSvg"].get()).toBe(false);
    OPTION_SETTING["docx.vectorSvg"].set(true);
    expect(settingsState.docxRasterizeSvg).toBe(false);
    expect(OPTION_SETTING["docx.vectorSvg"].get()).toBe(true);
    OPTION_SETTING["docx.vectorSvg"].set(false);
    expect(settingsState.docxRasterizeSvg).toBe(true);
  });

  it("keeps the previous resolution when the value is not a usable one", () => {
    OPTION_SETTING["odt.rasterResolution"].set(2);
    expect(settingsState.odtRasterResolution).toBe(2);
    OPTION_SETTING["odt.rasterResolution"].set(7);
    expect(settingsState.odtRasterResolution).toBe(2);
    OPTION_SETTING["odt.rasterResolution"].set(4);
    expect(settingsState.odtRasterResolution).toBe(4);
  });

  it("remembers the Viewer PNG download resolution and defaults to 2×", () => {
    OPTION_SETTING["image.rasterResolution"].set(2);
    expect(settingsState.imageRasterResolution).toBe(2);
    expect(OPTION_SETTING["image.rasterResolution"].get()).toBe(2);
    OPTION_SETTING["image.rasterResolution"].set(4);
    expect(settingsState.imageRasterResolution).toBe(4);
    expect(OPTION_SETTING["image.rasterResolution"].get()).toBe(4);
    OPTION_SETTING["image.rasterResolution"].set(9);
    expect(settingsState.imageRasterResolution).toBe(4);
  });

  it("remembers the Viewer PNG transparent-background toggle as a boolean", () => {
    OPTION_SETTING["image.transparentBackground"].set(false);
    expect(settingsState.imageTransparentBackground).toBe(false);
    OPTION_SETTING["image.transparentBackground"].set(1);
    expect(settingsState.imageTransparentBackground).toBe(true);
    expect(OPTION_SETTING["image.transparentBackground"].get()).toBe(true);
    OPTION_SETTING["image.transparentBackground"].set(0);
    expect(settingsState.imageTransparentBackground).toBe(false);
  });

  it("remembers the HTML Bundle frontmatter toggle", () => {
    // The regression this map exists to prevent: the toggle was in the
    // dialog but had no read or write mapping, so it reset every export.
    OPTION_SETTING["html-bundle.includeFrontmatter"].set(false);
    expect(settingsState.htmlBundleIncludeFrontmatter).toBe(false);
    expect(OPTION_SETTING["html-bundle.includeFrontmatter"].get()).toBe(false);
  });

  it("seeds the print Theme choice from the Export PDF choice on first use", () => {
    settingsState.pdfOutputStyle = "theme";
    settingsState.printOutputStyle = undefined;
    // First read copies the export choice and persists it under the
    // print setting's own name.
    expect(OPTION_SETTING["print.style"].get()).toBe("theme");
    expect(settingsState.printOutputStyle).toBe("theme");
    // Later export-side changes no longer leak into print.
    OPTION_SETTING["typst-pdf.style"].set("neutral-always");
    expect(OPTION_SETTING["print.style"].get()).toBe("theme");
  });

  it("seeds the print frontmatter and header/footer choices the same way", () => {
    settingsState.pdfIncludeFrontmatter = false;
    settingsState.pdfHeaderFooter = "full";
    settingsState.printIncludeFrontmatter = undefined;
    settingsState.printHeaderFooter = undefined;
    expect(OPTION_SETTING["print.includeFrontmatter"].get()).toBe(false);
    expect(settingsState.printIncludeFrontmatter).toBe(false);
    expect(OPTION_SETTING["print.headerFooter"].get()).toBe("full");
    expect(settingsState.printHeaderFooter).toBe("full");
    // Later export-side changes no longer leak into print.
    OPTION_SETTING["typst-pdf.includeFrontmatter"].set(true);
    OPTION_SETTING["typst-pdf.headerFooter"].set("none");
    expect(OPTION_SETTING["print.includeFrontmatter"].get()).toBe(false);
    expect(OPTION_SETTING["print.headerFooter"].get()).toBe("full");
  });

  it("keeps the two Theme choices independent once print has its own", () => {
    settingsState.printOutputStyle = "neutral-always";
    OPTION_SETTING["typst-pdf.style"].set("theme");
    expect(settingsState.pdfOutputStyle).toBe("theme");
    expect(OPTION_SETTING["print.style"].get()).toBe("neutral-always");
    OPTION_SETTING["print.style"].set("neutral-dark");
    expect(settingsState.printOutputStyle).toBe("neutral-dark");
    expect(settingsState.pdfOutputStyle).toBe("theme");
    // Unknown values keep the old value, like the other choosers.
    OPTION_SETTING["print.style"].set("bogus");
    expect(settingsState.printOutputStyle).toBe("neutral-dark");
  });

  it("coerces the print frontmatter toggle to booleans on write", () => {
    settingsState.printIncludeFrontmatter = true;
    OPTION_SETTING["print.includeFrontmatter"].set(0);
    expect(settingsState.printIncludeFrontmatter).toBe(false);
    OPTION_SETTING["print.includeFrontmatter"].set(1);
    expect(settingsState.printIncludeFrontmatter).toBe(true);
  });
});
