/**
 * Print button → typeset PDF → system print dialog.
 *
 * Phase 2 of the Typst PDF migration makes printing a document *be*
 * generating its PDF (plan `.opencode/plans/print-system-dialog.md`): the
 * preview goes to a fixed path in the app cache dir (Flatpak/Snap-safe;
 * never /tmp) and `print_pdf` (src-tauri/src/commands/print_dialog.rs)
 * hands it to the OS print dialog — xdg-desktop-portal on Linux, PDFKit's
 * NSPrintPanel on macOS, WebView2's print preview on Windows (fed by the
 * PDF viewer's own `window.print()` routine; its print window doubles as
 * the preview/reprint surface — see commands/print_dialog.rs).
 *
 * Fallback contract (plan §3): Linux/macOS never improvise — when the
 * dialog cannot be shown, `print_pdf` errors with the cause and the
 * preview is deleted Rust-side; the caller's error surface shows the
 * honest warning and nothing is opened (Export as PDF is the way to keep
 * a file). Windows and mobile hand the PDF to the system viewer instead
 * (`"fallback"` outcome — their dialog is viewer-based or absent), and
 * user *cancellation* is an outcome of its own on every platform, never
 * an error. Leftover previews are swept Rust-side on exit
 * (`sweep_print_preview` in src-tauri/src/commands/typst_export.rs —
 * keep the path constants in sync: the file holds document content and
 * must not outlive the session).
 */
import { invoke } from "@tauri-apps/api/core";
import { cacheDir } from "@tauri-apps/api/path";
import type { ExportContext, ExportResult } from "./types";
import { compileTypstPdfToPath } from "./exporters/typst-pdf";
import { PRINT_OPTION_IDS } from "./pdf-options";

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
  return compileTypstPdfToPath(ctx, savePath, PRINT_OPTION_IDS);
}

/** What happened when the print dialog was handed the preview. */
export type PrintOutcome = "printed" | "cancelled" | "opened" | "fallback";

/**
 * Hand the preview to the system print dialog. Called separately from
 * {@link preparePrintPreview} so the caller can settle its own outcome
 * reporting first; warnings never interrupt this flow (they surface as a
 * toast and land in the "latest warnings" log — the dialog takes focus
 * and would bury anything shown after).
 *
 * Outcomes: `"printed"` (printed or saved from inside the dialog),
 * `"cancelled"` (the user dismissed the dialog — the caller shows
 * nothing), `"opened"` (Windows: the dialog was issued but reports
 * nothing back — the command resolves at dialog *open*), `"fallback"`
 * (Windows/mobile only: no dialog, the PDF was opened in the system
 * viewer instead).
 *
 * Errors are *not* mapped to a fallback here: on Linux/macOS a failed
 * dialog rejects with the cause (the preview is already deleted
 * Rust-side) and the caller's error surface shows the honest warning.
 */
export async function printPreview(savePath: string): Promise<PrintOutcome> {
  const outcome = await invoke<string>("print_pdf", { path: savePath });
  return outcome === "cancelled" ||
    outcome === "opened" ||
    outcome === "fallback"
    ? outcome
    : "printed";
}
