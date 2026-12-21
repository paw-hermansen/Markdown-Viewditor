/**
 * The "latest warnings" log: non-fatal export/print warnings and failed
 * operations (print/export failures, file open/read/save failures, files
 * not found at startup) of the last 24 hours, kept so nothing is lost to a
 * toast that expired (or to a dialog that interrupted the print flow — that
 * mid-flow modal is gone; warnings surface as a toast *and* land here).
 *
 * **Mirror, never owner.** The log is app-wide state owned by Rust
 * (`src-tauri/src/commands/warnings.rs` — one clock, one id counter, one
 * `warnings.json`): every window shows the same entries, and recording,
 * dismissing one entry or clearing takes effect in every window at once.
 * This store only mirrors the `{rev, entries}` snapshots Rust broadcasts
 * (`warnings-changed`) or returns from a mutation — a snapshot older than
 * the one already applied is dropped (IPC races must not resurrect state).
 * `panelOpen` is window-local UI state and stays here.
 *
 * The toolbar shows a ⚠ indicator while the log is non-empty
 * (`Layout/WarningsIndicator.svelte`); clicking a row opens the shared
 * warning dialog with the entry's context.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface WarningLogEntry {
  id: number;
  /** Epoch milliseconds. */
  at: number;
  /** The document's file name, when there is one. */
  fileName: string | null;
  /** What produced the entry: "Print", "Export PDF", "Read", "Save", "Open at startup", … */
  action: string;
  /** "warning" = degraded output; "error" = the operation failed. */
  kind: "warning" | "error";
  /** The individual warning/error lines. */
  warnings: string[];
  /** Export output path, when the operation produced a file. */
  savedPath?: string | null;
}

interface WarningLogSnapshot {
  /** Rust's change counter — stale snapshots lose the race and are dropped. */
  rev: number;
  entries: WarningLogEntry[];
}

export const warningsLogState = $state<{
  entries: WarningLogEntry[];
  /** The indicator's popover is open (also settable from the palette). */
  panelOpen: boolean;
}>({
  entries: [],
  panelOpen: false,
});

let appliedRev = -1;
let unlisten: UnlistenFn | null = null;

function applySnapshot(snapshot: WarningLogSnapshot): void {
  // IPC payloads are data: a malformed or missing snapshot is ignored,
  // never applied (and never able to corrupt the mirror).
  if (
    !snapshot ||
    typeof snapshot.rev !== "number" ||
    !Array.isArray(snapshot.entries)
  ) {
    return;
  }
  if (snapshot.rev < appliedRev) return;
  appliedRev = snapshot.rev;
  warningsLogState.entries = snapshot.entries;
}

/**
 * Seed this window's mirror from the shared log and subscribe to the
 * broadcast (startup; call once). Late windows — `Copy to Window` and
 * friends — get the current entries here and are in step by construction.
 */
export async function initWarningsLog(): Promise<void> {
  try {
    applySnapshot(await invoke<WarningLogSnapshot>("list_warnings"));
  } catch (error) {
    console.error("Failed to load warnings log:", error);
  }
  if (unlisten) return;
  try {
    unlisten = await listen<WarningLogSnapshot>("warnings-changed", (event) =>
      applySnapshot(event.payload),
    );
  } catch (error) {
    console.error("Failed to subscribe to the warnings log:", error);
  }
}

/** Drop the broadcast subscription (teardown; tests and hot reload). */
export function destroyWarningsLog(): void {
  unlisten?.();
  unlisten = null;
}

export interface WarningEvent {
  action: string;
  fileName: string | null;
  kind: "warning" | "error";
  warnings: string[];
  savedPath?: string | null;
}

/** Append one event to the shared log (newest first, every window). */
export async function recordWarningEvent(event: WarningEvent): Promise<void> {
  if (event.warnings.length === 0) return;
  try {
    applySnapshot(
      await invoke<WarningLogSnapshot>("record_warning", { event }),
    );
  } catch (error) {
    console.error("Failed to record warning:", error);
  }
}

/** Dismiss one entry by id (gone in every window). */
export async function removeWarningEntry(id: number): Promise<void> {
  try {
    applySnapshot(await invoke<WarningLogSnapshot>("remove_warning", { id }));
  } catch (error) {
    console.error("Failed to dismiss warning:", error);
  }
}

/** Empty the shared log (the indicator disappears in every window). */
export async function clearWarningsLog(): Promise<void> {
  warningsLogState.panelOpen = false;
  try {
    applySnapshot(await invoke<WarningLogSnapshot>("clear_warnings"));
  } catch (error) {
    console.error("Failed to clear warnings log:", error);
  }
}
