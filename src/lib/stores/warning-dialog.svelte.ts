export interface WarningDialogContext {
  /** Epoch ms of the event (the "latest warnings" log entry). */
  at: number;
  fileName: string | null;
  action: string;
  /** "warning" = degraded output; "error" = the operation failed. */
  kind: "warning" | "error";
}

export interface WarningDialogState {
  warnings: string[];
  savedPath: string;
  /**
   * "error" = the operation failed; "warning" on the direct export-warning
   * surface (no log entry, so no entry kind to inherit).
   */
  kind: "warning" | "error";
  /** Event context header (datetime · file · action), when opened from a log entry. */
  context?: WarningDialogContext;
}

export const warningDialogState = $state<{
  current: WarningDialogState | null;
}>({
  current: null,
});

let dismissed: (() => void) | null = null;

/**
 * Show the dialog; the returned promise resolves when the user dismisses
 * it. Most callers fire and forget (the dialog is now the detail view of
 * the "latest warnings" log as well as the export warning surface).
 */
export function showWarningDialog(
  warnings: string[],
  savedPath: string,
  context?: WarningDialogContext,
): Promise<void> {
  warningDialogState.current = {
    warnings,
    savedPath,
    kind: context?.kind ?? "warning",
    context,
  };
  return new Promise((resolve) => {
    // A superseded, still-open dialog resolves too — never leak waiters.
    dismissed?.();
    dismissed = resolve;
  });
}

export function dismissWarningDialog() {
  warningDialogState.current = null;
  dismissed?.();
  dismissed = null;
}
