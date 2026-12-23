import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_CONTENT } from "$lib/stores/editor.svelte";
import { closeFile } from "$lib/stores/file.svelte";
import { getSessionSnapshot, settingsState } from "$lib/stores/settings.svelte";
import {
  createTab,
  findTabByPath,
  removeTab,
  tabsState,
} from "$lib/stores/tabs.svelte";
import type { PersistedTab } from "$lib/types";
import { toast } from "$lib/stores/toast.svelte";
import { recordWarningEvent } from "$lib/stores/warnings-log.svelte";
import { MSG } from "$lib/constants/messages";
import type { createFileOps } from "$lib/commands/file-ops";

/**
 * Startup session restore: the command-line files, the persisted tabs
 * (canonicalized and deduped so a file persisted twice reuses its tab), the
 * first-run seed document, and — in the main window — the document windows
 * that were open at the last exit.
 */
export interface SessionRestoreHost {
  /** This window's label ("main" drains the command-line files). */
  label: string;
  /** Document actions (commands/file-ops.ts). */
  fileOps: Pick<
    ReturnType<typeof createFileOps>,
    "activateTab" | "applyDiskContent" | "loadContentIntoEditor" | "openFile"
  >;
  /** Re-create one document window seen at the last exit (main only). */
  restoreWindow(label: string): void;
}

/**
 * Files the app was asked to open but could not find. Reported as one list —
 * the rest of the startup goes through regardless — kept in the "latest
 * warnings" log as well: the toast is easy to miss.
 */
export function reportMissingFiles(missing: string[]): void {
  if (missing.length === 0) return;
  void recordWarningEvent({
    action: "Open at startup",
    fileName: null,
    kind: "error",
    warnings: missing,
  });
  toast.error(
    missing.length === 1 ? MSG.fileNotFound : MSG.filesNotFound,
    missing.join("\n"),
    10_000,
  );
}

/** Restore this window's session on mount. */
export async function restoreSession(host: SessionRestoreHost): Promise<void> {
  // The session snapshot this launch restores — deliberately NOT
  // `settingsState.openTabs`. That field is the write side ("the tabs to
  // persist next") and the tab-persist effect in +page.svelte rewrites it on
  // its first flush, which lands before this function runs. Reading it there
  // threw the saved session away and collapsed every launch to the
  // `lastOpenedFile` fallback below. The loader captured this copy at load
  // time (see stores/settings.svelte.ts).
  const { openTabs: savedTabs, activeTab: savedActiveTab } =
    getSessionSnapshot();
  // Only main drains the startup files: the drain is one-shot and belongs
  // to the window that was launched with them (a child must never steal
  // them). Children start from their own session only.
  const isMainWindow = host.label === "main";
  const { opened: initialUrls, missing } = isMainWindow
    ? await invoke<{ opened: string[]; missing: string[] }>("opened_urls")
    : { opened: [], missing: [] };
  if (savedTabs.length > 0) {
    // Restore lazily: only the active tab's file is read now. Paths are
    // canonicalized and deduped first so a file persisted twice — or also
    // given on the command line — reuses its tab instead of opening again.
    const resolved =
      (await invoke<string[] | null>("canonicalize_paths", {
        paths: savedTabs.map((t) => t.path),
      })) ?? savedTabs.map((t) => t.path);
    const seen = new Set<string>();
    const restored: PersistedTab[] = [];
    savedTabs.forEach((t, i) => {
      const path = resolved[i] ?? t.path;
      if (seen.has(path)) return;
      seen.add(path);
      restored.push({ path, viewMode: t.viewMode, splitRatio: t.splitRatio });
    });
    const first = tabsState.tabs[0];
    tabsState.tabs.push(
      ...restored.map((t) => createTab(t.viewMode, t.splitRatio, t.path, true)),
    );
    await host.fileOps.activateTab(
      tabsState.tabs[1 + Math.min(savedActiveTab, restored.length - 1)],
    );
    // Unless a failed read fell back to it.
    if (first.id !== tabsState.activeId) removeTab(first.id);
  } else if (!isMainWindow) {
    // A child window starts with an empty document — no welcome content
    // and no lastOpenedFile (main owns both fallbacks).
    closeFile();
  } else if (initialUrls.length === 0 && settingsState.lastOpenedFile) {
    await host.fileOps.loadContentIntoEditor(settingsState.lastOpenedFile);
  } else if (initialUrls.length === 0) {
    await host.fileOps.applyDiskContent(DEFAULT_CONTENT);
  } else {
    // Files are coming in from the command line: drop the stale
    // lastOpenedFile handle so the empty first tab takes the first file
    // instead of leaving an extra phantom tab behind.
    closeFile();
  }
  for (const path of initialUrls) await host.fileOps.openFile(path);
  // The first command-line file is the primary document: show its tab once
  // everything (restored tabs included) has opened.
  const primary = initialUrls[0] ? findTabByPath(initialUrls[0]) : undefined;
  if (primary) await host.fileOps.activateTab(primary);
  if (missing.length > 0) {
    // Files the app was asked to open but could not find. Reported as one
    // list; the rest of the startup goes through regardless.
    reportMissingFiles(missing);
  }

  // Bring back the windows that were open at the last exit — main owns
  // this. Each doc-N window restores its own session on mount (the
  // restore above is per-window) and its geometry comes from
  // `window_geometry`; the sessions of explicitly closed windows were
  // dropped at close time, so only live ones come back.
  if (isMainWindow) {
    for (const label of Object.keys(settingsState.windowSessions)) {
      if (label === host.label || label === "print") continue;
      // Fire and resolve independently: one window failing to come up
      // must not block the others.
      void host.restoreWindow(label);
    }
  }
}
