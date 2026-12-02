/**
 * Print button → typeset PDF + open in the system's default PDF viewer.
 *
 * Phase 2 of the Typst PDF migration replaces the webview print stack
 * entirely: printing a document *is* generating its PDF and handing it to
 * the OS viewer (whose own Print dialog does the rest). No save dialog —
 * the preview goes to a fixed path in the app cache dir (Flatpak/Snap-safe;
 * never /tmp), opens with the opener plugin, and is swept Rust-side on
 * exit (`sweep_print_preview` in src-tauri/src/commands/typst_export.rs —
 * keep the path constants in sync: the file holds document content and
 * must not outlive the session).
 */
import { cacheDir } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import type { ExportContext, ExportResult } from "./types";
import { compileTypstPdfToPath } from "./exporters/typst-pdf";

/**
 * Mirrored by `sweep_print_preview` on the Rust side (dir + name prefix).
 * Every print writes a NEW file: overwriting one fixed path made
 * file-watching PDF viewers reload at compile time — the document
 * "arrived" twice, once while the warning dialog was still up. Write-once
 * names give the viewer exactly one event: the open after the warnings.
 */
const PREVIEW_SUBDIR = "markdown-viewditor";
const PREVIEW_PREFIX = "print-preview";

/** Generate the document's PDF to a fresh preview path (no dialog). */
export async function preparePrintPreview(
  ctx: ExportContext,
): Promise<ExportResult> {
  const cache = await cacheDir();
  const savePath = `${cache}/${PREVIEW_SUBDIR}/${PREVIEW_PREFIX}-${Date.now()}.pdf`;
  return compileTypstPdfToPath(ctx, savePath);
}

/**
 * Hand the preview to the system's default PDF viewer. Called separately
 * from {@link preparePrintPreview} so the caller can surface warnings
 * first — the viewer takes focus and would bury anything shown after.
 */
export async function openPrintPreview(savePath: string): Promise<void> {
  await openPath(savePath);
}
