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
 * The PDF output style (theme vs neutral) — shared by the Export PDF
 * dialog and the Print button's dialog (same setting).
 */
export const TYPST_PDF_STYLE_OPTION_ID = "typst-pdf.style";
/**
 * The PDF header/footer mode — shared by the Export PDF dialog and the
 * Print button's dialog (same setting).
 */
export const TYPST_PDF_HEADER_FOOTER_OPTION_ID = "typst-pdf.headerFooter";

// The rasterization options live with their exporters' `readOptions`
// helpers; re-exported so every id can be imported from one place.
export {
  OPTION_RASTERIZE_MATH,
  OPTION_RASTERIZE_SVG,
  OPTION_RASTER_RESOLUTION,
  OPTION_ODT_INCLUDE_FRONTMATTER,
} from "./odt/options";
export {
  OPTION_DOCX_RASTERIZE_MATH,
  OPTION_DOCX_RASTERIZE_SVG,
  OPTION_DOCX_RASTER_RESOLUTION,
  OPTION_DOCX_INCLUDE_FRONTMATTER,
} from "./docx/options";
