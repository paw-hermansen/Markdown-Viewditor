/**
 * The "latest warnings" log: non-fatal export/print warnings and failed
 * operations of the last 24 hours, kept so nothing is lost to a toast
 * that expired (or to a dialog that interrupted the print flow — that
 * mid-flow modal is gone; warnings surface as a toast *and* land here).
 *
 * The toolbar shows a ⚠ indicator while the log is non-empty
 * (`Layout/WarningsIndicator.svelte`); clicking a row opens the shared
 * warning dialog with the entry's context (datetime, file, action).
 *
 * Entries are persisted (their own `warnings.json` store — they are
 * data, not settings) and pruned to 24 h on load and on insert, capped
 * at {@link MAX_ENTRIES} so a pathological run cannot grow without
 * bound. Newest first.
 */
import { Store } from "@tauri-apps/plugin-store";

export interface WarningLogEntry {
  id: number;
  /** Epoch milliseconds. */
  at: number;
  /** The document's file name, when there is one. */
  fileName: string | null;
  /** What produced the entry: "Print", "Export PDF", "Open at startup", … */
  action: string;
  /** "warning" = degraded output; "error" = the operation failed. */
  kind: "warning" | "error";
  /** The individual warning/error lines. */
  warnings: string[];
  /** Export output path, when the operation produced a file. */
  savedPath?: string | null;
}

const STORE_FILE = "warnings.json";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 50;

export const warningsLogState = $state<{
  entries: WarningLogEntry[];
  /** The indicator's popover is open (also settable from the palette). */
  panelOpen: boolean;
}>({
  entries: [],
  panelOpen: false,
});

let store: Store | null = null;
let saveTimeout: ReturnType<typeof setTimeout> | null = null;
let nextId = 1;

function prune(): void {
  const cutoff = Date.now() - MAX_AGE_MS;
  const kept = warningsLogState.entries.filter((e) => e.at >= cutoff);
  if (kept.length > MAX_ENTRIES) kept.length = MAX_ENTRIES;
  warningsLogState.entries = kept;
}

function scheduleSave(): void {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    saveTimeout = null;
    void (async () => {
      try {
        await store?.set("entries", warningsLogState.entries);
        await store?.save();
      } catch (error) {
        console.error("Failed to save warnings log:", error);
      }
    })();
  }, 500);
}

/** Load the persisted log (startup; call once, after `loadSettings()`). */
export async function loadWarningsLog(): Promise<void> {
  try {
    store = await Store.load(STORE_FILE);
    const saved = await store.get<WarningLogEntry[]>("entries");
    if (saved) {
      warningsLogState.entries = saved;
      nextId = saved.reduce((max, e) => Math.max(max, e.id), 0) + 1;
      prune();
    }
  } catch (error) {
    console.error("Failed to load warnings log:", error);
  }
}

export interface WarningEvent {
  action: string;
  fileName: string | null;
  kind: "warning" | "error";
  warnings: string[];
  savedPath?: string | null;
}

/** Append one event (newest first) and persist. */
export function recordWarningEvent(event: WarningEvent): void {
  if (event.warnings.length === 0) return;
  warningsLogState.entries.unshift({
    id: nextId++,
    at: Date.now(),
    ...event,
  });
  prune();
  scheduleSave();
}

/** Empty the log (the indicator disappears with it). */
export function clearWarningsLog(): void {
  warningsLogState.entries = [];
  warningsLogState.panelOpen = false;
  scheduleSave();
}
