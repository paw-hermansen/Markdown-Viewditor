export interface WarningDialogState {
  warnings: string[];
  savedPath: string;
}

export const warningDialogState = $state<{
  current: WarningDialogState | null;
}>({
  current: null,
});

let dismissed: (() => void) | null = null;

/**
 * Show the dialog; the returned promise resolves when the user dismisses
 * it. Callers that need to act after the warnings are read (the Print flow
 * opens the PDF afterwards) await it; others fire and forget.
 */
export function showWarningDialog(
  warnings: string[],
  savedPath: string,
): Promise<void> {
  warningDialogState.current = { warnings, savedPath };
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
