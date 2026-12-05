/**
 * The PDF output-style policy ("Style" select in the print / Export PDF
 * dialog): which visual style the generated PDF carries.
 *
 * Dependency-free leaf (type-only `$lib/types` import) — needed by the
 * entry bundle (the dialog's dark-background ink warning), the exporter
 * (sampling decision) and `option-settings.ts`. Never import exporter
 * implementations from here or from anywhere the entry bundle pulls in
 * (see `option-ids.ts`).
 *
 * - `"theme"` — always the current viewer theme.
 * - `"neutral-dark"` — the neutral Printer Friendly style when the
 *   viewer's page background is dark (the ink-saving default), the theme
 *   otherwise.
 * - `"neutral-always"` — the neutral style regardless of theme.
 */
import type { PdfOutputStyle } from "$lib/types";

export const PDF_STYLE_VALUES = [
  "theme",
  "neutral-dark",
  "neutral-always",
] as const;

export const DEFAULT_PDF_STYLE: PdfOutputStyle = "neutral-dark";

/** Whether `value` is one of the documented style settings. */
export function isPdfStyleValue(value: unknown): value is PdfOutputStyle {
  return (
    typeof value === "string" &&
    (PDF_STYLE_VALUES as readonly string[]).includes(value)
  );
}

/**
 * Whether the chosen style resolves to the neutral Printer Friendly
 * output for a document whose page background is `darkBackground`.
 * Unknown values fall back to the default policy.
 */
export function usesNeutralStyle(
  style: unknown,
  darkBackground: boolean,
): boolean {
  const value = isPdfStyleValue(style) ? style : DEFAULT_PDF_STYLE;
  return (
    value === "neutral-always" || (value === "neutral-dark" && darkBackground)
  );
}
