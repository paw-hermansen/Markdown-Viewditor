/**
 * The PDF header/footer modes ("Header & footer" select in the Print /
 * Export PDF dialog): page furniture baked into the generated PDF by the
 * Typst engine (`typst/theme.ts#buildPreamble`) — the system print
 * dialogs add none of their own to a ready-made PDF.
 *
 * Dependency-free leaf (type-only `$lib/types` import) — needed by the
 * entry bundle (print dialog), the exporter and `option-settings.ts`.
 *
 * - `"none"` — today's output: no header, no footer.
 * - `"pages"` — footer with `N / M` page numbers.
 * - `"full"` — header with document title (left) + date (right), footer
 *   with `N / M` page numbers.
 */
import type { PdfHeaderFooterMode } from "$lib/types";

export const PDF_HEADER_FOOTER_VALUES = ["none", "pages", "full"] as const;

export const DEFAULT_PDF_HEADER_FOOTER: PdfHeaderFooterMode = "pages";

/** Whether `value` is one of the documented header/footer modes. */
export function isPdfHeaderFooterValue(
  value: unknown,
): value is PdfHeaderFooterMode {
  return (
    typeof value === "string" &&
    (PDF_HEADER_FOOTER_VALUES as readonly string[]).includes(value)
  );
}
