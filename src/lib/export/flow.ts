import { fileState, getFileName } from "$lib/stores/file.svelte";
import { showExportConfirmDialog } from "$lib/stores/export-confirm-dialog.svelte";
import { settingsState } from "$lib/stores/settings.svelte";
import { startExporting, stopExporting } from "$lib/stores/exporting.svelte";
import { withNominalZoom } from "$lib/stores/zoom.svelte";
import { viewerState } from "$lib/stores/viewer.svelte";
import { recordWarningEvent } from "$lib/stores/warnings-log.svelte";
import { toast } from "$lib/stores/toast.svelte";
import { getThemeLabel } from "$lib/utils/themes";
import { OPTION_SETTING } from "./option-settings";
import type { OptionGroup } from "./types";

/**
 * The shared Print/Export flow: option prefill + confirm dialog + option
 * persistence, the busy-overlay execution shell, and the one warning/error
 * surface. Both flows supply only their option-group spec and their work.
 */

function currentDocName(): string {
  return fileState.currentFile
    ? getFileName(fileState.currentFile)
    : "Untitled";
}

/** Prefill every option from its saved preference (or its declared default). */
export function collectCurrentOptions(
  groups: OptionGroup[],
): Record<string, unknown> {
  const current: Record<string, unknown> = {};
  for (const group of groups) {
    for (const opt of group.options) {
      current[opt.id] = OPTION_SETTING[opt.id]?.get() ?? opt.value;
    }
  }
  return current;
}

/** Remember the chosen values as the "last used" preference. */
export function persistChosenOptions(options: Record<string, unknown>): void {
  for (const [id, value] of Object.entries(options)) {
    OPTION_SETTING[id]?.set(value);
  }
}

export interface ExportConfirmRequest {
  title: string;
  themeKind: "viewer" | "neutral";
  actionLabel: string;
  exportOnly: boolean;
  optionGroups: OptionGroup[];
  darkBackground: boolean;
}

/**
 * The confirm step Print and Export share: prefill from saved preferences,
 * show the dialog (unless the user dismissed it for good), persist the
 * chosen values. Returns the resolved options, or `null` when the user
 * cancelled.
 */
export async function confirmExportOptions(
  request: ExportConfirmRequest,
): Promise<Record<string, unknown> | null> {
  const currentOptions = collectCurrentOptions(request.optionGroups);
  if (settingsState.exportConfirmDismissed) return currentOptions;

  const result = await showExportConfirmDialog({
    ...request,
    themeLabel: getThemeLabel(viewerState.theme),
    currentOptions,
  });
  if (!result.confirmed) return null;
  if (result.options) {
    persistChosenOptions(result.options);
    return result.options;
  }
  return currentOptions;
}

/**
 * The execution shell: the busy overlay covers the work, which runs at
 * nominal zoom (physical output must not follow the on-screen zoom — see
 * `withNominalZoom`), and the overlay always releases.
 */
export async function runWithExportUi<T>(work: () => Promise<T>): Promise<T> {
  startExporting();
  try {
    return await withNominalZoom(work);
  } finally {
    stopExporting();
  }
}

/**
 * Non-fatal warnings: one toast (never a modal) plus an entry in the
 * "latest warnings" log (⚠ in the toolbar), where the full list is one
 * click away even after the toast has expired.
 */
export function reportWarnings(
  action: string,
  warnings: string[],
  savedPath?: string,
): void {
  if (warnings.length === 0) return;
  void recordWarningEvent({
    action,
    fileName: currentDocName(),
    kind: "warning",
    warnings,
    savedPath: savedPath ?? null,
  });
  const n = warnings.length;
  const detail =
    warnings[0] + (n > 1 ? `\n…and ${n - 1} more (⚠ in the toolbar)` : "");
  toast.warning(
    `${n} ${n === 1 ? "warning" : "warnings"} during ${action}`,
    savedPath ? `Exported to: ${savedPath}\n${detail}` : detail,
  );
}

/** A failed operation: the toast stays the signal, the log keeps it. */
export function reportFailure(action: string, error: unknown): void {
  void recordWarningEvent({
    action,
    fileName: currentDocName(),
    kind: "error",
    warnings: [String(error)],
  });
}
