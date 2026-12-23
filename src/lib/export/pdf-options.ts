import type { OptionGroup } from "./types";
import {
  PRINT_FRONTMATTER_OPTION_ID,
  PRINT_HEADER_FOOTER_OPTION_ID,
  PRINT_STYLE_OPTION_ID,
  TYPST_PDF_HEADER_FOOTER_OPTION_ID,
  TYPST_PDF_OPTION_ID,
  TYPST_PDF_STYLE_OPTION_ID,
} from "./option-ids";
import { DEFAULT_PDF_STYLE } from "./output-style";
import { DEFAULT_PDF_HEADER_FOOTER } from "./header-footer";

/**
 * The PDF option groups (frontmatter card / output style / header &
  footer), shared by the Print flow and the typeset-PDF exporter. Both name
 * their own option ids so the two remember their last-used choices
 * separately (option-settings.ts); the groups, hints, and choices are
 * identical.
 */

/** The three option ids of one PDF flow. */
export interface PdfOptionIds {
  frontmatter: string;
  style: string;
  headerFooter: string;
}

/** The Export PDF flow's ids. */
export const TYPST_PDF_OPTION_IDS: PdfOptionIds = {
  frontmatter: TYPST_PDF_OPTION_ID,
  style: TYPST_PDF_STYLE_OPTION_ID,
  headerFooter: TYPST_PDF_HEADER_FOOTER_OPTION_ID,
};

/** The Print flow's ids. */
export const PRINT_OPTION_IDS: PdfOptionIds = {
  frontmatter: PRINT_FRONTMATTER_OPTION_ID,
  style: PRINT_STYLE_OPTION_ID,
  headerFooter: PRINT_HEADER_FOOTER_OPTION_ID,
};

/** The dialog groups for one PDF flow. */
export function pdfOptionGroups(
  ids: PdfOptionIds,
  hasFrontmatter: boolean,
): OptionGroup[] {
  return [
    {
      id: "frontmatter",
      label: "Frontmatter",
      options: [
        {
          id: ids.frontmatter,
          label: "Include frontmatter card",
          hint: "Show the frontmatter or skill card at the top of the exported document.",
          kind: "toggle",
          value: true,
          disabledWhen: () => !hasFrontmatter,
        },
      ],
    },
    {
      id: "style",
      label: "Theme",
      options: [
        {
          id: ids.style,
          label: "Theme",
          kind: "select",
          value: DEFAULT_PDF_STYLE,
          choices: [
            { value: "theme", label: "Current theme" },
            { value: "neutral-dark", label: "Neutral when dark" },
            { value: "neutral-always", label: "Always neutral" },
          ],
        },
      ],
    },
    {
      id: "headerFooter",
      label: "Header & footer",
      options: [
        {
          id: ids.headerFooter,
          label: "Header & footer",
          hint: "Printed page furniture: page numbers in the footer; the full variant adds the document title and date to the header.",
          kind: "select",
          value: DEFAULT_PDF_HEADER_FOOTER,
          choices: [
            { value: "none", label: "None" },
            { value: "pages", label: "Page numbers" },
            { value: "full", label: "Full (title + date + pages)" },
          ],
        },
      ],
    },
  ];
}

/** The resolved values behind one PDF flow's option ids. */
export interface PdfOptionValues {
  includeFrontmatter: boolean;
  style: unknown;
  headerFooter: unknown;
}

/** Read one flow's resolved option values (dialog output or saved prefs). */
export function readPdfOptionValues(
  options: Record<string, unknown> | undefined,
  ids: PdfOptionIds,
): PdfOptionValues {
  return {
    includeFrontmatter: Boolean(options?.[ids.frontmatter] ?? true),
    style: options?.[ids.style] ?? DEFAULT_PDF_STYLE,
    headerFooter: options?.[ids.headerFooter] ?? DEFAULT_PDF_HEADER_FOOTER,
  };
}
