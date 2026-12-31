/**
 * The link between an export-dialog option and the setting that remembers
 * its last value.
 *
 * This used to be two parallel `switch` statements in `+page.svelte` — one
 * to read a value into the dialog, one to persist what came back — over the
 * same option ids. Adding an option meant editing both, and a miss was
 * silent: HTML Bundle's frontmatter toggle was shown in the dialog but
 * neither read from nor written to settings, so it reset on every export
 * while HTML, PDF and ODT remembered theirs.
 *
 * Now one entry per option id. `option-settings.test.ts` asserts that every
 * option every registered exporter declares has an entry here, and that no
 * entry has gone stale.
 */
import type { Settings } from "$lib/types";
import { settingsState, updateSetting } from "$lib/stores/settings.svelte";
// Option ids only — never the exporter implementations. This module is
// reachable from the entry bundle, and importing `exporters/*` statically
// would pull the whole export pipeline into the startup chunk and defeat
// the exporter registry's lazy `import()`s (see `option-ids.ts`).
import {
  HTML_BUNDLE_OPTION_ID,
  HTML_OPTION_ID,
  OPTION_DOCX_DIAGRAM_THEMES,
  OPTION_DOCX_INCLUDE_FRONTMATTER,
  OPTION_DOCX_RASTER_RESOLUTION,
  OPTION_DOCX_RASTERIZE_MATH,
  OPTION_DOCX_VECTOR_SVG,
  OPTION_ODT_DIAGRAM_THEMES,
  OPTION_ODT_INCLUDE_FRONTMATTER,
  OPTION_RASTER_RESOLUTION,
  OPTION_RASTERIZE_MATH,
  OPTION_RASTERIZE_SVG,
  TYPST_PDF_OPTION_ID,
  TYPST_PDF_STYLE_OPTION_ID,
  PRINT_STYLE_OPTION_ID,
  PRINT_FRONTMATTER_OPTION_ID,
  PRINT_HEADER_FOOTER_OPTION_ID,
  TYPST_PDF_HEADER_FOOTER_OPTION_ID,
  IMAGE_RESOLUTION_OPTION_ID,
  IMAGE_TRANSPARENT_BG_OPTION_ID,
} from "./option-ids";
import { isPdfStyleValue } from "./output-style";
import { isPdfHeaderFooterValue } from "./header-footer";

export interface OptionSetting {
  /** The remembered value, or the option's declared default when unset. */
  get: () => unknown;
  /** Validate and remember a value chosen in the export dialog. */
  set: (value: unknown) => void;
}

type BooleanSettingKey = {
  // `-?`: optional settings (e.g. `printOutputStyle`, "not chosen yet")
  // would otherwise contribute `undefined` to the indexed union.
  [K in keyof Settings]-?: Settings[K] extends boolean ? K : never;
}[keyof Settings];

function booleanSetting(key: BooleanSettingKey): OptionSetting {
  return {
    get: () => settingsState[key],
    set: (value) => updateSetting(key, !!value),
  };
}

const RESOLUTION_VALUES = [1, 2, 3, 4] as const;

export const OPTION_SETTING: Record<string, OptionSetting> = {
  [OPTION_RASTERIZE_MATH]: booleanSetting("odtRasterizeMath"),
  [OPTION_RASTERIZE_SVG]: booleanSetting("odtRasterizeSvg"),
  [OPTION_RASTER_RESOLUTION]: {
    get: () => settingsState.odtRasterResolution,
    set: (value) => {
      // Only the documented multipliers; anything else keeps the old value
      // rather than persisting a resolution the rasterizer can't use.
      if (
        RESOLUTION_VALUES.includes(value as (typeof RESOLUTION_VALUES)[number])
      ) {
        updateSetting("odtRasterResolution", value as 1 | 2 | 3 | 4);
      }
    },
  },
  [OPTION_ODT_INCLUDE_FRONTMATTER]: booleanSetting("odtIncludeFrontmatter"),
  [OPTION_ODT_DIAGRAM_THEMES]: booleanSetting("odtDiagramThemes"),
  [OPTION_DOCX_RASTERIZE_MATH]: booleanSetting("docxRasterizeMath"),
  // The dialog toggle is "Keep vector SVG" (true = SVG + PNG fallback). The
  // persisted setting keeps its historical meaning (`docxRasterizeSvg` true =
  // PNG-only), so existing users' saved choices survive the checkbox flip.
  [OPTION_DOCX_VECTOR_SVG]: {
    get: () => !settingsState.docxRasterizeSvg,
    set: (value) => updateSetting("docxRasterizeSvg", !value),
  },
  [OPTION_DOCX_RASTER_RESOLUTION]: {
    get: () => settingsState.docxRasterResolution,
    set: (value) => {
      if (
        RESOLUTION_VALUES.includes(value as (typeof RESOLUTION_VALUES)[number])
      ) {
        updateSetting("docxRasterResolution", value as 1 | 2 | 3 | 4);
      }
    },
  },
  [OPTION_DOCX_INCLUDE_FRONTMATTER]: booleanSetting("docxIncludeFrontmatter"),
  [OPTION_DOCX_DIAGRAM_THEMES]: booleanSetting("docxDiagramThemes"),
  // Viewer “Download as PNG” options: remembered like export choices,
  // with their own ids/settings (no exporter declares them).
  [IMAGE_RESOLUTION_OPTION_ID]: {
    get: () => settingsState.imageRasterResolution,
    set: (value) => {
      if (
        RESOLUTION_VALUES.includes(value as (typeof RESOLUTION_VALUES)[number])
      ) {
        updateSetting("imageRasterResolution", value as 1 | 2 | 3 | 4);
      }
    },
  },
  [IMAGE_TRANSPARENT_BG_OPTION_ID]: booleanSetting(
    "imageTransparentBackground",
  ),
  [HTML_OPTION_ID]: booleanSetting("htmlIncludeFrontmatter"),
  [HTML_BUNDLE_OPTION_ID]: booleanSetting("htmlBundleIncludeFrontmatter"),
  // Shared toggle setting, own option id (ids are unique per exporter).
  [TYPST_PDF_OPTION_ID]: booleanSetting("pdfIncludeFrontmatter"),
  // The Export PDF dialog's Theme choice (output-style.ts policy). Unknown
  // values keep the old value, like the resolution settings above.
  [TYPST_PDF_STYLE_OPTION_ID]: {
    get: () => settingsState.pdfOutputStyle,
    set: (value) => {
      if (isPdfStyleValue(value)) updateSetting("pdfOutputStyle", value);
    },
  },
  // The Print dialog remembers its Theme choice separately. First use
  // seeds it from the Export PDF value (the historical shared setting)
  // and persists it under its own name from then on.
  [PRINT_STYLE_OPTION_ID]: {
    get: () => {
      if (settingsState.printOutputStyle === undefined) {
        updateSetting("printOutputStyle", settingsState.pdfOutputStyle);
      }
      return settingsState.printOutputStyle;
    },
    set: (value) => {
      if (isPdfStyleValue(value)) updateSetting("printOutputStyle", value);
    },
  },
  // The Print dialog remembers its frontmatter-card choice separately —
  // same seeding from the Export PDF value as the Theme choice above.
  [PRINT_FRONTMATTER_OPTION_ID]: {
    get: () => {
      if (settingsState.printIncludeFrontmatter === undefined) {
        updateSetting(
          "printIncludeFrontmatter",
          settingsState.pdfIncludeFrontmatter,
        );
      }
      return settingsState.printIncludeFrontmatter;
    },
    set: (value) => updateSetting("printIncludeFrontmatter", !!value),
  },
  // The Print dialog remembers its header/footer choice separately —
  // same seeding from the Export PDF value as the Theme choice above.
  [PRINT_HEADER_FOOTER_OPTION_ID]: {
    get: () => {
      if (settingsState.printHeaderFooter === undefined) {
        updateSetting("printHeaderFooter", settingsState.pdfHeaderFooter);
      }
      return settingsState.printHeaderFooter;
    },
    set: (value) => {
      if (isPdfHeaderFooterValue(value))
        updateSetting("printHeaderFooter", value);
    },
  },
  // Shared by the print dialog and the Export PDF dialog (same page
  // furniture — see header-footer.ts).
  [TYPST_PDF_HEADER_FOOTER_OPTION_ID]: {
    get: () => settingsState.pdfHeaderFooter,
    set: (value) => {
      if (isPdfHeaderFooterValue(value))
        updateSetting("pdfHeaderFooter", value);
    },
  },
};
