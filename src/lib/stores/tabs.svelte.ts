import type { EditorState as CmState } from "@codemirror/state";
import type { ViewMode } from "$lib/types";
import {
  editorState,
  getSavedContent,
  hasUnsavedChanges,
  markSaved,
  updateWordCount,
} from "$lib/stores/editor.svelte";
import { fileState } from "$lib/stores/file.svelte";
import { samePath } from "$lib/utils/path";
import type { ViewportAnchor } from "$lib/utils/zoom-scroll-anchor";
import {
  settingsState,
  updateLastOpenedFile,
} from "$lib/stores/settings.svelte";

/**
 * Document tabs. The ACTIVE tab lives in the global stores (`editorState`,
 * `fileState`, `settingsState.splitRatio`, the page's `viewMode`), so all
 * existing single-document code keeps working unchanged; inactive tabs are
 * parked snapshots. Switching = `parkActive()` + `loadTab()`. A tab's fields
 * (except `id`) are therefore only meaningful while it is inactive — read the
 * active tab's path/dirty state through `tabPath()` / `tabDirty()`.
 * Tab order is simply the array order (see `moveTab`); reordering never
 * touches which tab is active.
 */

const FILE_KEYS = [
  "currentFile",
  "currentFileMtime",
  "currentFileSize",
  "changeStatus",
  "externallyModified",
  "isReadOnly",
  "forceSaveAs",
] as const;
type FileSnapshot = Pick<typeof fileState, (typeof FILE_KEYS)[number]>;

export interface DocTab {
  id: number;
  content: string;
  /** Saved baseline (`savedContent`) at parking time. */
  saved: string;
  viewMode: ViewMode;
  splitRatio: number;
  file: FileSnapshot;
  /** CodeMirror state (undo history, selection); absent → fresh state. */
  cm?: CmState;
  /**
   * Scroll position at parking time (the source line at the viewport
   * middle — see utils/zoom-scroll-anchor.ts). Session-only: nothing is
   * persisted across restarts. Absent/null → fall back to top on return.
   */
  anchor?: ViewportAnchor | null;
  /** Restored from settings; the file is read on first activation. */
  pending?: boolean;
}

export const tabsState = $state({ tabs: [] as DocTab[], activeId: -1 });

/**
 * A tab on its way to another window ("Move/Copy to Window"). The snapshot
 * carries the live document — unsaved buffer included — so a moved tab
 * never loses work. A `pending` tab (restored but not yet read) is the one
 * exception: its `content` is NOT the document, and the target reads the
 * file on first activation — the same lazy-restore rule as at startup —
 * so a transfer can never fake or lose file content.
 */
export interface TabTransfer {
  path: string | null;
  content: string;
  /** Saved baseline (`savedContent`) of the document. */
  saved: string;
  viewMode: ViewMode;
  splitRatio: number;
  file: FileSnapshot;
  /** True when `content`/`saved` are placeholders; see above. */
  pending: boolean;
}

/** Snapshot `tab` for a transfer. The active tab's state lives in the
 *  global stores, so the page passes its `viewMode` in for that case. */
export function snapshotTab(tab: DocTab, viewMode: ViewMode): TabTransfer {
  if (tab.id === tabsState.activeId) {
    const file = {} as FileSnapshot;
    for (const k of FILE_KEYS)
      (file as Record<string, unknown>)[k] = fileState[k];
    return {
      path: fileState.currentFile,
      content: editorState.content,
      saved: getSavedContent(),
      viewMode,
      splitRatio: settingsState.splitRatio,
      file,
      pending: false,
    };
  }
  return {
    path: tab.file.currentFile,
    content: tab.content,
    saved: tab.saved,
    viewMode: tab.viewMode,
    splitRatio: tab.splitRatio,
    file: { ...tab.file },
    pending: !!tab.pending,
  };
}

/** Insert a received transfer as a new (inactive) tab. */
export function insertTransferTab(transfer: TabTransfer): DocTab {
  const tab = createTab(
    transfer.viewMode,
    transfer.splitRatio,
    transfer.path,
    transfer.pending,
  );
  tab.content = transfer.content;
  tab.saved = transfer.saved;
  tab.file = { ...transfer.file };
  return insertTab(tab);
}

let nextId = 0;

export function createTab(
  viewMode: ViewMode,
  splitRatio: number,
  path: string | null = null,
  pending = false,
): DocTab {
  return {
    id: nextId++,
    content: "",
    saved: "",
    viewMode,
    splitRatio,
    pending,
    file: {
      currentFile: path,
      currentFileMtime: null,
      currentFileSize: null,
      changeStatus: "unchanged",
      externallyModified: false,
      isReadOnly: null,
      forceSaveAs: false,
    },
  };
}

/** Insert right after the active tab. Returns the stored (reactive) tab. */
export function insertTab(tab: DocTab): DocTab {
  const at = tabsState.tabs.findIndex((t) => t.id === tabsState.activeId);
  tabsState.tabs.splice(at + 1 || tabsState.tabs.length, 0, tab);
  return tabById(tab.id);
}

export function tabById(id: number): DocTab {
  return tabsState.tabs.find((t) => t.id === id)!;
}

function activeTab(): DocTab {
  return tabById(tabsState.activeId);
}

/**
 * The active tab's view mode — the runtime source of truth. The persisted
 * `settingsState.viewMode` is only the default new tabs start from; it must
 * not be read back as "the current mode" (it drifts on every tab switch).
 */
export function activeViewMode(): ViewMode {
  const tab = tabsState.tabs.find((t) => t.id === tabsState.activeId);
  return tab?.viewMode ?? settingsState.viewMode;
}

/** Set the active tab's view mode. */
export function setActiveViewMode(mode: ViewMode): void {
  const tab = tabsState.tabs.find((t) => t.id === tabsState.activeId);
  if (tab) tab.viewMode = mode;
}

const isActive = (tab: DocTab) => tab.id === tabsState.activeId;

export function tabPath(tab: DocTab): string | null {
  return isActive(tab) ? fileState.currentFile : tab.file.currentFile;
}

export function tabDirty(tab: DocTab): boolean {
  return isActive(tab) ? hasUnsavedChanges() : tab.content !== tab.saved;
}

export function findTabByPath(path: string): DocTab | undefined {
  // samePath, not ===: a link-clicked path arrives with forward slashes
  // (`C:/Users/...`) while the tab may hold the dialog's backslash spelling
  // (`C:\Users\...`) — same file, different string.
  return tabsState.tabs.find((t) => {
    const p = tabPath(t);
    return p !== null && samePath(p, path);
  });
}

/** The tab `step` positions from `id`, wrapping around. */
export function neighborOf(id: number, step: 1 | -1): DocTab {
  const { tabs } = tabsState;
  const i = tabs.findIndex((t) => t.id === id);
  return tabs[(i + step + tabs.length) % tabs.length];
}

/**
 * Move the tab `id` to index `toIndex` (clamped). Purely an ordering change —
 * `activeId` is id-based, so nothing is parked or loaded and the active
 * document is untouched. `toIndex` is the final index in the array (the same
 * as the insertion index among the other tabs). Same-index moves are no-ops;
 * an unknown id is ignored. Returns the resulting index, or -1 if not found.
 */
export function moveTab(id: number, toIndex: number): number {
  const { tabs } = tabsState;
  const from = tabs.findIndex((t) => t.id === id);
  if (from < 0) return -1;
  const to = Math.max(0, Math.min(tabs.length - 1, toIndex));
  if (to === from) return to;
  tabs.splice(to, 0, ...tabs.splice(from, 1));
  return to;
}

/** Move the tab `id` by `step` positions, clamped at the ends (no wrap). */
export function moveTabBy(id: number, step: 1 | -1): void {
  const from = tabsState.tabs.findIndex((t) => t.id === id);
  if (from < 0) return;
  moveTab(id, from + step);
}

export function removeTab(id: number): void {
  tabsState.tabs = tabsState.tabs.filter((t) => t.id !== id);
}

/** Copy the live stores into the active tab. */
export function parkActive(
  viewMode: ViewMode,
  cm?: CmState,
  anchor?: ViewportAnchor | null,
): void {
  const tab = activeTab();
  tab.content = editorState.content;
  tab.saved = getSavedContent();
  tab.viewMode = viewMode;
  tab.splitRatio = settingsState.splitRatio;
  tab.cm = cm;
  tab.anchor = anchor ?? null;
  for (const k of FILE_KEYS)
    (tab.file as Record<string, unknown>)[k] = fileState[k];
}

/** Make `tab` active and copy it into the live stores (except `viewMode`). */
export function loadTab(tab: DocTab): void {
  tabsState.activeId = tab.id;
  Object.assign(fileState, tab.file);
  editorState.content = tab.content;
  updateWordCount(tab.content);
  markSaved(tab.saved);
  settingsState.splitRatio = tab.splitRatio;
  updateLastOpenedFile(tab.file.currentFile);
}
