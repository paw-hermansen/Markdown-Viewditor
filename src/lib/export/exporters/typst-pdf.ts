/**
 * Typeset PDF exporter — the Typst pipeline (plan `typst-pdf-export.md`).
 *
 * The inverse of the print-based `pdf` exporter: it generates Typst source
 * from the token stream (theme-sampled from the live viewer), compiles it
 * with the in-process Rust Typst command, and writes a deterministic A4
 * PDF with a full-bleed theme background — no print dialog, no engine
 * quirks. The save dialog runs first so Rust can write the file directly
 * (PDF bytes never cross IPC).
 */
import { invoke } from "@tauri-apps/api/core";
import { fileState } from "$lib/stores/file.svelte";
import { promptExportSavePath } from "../save";
import { isDarkColor, resolveViewerPageFill } from "$lib/utils/color";
import type { InvokeImpl } from "../assets";
import { deriveTitle, formatValue } from "../frontmatter-card";
import {
  TYPST_PDF_OPTION_ID,
  TYPST_PDF_STYLE_OPTION_ID,
  PRINT_STYLE_OPTION_ID,
  PRINT_FRONTMATTER_OPTION_ID,
  PRINT_HEADER_FOOTER_OPTION_ID,
  TYPST_PDF_HEADER_FOOTER_OPTION_ID,
} from "../option-ids";
import { DEFAULT_PDF_STYLE, usesNeutralStyle } from "../output-style";
import {
  DEFAULT_PDF_HEADER_FOOTER,
  isPdfHeaderFooterValue,
} from "../header-footer";
import type {
  ExportContext,
  Exporter,
  ExportResult,
  OptionGroup,
  SaveFilter,
} from "../types";
import { initMarkdownIt } from "$lib/utils/markdown-it-setup";
import { generateTypst } from "../typst/generate";
import {
  buildPreamble,
  fontNames,
  sampleNeutralTheme,
  sampleTheme,
} from "../typst/theme";

const invokeImpl: InvokeImpl = (cmd, args) => invoke(cmd, args);

/**
 * Generate + compile the typeset PDF to `savePath` (no dialog). Shared by
 * the Export menu entry (save dialog picks the path) and the Print button
 * (fixed preview path, then opened in the system viewer).
 */
export async function compileTypstPdfToPath(
  ctx: ExportContext,
  savePath: string,
): Promise<ExportResult> {
  const warnings: string[] = [];

  // Options may arrive under the caller dialog's own ids: the Print
  // button's choices are persisted separately from Export PDF's
  // (`print.*` vs `typst-pdf.*`) — same value semantics, either id is
  // accepted here.
  const opt = (exportId: string, printId: string): unknown =>
    ctx.options?.[exportId] ?? ctx.options?.[printId];

  // Theme colors come from the live viewer (the resolve-from-live-viewer
  // contract shared with the print exporter's resolvePageBackground) —
  // except when the output-style policy resolves to the neutral Printer
  // Friendly look (the dark-background ink guard), which samples the
  // neutral style without touching the app's theme.
  const el = document.getElementById("viewer-content");
  const viewerEl = el instanceof HTMLElement ? el : undefined;
  const neutral = usesNeutralStyle(
    opt(TYPST_PDF_STYLE_OPTION_ID, PRINT_STYLE_OPTION_ID),
    isDarkColor(resolveViewerPageFill(viewerEl)),
  );
  const sample = neutral
    ? await sampleNeutralTheme(viewerEl)
    : sampleTheme(viewerEl);

  const author = ctx.frontmatter?.author
    ? formatValue(ctx.frontmatter.author)
    : undefined;
  const title = deriveTitle(ctx.frontmatter, ctx.fileName);
  const headerFooterValue = opt(
    TYPST_PDF_HEADER_FOOTER_OPTION_ID,
    PRINT_HEADER_FOOTER_OPTION_ID,
  );
  const headerFooter = isPdfHeaderFooterValue(headerFooterValue)
    ? headerFooterValue
    : DEFAULT_PDF_HEADER_FOOTER;
  // The app's parser, for markdown inside raw html blocks (<details>
  // bodies) — headings there must keep their labels for anchor links.
  const parser = await initMarkdownIt();
  const doc = await generateTypst(ctx.tokens, {
    invokeImpl,
    warnings,
    preamble: buildPreamble(sample, { headerFooter, title }),
    math: { color: sample.textFill, bodyTextSizePx: sample.textSizePx },
    code: {
      color: sample.codeBlockColor,
      fill: sample.codeBlockFill,
      hljsColors: sample.hljsColors,
      font: fontNames(sample.codeFont),
      chrome: sample.codeChrome,
    },
    table: {
      stroke: sample.tableStroke,
      strokeWidthPx: sample.tableStrokeWidthPx,
      headerFill: sample.tableHeaderFill,
    },
    mark: { fill: sample.markFill, ink: sample.markInk },
    quoteBar: {
      fill: sample.quoteBarFill,
      widthPx: sample.quoteBarWidthPx,
    },
    quoteCard: { fill: sample.quoteCardFill },
    quoteChrome: sample.quoteChrome,
    hrBar: sample.hrBar,
    listSpacingPx: sample.listSpacingPx,
    imgRadiusPx: sample.imgRadiusPx,
    neutralStyle: neutral,
    parseBlocks: (source) => parser.parse(source, {}),
    markdown: ctx.markdown,
    baseFile: fileState.currentFile,
    frontmatter: ctx.frontmatter,
    includeFrontmatterCard:
      opt(TYPST_PDF_OPTION_ID, PRINT_FRONTMATTER_OPTION_ID) !== false,
    card: {
      fill: sample.cardFill,
      stroke: sample.cardStroke,
      badgeFill: sample.cardBadgeFill,
      badgeInk: sample.cardBadgeInk,
    },
    title,
    author,
  });

  const compileWarnings = await invoke<string[]>("compile_typst_pdf", {
    main: doc.main,
    // Assets travel as JSON byte arrays (inputs only — the compiled PDF
    // never comes back over IPC; Rust writes it to savePath).
    files: doc.assets.map((a) => [a.name, Array.from(a.bytes)]),
    savePath,
  });
  warnings.push(...compileWarnings);
  return { savedPath: savePath, warnings };
}

const PDF_FILTER: SaveFilter = { name: "PDF", extensions: ["pdf"] };

export async function exportTypstPdf(
  ctx: ExportContext,
): Promise<ExportResult> {
  // Suggested name: the document name with .pdf, saved next to the source.
  // The dialog comes before the compile: Rust writes the PDF to savePath,
  // so nothing is built when the user cancels.
  const savePath = await promptExportSavePath(ctx.fileName, PDF_FILTER);
  if (!savePath) return { warnings: [] };
  return compileTypstPdfToPath(ctx, savePath);
}

export function typstPdfOptionGroups(ctx: ExportContext): OptionGroup[] {
  return [
    {
      id: "frontmatter",
      label: "Frontmatter",
      options: [
        {
          id: TYPST_PDF_OPTION_ID,
          label: "Include frontmatter card",
          hint: "Show the frontmatter or skill card at the top of the exported document.",
          kind: "toggle",
          value: true,
          disabledWhen: () => ctx.frontmatter === null,
        },
      ],
    },
    {
      id: "style",
      label: "Theme",
      options: [
        {
          id: TYPST_PDF_STYLE_OPTION_ID,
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
          id: TYPST_PDF_HEADER_FOOTER_OPTION_ID,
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

export const typstPdfExporter: Exporter = {
  id: "typst-pdf",
  label: "Export as PDF",
  // Not "vector": KaTeX math is embedded as PNG images (diagrams are
  // vector SVG unless the raster fallback valve triggers).
  description: "PDF document",
  dialogTitle: "Export PDF",
  themeKind: "viewer",
  // The PDF carries the viewer's background as its page background — the
  // dialog warns when that means dark ink on a dark page.
  darkBackgroundAware: true,
  filter: PDF_FILTER,
  optionGroups: typstPdfOptionGroups,
  async export(ctx) {
    return exportTypstPdf(ctx);
  },
};
