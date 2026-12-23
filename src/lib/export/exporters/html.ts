import { invoke } from "@tauri-apps/api/core";
import type {
  Exporter,
  ExportResult,
  ExportContext,
  OptionGroup,
  SaveFilter,
} from "../types";
import { buildStandaloneHtml } from "../document";
import { promptExportSavePath, writeExportFile } from "../save";
import { getThemeType } from "$lib/stores/viewer.svelte";
import { generateFrontmatterCardHtml } from "../frontmatter-card";
import { HTML_OPTION_ID as OPTION_ID } from "../option-ids";

export { OPTION_ID };

const HTML_FILTER: SaveFilter = { name: "HTML", extensions: ["html", "htm"] };

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function readIncludeFrontmatter(
  opts: Record<string, unknown> | undefined,
): boolean {
  return asBool(opts?.[OPTION_ID], true);
}

export function htmlOptionGroups(ctx: ExportContext): OptionGroup[] {
  return [
    {
      id: "frontmatter",
      label: "Frontmatter",
      options: [
        {
          id: OPTION_ID,
          label: "Include frontmatter card",
          hint: "Show the frontmatter or skill card at the top of the exported document.",
          kind: "toggle",
          value: true,
          disabledWhen: () => ctx.frontmatter === null,
        },
      ],
    },
  ];
}

/**
 * HTML exporter: builds a self-contained standalone HTML document and writes
 * it via the existing `write_file` Rust command. No new Rust surface —
 * reuses the same IPC path the editor's Save uses.
 */
export async function exportHtml(
  markdown: string,
  html: string,
  frontmatter: Parameters<typeof buildStandaloneHtml>[1],
  fileName: string,
  options?: Record<string, unknown>,
): Promise<ExportResult> {
  const warnings: string[] = [];

  // Suggested name: the document name with .html, saved next to the source.
  const savePath = await promptExportSavePath(fileName, HTML_FILTER);
  if (!savePath) {
    return { warnings: [] };
  }

  const includeFrontmatter = readIncludeFrontmatter(options);
  const frontmatterCardHtml =
    includeFrontmatter && frontmatter
      ? generateFrontmatterCardHtml(frontmatter)
      : undefined;

  const { html: standalone, warnings: buildWarnings } =
    await buildStandaloneHtml(html, frontmatter, fileName, {
      invokeImpl: invoke,
      frontmatterCardHtml,
      themeType: getThemeType(),
    });
  warnings.push(...buildWarnings);

  await writeExportFile(savePath, standalone);

  return { savedPath: savePath, warnings };
}

export const htmlExporter: Exporter = {
  id: "html",
  label: "Export as HTML",
  description: "Standalone webpage",
  dialogTitle: "Export HTML",
  themeKind: "viewer",
  filter: HTML_FILTER,
  optionGroups: htmlOptionGroups,
  async export(ctx) {
    return exportHtml(
      ctx.markdown,
      ctx.html,
      ctx.frontmatter,
      ctx.fileName,
      ctx.options,
    );
  },
};
