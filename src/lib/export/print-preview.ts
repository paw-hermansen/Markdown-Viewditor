/**
 * Print button → typeset PDF → system print dialog (fallback: the system's
 * default PDF viewer).
 *
 * Phase 2 of the Typst PDF migration makes printing a document *be*
 * generating its PDF (plan `.opencode/plans/print-system-dialog.md`): the
 * preview goes to a fixed path in the app cache dir (Flatpak/Snap-safe;
 * never /tmp) and `print_pdf` (src-tauri/src/commands/print_dialog.rs)
 * hands it to the OS print dialog — xdg-desktop-portal on Linux, PDFKit's
 * NSPrintPanel on macOS, WebView2's print preview on Windows (fed by the
 * PDF viewer's own `window.print()` routine; its print window doubles as
 * the preview/reprint surface — see commands/print_dialog.rs). When no
 * dialog can be shown, {@link printPreview} falls back to opening the PDF
 * in the system viewer instead — printing never dead-ends on an error.
 * Leftover previews are swept Rust-side on exit (`sweep_print_preview` in
 * src-tauri/src/commands/typst_export.rs — keep the path constants in
 * sync: the file holds document content and must not outlive the
 * session).
 */
import { invoke } from "@tauri-apps/api/core";
import { cacheDir } from "@tauri-apps/api/path";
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
 * Hand the preview to the system print dialog. Falls back to
 * {@link openPrintPreview} (system PDF viewer) whenever the dialog cannot
 * be shown — `print_pdf` reports that as an error, and any error takes the
 * fallback (plan §3: printing never dead-ends). A user's deliberate
 * *cancellation* is never a failure and never falls back: it is its own
 * outcome and the caller shows nothing.
 *
 * Called separately from {@link preparePrintPreview} so the caller can
 * surface warnings first — the dialog takes focus and would bury anything
 * shown after.
 *
 * Outcomes: `"printed"` (printed or saved from inside the dialog),
 * `"cancelled"` (the user dismissed the dialog),
 * `"opened"` (Windows: the dialog was issued but reports nothing back —
 * the command resolves at dialog *open*), `"fallback"` (no dialog could be
 * shown; the PDF was opened in the viewer instead).
 */
export type PrintOutcome = "printed" | "cancelled" | "opened" | "fallback";

export async function printPreview(savePath: string): Promise<PrintOutcome> {
  try {
    const outcome = await invoke<string>("print_pdf", { path: savePath });
    return outcome === "cancelled" || outcome === "opened"
      ? outcome
      : "printed";
  } catch (e) {
    console.warn(
      "Print dialog unavailable, opening the PDF viewer instead:",
      e,
    );
    await openPrintPreview(savePath);
    return "fallback";
  }
}

/**
 * Hand the preview to the system's default PDF handler — the fallback of
 * {@link printPreview}, still a first-class path on mobile where no print
 * dialog exists.
 *
 * The launch is *observed* (`open_with_default_app` in
 * commands/print_dialog.rs): when nothing opened the file this throws
 * with the path in the message, so the caller's toast can tell the user
 * where the PDF is — the fallback may only claim "opened in the viewer"
 * when it is true.
 */
export async function openPrintPreview(savePath: string): Promise<void> {
  try {
    await invoke("open_with_default_app", { path: savePath });
  } catch (e) {
    throw new Error(
      `Couldn't open a PDF viewer — the PDF is at ${savePath} (${String(e)})`,
    );
  }
}
