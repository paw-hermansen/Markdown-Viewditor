import type { OptionGroup } from "$lib/export/types";

export interface ExportConfirmRequest {
  /** Dialog title shown in the header (e.g. "Export HTML", "Print"). */
  title: string;
  /**
   * The output theme rule when the dialog carries no Theme option:
   * ODT/DOCX render neutral; HTML/Bundle use the viewer theme. With a
   * Theme option (print / Export PDF) the option resolves instead.
   */
  themeKind: "neutral" | "viewer";
  /**
   * The viewer theme's name — shown in the resolved "Output theme" line
   * whenever the output keeps the viewer theme.
   */
  themeLabel: string;
  /** Action label on the primary button ("Export", "Print", "Save", …). */
  actionLabel: string;
  /** Whether the dialog is export-only (changes the theme-line and settings copy: "Exports…" vs "Exports and prints…"). */
  exportOnly: boolean;
  /** Per-exporter option groups. Empty array = "no options for this export". */
  optionGroups: OptionGroup[];
  /** Current values for each option id (read from settings or defaults). */
  currentOptions: Record<string, unknown>;
  /**
   * The document's page background is dark (dark-background ink check —
   * `utils/color.ts`). The dialog shows the short ink warning when the
   * current output style would carry that dark background to paper.
   */
  darkBackground?: boolean;
  /** Resolve callback registered by the dialog component. */
  resolve: (value: ExportConfirmResult) => void;
}

export interface ExportConfirmResult {
  confirmed: boolean;
  /**
   * The user's final option values keyed by option id. Only populated when
   * `confirmed === true`; otherwise undefined.
   */
  options?: Record<string, unknown>;
}

export const exportConfirmState = $state<{
  current: ExportConfirmRequest | null;
}>({
  current: null,
});

export function showExportConfirmDialog(
  opts: Omit<ExportConfirmRequest, "resolve">,
): Promise<ExportConfirmResult> {
  return new Promise((resolve) => {
    // A superseded, still-open dialog resolves too — never leak waiters
    // (same contract as showWarningDialog): replacing the pending request
    // without resolving it would wedge its caller forever.
    exportConfirmState.current?.resolve({ confirmed: false });
    exportConfirmState.current = { ...opts, resolve };
  });
}

export function resolveExportConfirm(result: ExportConfirmResult) {
  const req = exportConfirmState.current;
  exportConfirmState.current = null;
  if (req) req.resolve(result);
}
