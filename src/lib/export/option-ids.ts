/**
 * Every export-dialog option id in one dependency-free place.
 *
 * `option-settings.ts` (the id ↔ persisted-setting map) and `+page.svelte`
 * need these ids without the exporter implementations: statically importing
 * `exporters/*` from the entry bundle drags the whole export pipeline
 * (jszip, KaTeX, the diagram exporters) into the startup chunk and defeats
 * the exporter registry's lazy `import()`s. Keep this module a leaf — the
 * exporters import their ids from here, never the other way around.
 */
import { OPTION_INCLUDE_FRONTMATTER } from "./frontmatter-card";

export const HTML_OPTION_ID = `html.${OPTION_INCLUDE_FRONTMATTER}`;
export const HTML_BUNDLE_OPTION_ID = `html-bundle.${OPTION_INCLUDE_FRONTMATTER}`;
/**
 * The typeset PDF exporter carries its own option id while both PDF
 * exporters are registered (ids are unique per exporter —
 * option-settings.test.ts enforces it) but maps to the same
 * `pdfIncludeFrontmatter` setting.
 */
export const TYPST_PDF_OPTION_ID = `typst-pdf.${OPTION_INCLUDE_FRONTMATTER}`;
/**
 * The PDF output style (theme vs neutral) — the Export PDF dialog's
 * Theme option. Print carries its own option id and setting (below):
 * the two remember their choice separately.
 */
export const TYPST_PDF_STYLE_OPTION_ID = "typst-pdf.style";
/**
 * The Print button's Theme option — its own persisted setting
 * (`printOutputStyle`), seeded from the Export PDF value on first use
 * (option-settings.ts).
 */
export const PRINT_STYLE_OPTION_ID = "print.style";
/**
 * The Print button's frontmatter-card option — its own persisted setting
 * (`printIncludeFrontmatter`), seeded from the Export PDF value on first
 * use.
 */
export const PRINT_FRONTMATTER_OPTION_ID = `print.${OPTION_INCLUDE_FRONTMATTER}`;
/**
 * The Print button's header/footer option — its own persisted setting
 * (`printHeaderFooter`), seeded from the Export PDF value on first use.
 */
export const PRINT_HEADER_FOOTER_OPTION_ID = "print.headerFooter";
/**
 * Every id the Theme control can carry (one per dialog context). The
 * confirm dialog resolves its live "Output theme" line through whichever
 * is present.
 */
export const THEME_OPTION_IDS = [
  TYPST_PDF_STYLE_OPTION_ID,
  PRINT_STYLE_OPTION_ID,
] as const;
/**
 * Option ids declared by the Print button's dialog only (not by any
 * exporter): its choices are remembered separately from the Export PDF
 * dialog's. `option-settings.test.ts` extends its completeness contract
 * with this list so these stay mapped to persisted settings too (each
 * seeded from the corresponding export setting on first use).
 */
export const PRINT_ONLY_OPTION_IDS = [
  PRINT_STYLE_OPTION_ID,
  PRINT_FRONTMATTER_OPTION_ID,
  PRINT_HEADER_FOOTER_OPTION_ID,
] as const;
/**
 * The PDF header/footer mode — the Export PDF dialog's option. Print
 * carries its own option id and setting (above): the two remember their
 * choice separately.
 */
export const TYPST_PDF_HEADER_FOOTER_OPTION_ID = "typst-pdf.headerFooter";
/**
 * The Viewer’s block-visual “Download as PNG” options. Not an exporter
 * (per-block, no document context) but remembered through the same
 * option ↔ setting map and completeness contract.
 */
export const IMAGE_RESOLUTION_OPTION_ID = "image.rasterResolution";
export const IMAGE_TRANSPARENT_BG_OPTION_ID = "image.transparentBackground";
export const IMAGE_OPTION_IDS = [
  IMAGE_RESOLUTION_OPTION_ID,
  IMAGE_TRANSPARENT_BG_OPTION_ID,
] as const;

// The rasterization options live with their exporters' `readOptions`
// helpers; re-exported so every id can be imported from one place.
export {
  OPTION_RASTERIZE_MATH,
  OPTION_RASTERIZE_SVG,
  OPTION_RASTER_RESOLUTION,
  OPTION_ODT_INCLUDE_FRONTMATTER,
  OPTION_ODT_DIAGRAM_THEMES,
} from "./odt/options";
export {
  OPTION_DOCX_RASTERIZE_MATH,
  OPTION_DOCX_VECTOR_SVG,
  OPTION_DOCX_RASTER_RESOLUTION,
  OPTION_DOCX_INCLUDE_FRONTMATTER,
  OPTION_DOCX_DIAGRAM_THEMES,
} from "./docx/options";
