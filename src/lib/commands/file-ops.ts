import { invoke } from "@tauri-apps/api/core";
import {
  confirmOk,
  confirmOverwrite,
  confirmReload,
  confirmSaveDiscardCancel,
} from "$lib/stores/confirm.svelte";
import {
  checkExternalModification,
  fileState,
  getFileInfo,
  markCurrentFileDeleted,
  readFile,
  saveFile,
  saveFileAs,
  showOpenDialog,
  showSaveDialog,
} from "$lib/stores/file.svelte";
import {
  editorState,
  hasUnsavedChanges,
  markSaved,
  updateContent,
} from "$lib/stores/editor.svelte";
import { settingsState } from "$lib/stores/settings.svelte";
import {
  createTab,
  findTabByPath,
  insertTab,
  loadTab,
  neighborOf,
  parkActive,
  removeTab,
  tabById,
  tabDirty,
  tabPath,
  tabsState,
  type DocTab,
} from "$lib/stores/tabs.svelte";
import { toast } from "$lib/stores/toast.svelte";
import { MSG } from "$lib/constants/messages";
import { tabLabels, UNTITLED } from "$lib/utils/tab-labels";
import {
  captureEditorAnchor,
  captureViewerAnchor,
  restoreEditorAnchor,
  type ViewportAnchor,
} from "$lib/utils/zoom-scroll-anchor";
import { currentWindowLabel } from "$lib/utils/window-label";
import type { ViewMode } from "$lib/types";
import type Editor from "$lib/components/Editor/Editor.svelte";
import type Viewer from "$lib/components/Viewer/Viewer.svelte";

/**
 * The document/tab session actions: open, save, reload, tab switching and
 * closing, the unsaved-changes gates, and the external-change check. The
 * page supplies the live pane handles and the scroll-sync gate through
 * {@link FileOpsHost}; everything else is store state.
 */
export interface FileOpsHost {
  /** The live editor pane (mounted component), if any. */
  getEditor(): Editor | undefined;
  /** The live viewer pane (mounted component), if any. */
  getViewer(): Viewer | undefined;
  /** The viewer's root element (viewport-anchor capture). */
  getViewerElement(): HTMLDivElement | undefined;
  /** The active view mode: new tabs start from it; anchor capture branches on it. */
  viewMode(): ViewMode;
  /** The scroll-sync driver (its pause/resume brackets pane repopulation). */
  scrollSync(): { pause(): void; resume(): void } | undefined;
}

export function createFileOps(host: FileOpsHost) {
  let isCheckingExternalChanges = false;
  let isSaving = false;
  let scrollPauseGen = 0;

  /** Pause scroll-sync across a tab switch or mode change; the generation
   *  guard keeps a stale resume from un-pausing a later pause. */
  function pauseScrollSync(): number {
    const gen = ++scrollPauseGen;
    host.scrollSync()?.pause();
    return gen;
  }

  /** Resume once the deferred restore writes have settled (two frames). */
  function resumeScrollSync(gen: number): void {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (gen === scrollPauseGen) host.scrollSync()?.resume();
      }),
    );
  }

  /**
   * The document position at the viewport middle of whichever pane is
   * showing (see utils/zoom-scroll-anchor.ts). Shared by tab parking and
   * view-mode switches: both panes are restored from one anchor, so they
   * come back mutually consistent and scroll-sync resumes cleanly. Null
   * when nothing measurable is mounted.
   */
  function captureViewportAnchor(): ViewportAnchor | null {
    const viewerElement = host.getViewerElement();
    if (host.viewMode() !== "viewer") {
      return (
        captureEditorAnchor(host.getEditor()?.getEditorView()) ??
        captureViewerAnchor(viewerElement)
      );
    }
    return captureViewerAnchor(viewerElement);
  }

  /**
   * Tell the backend which tabs this window shows (the window registry), so
   * files opened from the OS land in the window that already has them, and
   * the tab menu can name the other windows. Best-effort: a failed report
   * only degrades routing.
   */
  function reportTabs() {
    const paths = tabsState.tabs
      .map(tabPath)
      .filter((p): p is string => p !== null);
    const active = tabsState.tabs.find((t) => t.id === tabsState.activeId);
    void invoke("report_tabs", {
      // Outside Tauri there is one window and "main" is the truth; a wrong
      // entry here only degrades routing, which is best-effort anyway.
      label: currentWindowLabel() ?? "main",
      title: active ? docName(active) : UNTITLED,
      paths,
    }).catch(() => {});
  }

  /**
   * The display name for `tab`, identical to its tab-bar label: the file
   * name extended with enough path segments to tell same-named files apart
   * ("a/readme.md" vs "b/readme.md"); "Untitled" for unsaved documents.
   */
  function docName(tab: DocTab): string {
    const tabs = tabsState.tabs;
    return tabLabels(tabs.map(tabPath))[tabs.indexOf(tab)] ?? UNTITLED;
  }

  /**
   * The unsaved-changes gate shared by New, Open and Exit: confirm, and on
   * "save" run the save and honour its outcome. Returns false when the user
   * cancelled or the save failed — the caller must not proceed. `name`
   * titles the dialog with the document it concerns.
   */
  async function confirmUnsavedChanges(
    message: string,
    name?: string,
  ): Promise<boolean> {
    if (!hasUnsavedChanges()) return true;
    const choice = await confirmSaveDiscardCancel(message, "warning", name);
    if (choice !== "save" && choice !== "discard") return false;
    return choice !== "save" || (await handleSave());
  }

  /**
   * Repopulate the editor from disk content. Scroll-sync is paused for the
   * duration: the editor's scroll restore is deferred to a rAF (see
   * Editor.setContent) and on WebView2 the editor's scrollTop is briefly
   * clamped to 0 in the meantime, which would otherwise propagate to the
   * viewer and overwrite the viewer's own anchor-based restore.
   */
  async function applyDiskContent(
    content: string,
    opts: { waitForRender?: boolean } = {},
  ): Promise<void> {
    host.scrollSync()?.pause();
    try {
      updateContent(content);
      host.getEditor()?.setContent(content);
      if (opts.waitForRender) {
        await host.getViewer()?.forceRender();
      }
    } finally {
      host.scrollSync()?.resume();
    }
    markSaved();
  }

  /**
   * Load a file into the editor and viewer. Returns false when the file
   * could not be read, in which case the previous document is left as-is.
   */
  async function loadContentIntoEditor(path: string): Promise<boolean> {
    fileState.isLoadingContent = true;
    host.getViewer()?.resetRenderState();
    try {
      const content = await readFile(path);
      if (content === null) return false;
      updateContent(content);
      host.getEditor()?.swapState(content);
      host.getViewer()?.scrollToTop();
      markSaved();
      await host.getViewer()?.waitForRender();
      return true;
    } finally {
      // Always clear the flag: a read that throws would otherwise leave the
      // loading overlay up forever.
      fileState.isLoadingContent = false;
    }
  }

  async function handleNew() {
    if (fileState.isLoading) return;
    await newTab();
  }

  /**
   * Switch to `tab`: park the live document in the active tab and load
   * `tab` into the live stores (see stores/tabs.svelte.ts). A tab restored
   * from settings reads its file on first activation. The scroll position
   * is parked and restored per tab (session-only): each tab remembers the
   * document anchor it was left at and both panes are positioned from it.
   */
  async function activateTab(tab: DocTab) {
    // While a file loads, it must land in the tab that requested it.
    if (tab.id === tabsState.activeId || fileState.isLoadingContent) return;
    // Capture while the outgoing document is still on screen — the editor
    // installs the incoming document in swapState below.
    const anchor = captureViewportAnchor();
    const gen = pauseScrollSync();
    try {
      parkActive(
        host.viewMode(),
        host
          .getEditor()
          ?.swapState(
            tab.content,
            tab.cm,
            tab.anchor ? { centerCursor: false } : undefined,
          ),
        anchor,
      );
      loadTab(tab);
      host.getViewer()?.resetRenderState();
      const tabAnchor = tab.anchor;
      if (tabAnchor) {
        // Return to the remembered position instead of the top. Only the
        // panes this tab shows take part: a hidden pane is stale by
        // definition and is repositioned from its sibling when shown.
        const restores: Promise<unknown>[] = [];
        if (tab.viewMode !== "viewer") {
          restores.push(
            restoreEditorAnchor(host.getEditor()?.getEditorView(), tabAnchor),
          );
        }
        if (tab.viewMode !== "editor") {
          restores.push(
            (async () => {
              await host.getViewer()?.ensureRendered();
              void host.getViewer()?.restoreViewportAnchor(tabAnchor);
            })(),
          );
        }
        await Promise.all(restores);
      } else {
        host.getViewer()?.scrollToTop();
      }
    } finally {
      resumeScrollSync(gen);
    }
    if (tab.pending && tab.file.currentFile) {
      tab.pending = false;
      if (!(await loadContentIntoEditor(tab.file.currentFile))) {
        await closeTab(tab.id);
      }
    } else {
      void checkActiveFileOnDisk();
    }
  }

  async function newTab() {
    await activateTab(
      insertTab(createTab(host.viewMode(), settingsState.splitRatio)),
    );
  }

  /**
   * Close a tab, confirming unsaved changes. The last tab is replaced by an
   * empty one. Resolves false only when the user cancelled and the tab is
   * still open (true = closed or already gone) — batch closes abort on false.
   * `skipUnsavedPrompt` is for transfers: the document moved (buffer
   * included) and there is nothing left to lose.
   */
  async function closeTab(
    id: number,
    opts?: { skipUnsavedPrompt?: boolean },
  ): Promise<boolean> {
    const tab = tabById(id);
    if (!tab) return true;
    if (!opts?.skipUnsavedPrompt && tabDirty(tab)) {
      await activateTab(tab);
      if (!(await confirmUnsavedChanges(MSG.closeTabUnsaved, docName(tab))))
        return false;
    }
    if (tabsState.tabs.length === 1) {
      await newTab();
    } else if (id === tabsState.activeId) {
      const isLast = tabsState.tabs.at(-1)?.id === id;
      await activateTab(neighborOf(id, isLast ? -1 : 1));
    }
    removeTab(id);
    return true;
  }

  /**
   * Close every tab except `id` (context menu: Close Other Tabs). Each
   * unsaved tab prompts as usual; Cancel aborts the rest of the batch and
   * the remaining tabs stay open.
   */
  async function closeOthers(id: number) {
    for (const t of [...tabsState.tabs]) {
      if (t.id === id) continue;
      if (!(await closeTab(t.id))) break;
    }
  }

  /** Close the tabs right of `id` in visible order (same prompt rules). */
  async function closeToRight(id: number) {
    const ids = tabsState.tabs.map((t) => t.id);
    for (const other of ids.slice(ids.indexOf(id) + 1)) {
      if (!(await closeTab(other))) break;
    }
  }

  /**
   * Open files in tabs. With `path` given it is opened directly; otherwise
   * the picker runs first. An already open file is switched to; an
   * untouched Untitled tab is reused.
   *
   * Not safe to bind to a button: a DOM handler is called with its event as
   * the first argument, which would be taken for a path and handed to
   * `read_file`. Use {@link handleOpen} for that.
   */
  async function openFile(path?: string) {
    const targets = path ? [path] : await showOpenDialog();
    for (const target of targets ?? []) {
      const existing = findTabByPath(target);
      if (existing) {
        await activateTab(existing);
        continue;
      }
      const created = !!fileState.currentFile || hasUnsavedChanges();
      if (created) await newTab();
      if (!(await loadContentIntoEditor(target)) && created) {
        await closeTab(tabsState.activeId);
      }
    }
  }

  /**
   * Open handler for the toolbar and command palette. Deliberately
   * zero-argument: `onclick={onOpen}` passes a MouseEvent, which `openFile`
   * would read as a path.
   */
  async function handleOpen() {
    await openFile();
  }

  /** Returns true when the document was saved (or nothing needed saving), false on cancel/failure. */
  async function handleSave(): Promise<boolean> {
    if (
      fileState.currentFile &&
      !fileState.forceSaveAs &&
      !hasUnsavedChanges() &&
      fileState.changeStatus === "unchanged"
    ) {
      return true;
    }

    if (!fileState.currentFile || fileState.forceSaveAs) {
      isSaving = true;
      try {
        const path = await saveFileAs(editorState.content);
        if (path) {
          markSaved();
          return true;
        }
        return false;
      } finally {
        isSaving = false;
      }
    }

    const status = await checkExternalModification();
    if (status === "deleted") {
      await confirmOk(MSG.externalDeleted, "warning");
      return false;
    }
    if (status === "modified") {
      const overwrite = await confirmOverwrite(MSG.externalOverwrite);
      if (!overwrite) {
        return false;
      }
    }

    isSaving = true;
    try {
      const success = await saveFile(
        fileState.currentFile,
        editorState.content,
      );
      if (success) {
        markSaved();
        return true;
      }
      return false;
    } finally {
      isSaving = false;
    }
  }

  async function handleSaveAs() {
    const path = await showSaveDialog();
    if (!path) return;

    const info = await getFileInfo(path);
    if (info && info.exists) {
      if (info.readonly) {
        toast.error(
          MSG.readOnlySaveFailed,
          "This file is read-only. Choose a different location.",
        );
        return;
      }
      if (path === fileState.currentFile) {
        const status = await checkExternalModification();
        if (status === "deleted") {
          // explicit recreate at the dead path; proceed
        } else if (status === "modified") {
          const overwrite = await confirmOverwrite(MSG.saveAsOverwrite);
          if (!overwrite) {
            return;
          }
        }
      }
    }

    isSaving = true;
    try {
      const success = await saveFile(path, editorState.content);
      if (success) {
        markSaved();
      }
    } finally {
      isSaving = false;
    }
  }

  async function handleReload() {
    if (!fileState.currentFile || fileState.isLoading) return;

    const status = await checkExternalModification();
    if (status === "deleted") {
      await confirmOk(MSG.externalDeleted, "warning");
      return;
    }

    if (hasUnsavedChanges()) {
      const reload = await confirmReload(MSG.reloadUnsaved, true);
      if (!reload) return;
    }

    const content = await readFile(fileState.currentFile);
    if (content !== null) {
      await applyDiskContent(content, { waitForRender: true });
    }
  }

  /**
   * Unsaved-changes gate for every tab in this window, in tab order.
   * Returns false when the user cancelled.
   */
  async function confirmAllUnsaved(message: string): Promise<boolean> {
    for (const tab of [...tabsState.tabs]) {
      if (!tabDirty(tab)) continue;
      await activateTab(tab);
      if (!(await confirmUnsavedChanges(message, docName(tab)))) return false;
    }
    return true;
  }

  /** Check the active file on disk (window focus, tab switch): offer reload or flag deletion. */
  async function checkActiveFileOnDisk() {
    if (!fileState.currentFile || isCheckingExternalChanges || isSaving) return;
    isCheckingExternalChanges = true;
    try {
      const path = fileState.currentFile;
      const previousStatus = fileState.changeStatus;
      const status = await checkExternalModification();
      // The active tab may have changed while the check was in flight; the
      // verdict was discarded then and the new file gets its own check.
      if (fileState.currentFile !== path) return;
      if (status === "modified") {
        if (previousStatus === "modified") return;
        const message = hasUnsavedChanges()
          ? MSG.externalModifiedDirty
          : MSG.externalModifiedClean;
        const reload = await confirmReload(message, hasUnsavedChanges());
        if (reload && fileState.currentFile === path) {
          const content = await readFile(path);
          if (content !== null) {
            await applyDiskContent(content);
          }
        }
      } else if (status === "deleted") {
        if (previousStatus === "deleted") return;
        markCurrentFileDeleted();
        await confirmOk(MSG.externalDeleted, "warning");
      }
    } finally {
      isCheckingExternalChanges = false;
    }
  }

  return {
    activateTab,
    applyDiskContent,
    captureViewportAnchor,
    checkActiveFileOnDisk,
    closeOthers,
    closeTab,
    closeToRight,
    confirmAllUnsaved,
    confirmUnsavedChanges,
    docName,
    handleNew,
    handleOpen,
    handleReload,
    handleSave,
    handleSaveAs,
    loadContentIntoEditor,
    newTab,
    openFile,
    pauseScrollSync,
    reportTabs,
    resumeScrollSync,
  };
}
