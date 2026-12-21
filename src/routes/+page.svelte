<script lang="ts">
  import type { PersistedTab, ViewMode } from "$lib/types";
  import AppLayout from "$lib/components/Layout/AppLayout.svelte";
  import TabBar from "$lib/components/Layout/TabBar.svelte";
  import Editor from "$lib/components/Editor/Editor.svelte";
  import EditorToolbar from "$lib/components/Editor/EditorToolbar.svelte";
  import Viewer from "$lib/components/Viewer/Viewer.svelte";
  import ViewerToolbar from "$lib/components/Viewer/ViewerToolbar.svelte";
  import AboutDialog from "$lib/components/About/AboutDialog.svelte";
  import CommandPalette from "$lib/components/CommandPalette/CommandPalette.svelte";
  import FindBar from "$lib/components/Search/FindBar.svelte";
  import ConfirmDialog from "$lib/components/ConfirmDialog.svelte";
  import WarningDialog from "$lib/components/WarningDialog.svelte";
  import ExportConfirmDialog from "$lib/components/ExportConfirmDialog.svelte";
  import Toaster from "$lib/components/Toaster.svelte";
  import ExportOverlay from "$lib/components/ExportOverlay.svelte";
  import SkipLink from "$lib/components/SkipLink.svelte";
  import {
    editorState,
    markSaved,
    hasUnsavedChanges,
    updateWordCount,
    DEFAULT_CONTENT,
  } from "$lib/stores/editor.svelte";
  import {
    fileState,
    closeFile,
    showOpenDialog,
    saveFile,
    saveFileAs,
    showSaveDialog,
    readFile,
    getFileName,
    getFileInfo,
    checkExternalModification,
    markCurrentFileDeleted,
  } from "$lib/stores/file.svelte";
  import {
    settingsState,
    updateViewMode,
    updateSetting,
    flushSettings,
    dropWindowSession,
  } from "$lib/stores/settings.svelte";
  import {
    tabsState,
    createTab,
    insertTab,
    tabById,
    tabPath,
    tabDirty,
    findTabByPath,
    neighborOf,
    moveTabBy,
    removeTab,
    parkActive,
    loadTab,
    snapshotTab,
    insertTransferTab,
    type DocTab,
    type TabTransfer,
  } from "$lib/stores/tabs.svelte";
  import {
    zoomIn,
    zoomOut,
    resetZoom,
    withNominalZoom,
    handleZoomWheel,
    registerZoomScrollAnchor,
  } from "$lib/stores/zoom.svelte";
  import {
    captureEditorAnchor,
    captureViewerAnchor,
    createEditorScrollAnchor,
    createViewerScrollAnchor,
    restoreEditorAnchor,
    type ViewportAnchor,
  } from "$lib/utils/zoom-scroll-anchor";
  import { viewerState } from "$lib/stores/viewer.svelte";
  import {
    confirmSaveDiscardCancel,
    confirmOverwrite,
    confirmReload,
    confirmOk,
  } from "$lib/stores/confirm.svelte";
  import { tabLabels, UNTITLED } from "$lib/utils/tab-labels";
  import {
    recordWarningEvent,
    warningsLogState,
  } from "$lib/stores/warnings-log.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import {
    startExporting,
    stopExporting,
    exportingState,
  } from "$lib/stores/exporting.svelte";
  import { MSG } from "$lib/constants/messages";
  import { invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow, Window } from "@tauri-apps/api/window";
  import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
  import { listen, emit, emitTo } from "@tauri-apps/api/event";
  import { createScrollSync } from "$lib/utils/scroll-sync";
  import { onMount, onDestroy, tick } from "svelte";
  import { renderMarkdown } from "$lib/utils/markdown";
import {
  registerCommands,
  handleGlobalKeydown as registryHandleGlobalKeydown,
} from "$lib/commands/registry.svelte";
import { buildPageCommands } from "$lib/commands/page-commands";
import { redo, undo } from "@codemirror/commands";
import {
  closeFind,
  findNext,
  findPrev,
  findState,
  toggleReplace,
  getFindProjection,
  getFindSource,
  openFind,
  registerFindExecutor,
  startFindWatcher,
} from "$lib/stores/find.svelte";
import {
  paintViewerFind,
  revealViewerFind,
} from "$lib/utils/viewer-find";
import { createFindReveal } from "$lib/utils/find-reveal";
import type { FindMatch } from "$lib/utils/find-matches";
  import {
    runExporter,
    ensureExporters,
    getExporter,
    listExporters,
  } from "$lib/export/registry.svelte";
  import {
    PRINT_FRONTMATTER_OPTION_ID,
    PRINT_STYLE_OPTION_ID,
    PRINT_HEADER_FOOTER_OPTION_ID,
  } from "$lib/export/option-ids";
  import { OPTION_SETTING } from "$lib/export/option-settings";
  import { DEFAULT_PDF_STYLE } from "$lib/export/output-style";
  import { DEFAULT_PDF_HEADER_FOOTER } from "$lib/export/header-footer";
  import { isDarkColor, resolveViewerPageFill } from "$lib/utils/color";
  import { getThemeLabel } from "$lib/utils/themes";
  import { showExportConfirmDialog } from "$lib/stores/export-confirm-dialog.svelte";
  import { exportConfirmState } from "$lib/stores/export-confirm-dialog.svelte";
  import { confirmState } from "$lib/stores/confirm.svelte";
  import { warningDialogState } from "$lib/stores/warning-dialog.svelte";
  import { checkForUpdates, updaterState, initUpdaterEnabled } from "$lib/stores/update.svelte";

  let viewMode = $state<ViewMode>(settingsState.viewMode);
  // The first tab stands for the live (still empty) document; onMount
  // restores the tabs saved at the last exit.
  tabsState.tabs = [createTab(settingsState.viewMode, settingsState.splitRatio)];
  tabsState.activeId = tabsState.tabs[0].id;
  const savedTabs = settingsState.openTabs;
  const savedActiveTab = settingsState.activeTab;
  let editorComponent = $state<Editor | undefined>(undefined);
  let viewerComponent = $state<Viewer | undefined>(undefined);
  let fileName = $derived(
    fileState.currentFile ? getFileName(fileState.currentFile) : "Untitled",
  );
  let scrollSync: ReturnType<typeof createScrollSync> | undefined;
  let viewerElement: HTMLDivElement | undefined;
  let showAbout = $state(false);
  let showCommandPalette = $state(false);
  let unlistenCloseRequested: (() => void) | undefined;
  let unlistenFocusChanged: (() => void) | undefined;
  let unlistenOpenFile: (() => void) | undefined;
  let unlistenActivateTab: (() => void) | undefined;
  let unlistenMissingFiles: (() => void) | undefined;
  let unregisterZoomAnchor: (() => void) | undefined;
  let isCheckingExternalChanges = false;
  let isSaving = false;

  /** This window's label ("main", or "doc-N" for a moved/copied tab). */
  const windowLabel = (function currentWindowLabel(): string {
    try {
      return getCurrentWindow().label || "main";
    } catch {
      // Outside Tauri (tests, `npm run dev` in a plain browser).
      return "main";
    }
  })();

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
      label: windowLabel,
      title: active ? docName(active) : UNTITLED,
      paths,
    }).catch(() => {});
  }

  // ── Tab transfers between windows (Move/Copy to Window) ──────────────────
  // A transfer carries the live document — unsaved buffer included. The
  // target acknowledges once the tab is in; only then does a *move* drop
  // the source tab, so a dirty buffer is never lost to a dead window.

  /** A tab transfer event payload (see stores/tabs.svelte.ts). */
  interface TransferPayload extends TabTransfer {
    /** Unique id, echoed back in the target's `transfer-ack`. */
    id: string;
    /** Sender's window label (where the ack goes). */
    from: string;
    /** Addressee's window label — nobody else may act on this transfer. */
    to: string;
  }

  /** Ack for a transfer: `accepted` false means the target kept its own
   *  copy of the document and the sender must keep its tab. */
  interface TransferAck {
    id: string;
    accepted: boolean;
  }

  /** "window-ready" resolvers for windows this window is creating. */
  const windowReadyWaiters = new Map<string, () => void>();
  let unlistenTransferTab: (() => void) | undefined;
  let unlistenWindowReady: (() => void) | undefined;
  let unlistenQuitRequest: (() => void) | undefined;

  /** True when any window other than this one is open. */
  async function otherWindowsExist(): Promise<boolean> {
    try {
      const all = await Window.getAll();
      return all.some((w) => w.label !== windowLabel);
    } catch {
      return false;
    }
  }

  /** Next free document-window label "doc-<n>": never one that is open or
   *  persisted in a session (so a relaunch restores it under the same name). */
  async function nextWindowLabel(): Promise<string> {
    const used = new Set(Object.keys(settingsState.windowSessions));
    for (const w of await Window.getAll().catch(() => [])) used.add(w.label);
    let n = 1;
    while (used.has(`doc-${n}`)) n++;
    return `doc-${n}`;
  }

  /**
   * Create the document window `label` (geometry from `window_geometry`
   * when the label has been seen before) and resolve once its frontend
   * reports ready to receive a transfer.
   */
  async function createDocWindow(label: string): Promise<void> {
    const geometry = await invoke<{
      x: number;
      y: number;
      width: number;
      height: number;
      maximized: boolean;
    } | null>("window_geometry", { label }).catch(() => null);

    const ready = new Promise<void>((resolve) => {
      windowReadyWaiters.set(label, () => {
        windowReadyWaiters.delete(label);
        resolve();
      });
      // A window whose frontend never comes up must not wedge the flow —
      // the transfer that follows reports its own failure.
      setTimeout(() => {
        if (windowReadyWaiters.delete(label)) resolve();
      }, 5000);
    });

    const win = new WebviewWindow(label, {
      url: "/",
      title: "Markdown Viewditor",
      ...(geometry
        ? {
            x: Math.round(geometry.x),
            y: Math.round(geometry.y),
            width: Math.round(geometry.width),
            height: Math.round(geometry.height),
          }
        : {}),
    });
    // Surface a failed creation early instead of waiting out the timeout.
    win.once("tauri://error", () => {
      // Let the flow continue; the transfer that follows reports its own
      // failure to the user.
      windowReadyWaiters.get(label)?.();
    });
    await ready;
    if (geometry?.maximized) {
      void WebviewWindow.getByLabel(label)
        .then((w) => w?.maximize().catch(() => {}))
        .catch(() => {});
    }
  }

  /** Deliver a transfer to window `dest` and wait for its ack. Resolves
   *  whether the target accepted the document (see {@link TransferAck}). */
  async function sendTransfer(
    dest: string,
    transfer: TransferPayload,
  ): Promise<boolean> {
    let unlisten: (() => void) | undefined;
    try {
      return await new Promise<boolean>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`window ${dest} did not respond`)),
          3000,
        );
        void listen<TransferAck>(
          "transfer-ack",
          (event) => {
            if (event.payload.id !== transfer.id) return;
            clearTimeout(timer);
            resolve(event.payload.accepted);
          },
          // Scoped to this window: acks for other senders' transfers must
          // not reach this waiter at all.
          { target: windowLabel },
        )
          .then((un) => {
            unlisten = un;
            void emitTo(dest, "transfer-tab", transfer).catch((e) => {
              clearTimeout(timer);
              reject(e);
            });
          })
          .catch((e) => {
            clearTimeout(timer);
            reject(e);
          });
      });
    } finally {
      unlisten?.();
    }
  }

  /**
   * Move or copy the tab to another window: `target` is a window label, or
   * null for a fresh "New Window". The tab is dropped on a move only after
   * the target acknowledged the transfer.
   */
  async function transferTabToWindow(
    tabId: number,
    target: string | null,
    move: boolean,
  ) {
    if (!tabById(tabId)) return;
    try {
      let dest = target;
      if (!dest) {
        dest = await nextWindowLabel();
        await createDocWindow(dest);
      }
      if (!tabById(tabId)) return; // closed while the window was opening
      // Snapshot at send time so the transfer carries the document as it
      // is now — creating a window can take a moment.
      const transfer: TransferPayload = {
        id: `${windowLabel}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        from: windowLabel,
        to: dest,
        ...snapshotTab(tabById(tabId), viewMode),
      };
      const accepted = await sendTransfer(dest, transfer);
      if (!move) return;
      if (accepted) {
        await closeTab(tabId, { skipUnsavedPrompt: true });
      } else {
        toast.info(
          "Not moved",
          "That window already has this file open with unsaved changes — this tab stays here.",
        );
      }
    } catch (e) {
      toast.error(
        move ? "Failed to move the tab" : "Failed to copy the tab",
        String(e),
      );
    }
  }

  /**
   * A tab arrived from another window: show it here. Returns whether the
   * sender may drop its tab — the document is safe in this window.
   *
   * Per-window dedupe: a file already open here activates its existing
   * tab instead of stacking a duplicate. A transfer carrying unsaved
   * changes adopts them into that tab when it is clean and inactive; when
   * both sides hold unsaved changes (or the existing tab is live and
   * busy), the transfer is refused — work is never lost either way.
   */
  async function applyTransfer(transfer: TabTransfer): Promise<boolean> {
    const existing = transfer.path ? findTabByPath(transfer.path) : undefined;
    const transferDirty = transfer.content !== transfer.saved;
    if (existing) {
      const adopt =
        transferDirty &&
        !tabDirty(existing) &&
        existing.id !== tabsState.activeId;
      if (adopt) {
        existing.pending = false;
        existing.content = transfer.content;
        existing.saved = transfer.saved;
        existing.file = { ...transfer.file };
        existing.viewMode = transfer.viewMode;
        existing.splitRatio = transfer.splitRatio;
      }
      await activateTab(existing);
      focusThisWindow();
      return !transferDirty || adopt;
    }

    const first = tabsState.tabs[0];
    // A fresh window starts with one empty Untitled placeholder — the
    // transfer replaces it (same rule as the startup restore).
    const placeholder =
      tabsState.tabs.length === 1 && !tabPath(first) && !tabDirty(first);
    const tab = insertTransferTab(transfer);
    await activateTab(tab);
    if (placeholder && first.id !== tabsState.activeId) removeTab(first.id);
    focusThisWindow();
    return true;
  }

  /** Bring this window to the front (a courtesy after a transfer). */
  function focusThisWindow() {
    try {
      void getCurrentWindow().setFocus();
    } catch {
      // outside Tauri (tests, plain-browser dev)
    }
  }

  function handleFormat(format: string) {
    if (editorComponent) {
      editorComponent.insertFormatting(format);
    }
  }

  function handleFormatDocument() {
    if (editorComponent) {
      editorComponent.formatDocument();
    }
  }

  function handleFormatParagraph() {
    if (editorComponent) {
      editorComponent.formatParagraph();
    }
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
   * Load a file into the editor and viewer. Returns false when the file
   * could not be read, in which case the previous document is left as-is.
   */
  async function loadContentIntoEditor(path: string): Promise<boolean> {
    fileState.isLoadingContent = true;
    viewerComponent?.resetRenderState();
    try {
      const content = await readFile(path);
      if (content === null) return false;
      editorState.content = content;
      updateWordCount(content);
      editorComponent?.swapState(content);
      viewerComponent?.scrollToTop();
      markSaved();
      await viewerComponent?.waitForRender();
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
        viewMode,
        editorComponent?.swapState(
          tab.content,
          tab.cm,
          tab.anchor ? { centerCursor: false } : undefined,
        ),
        anchor,
      );
      loadTab(tab);
      viewMode = tab.viewMode;
      viewerComponent?.resetRenderState();
      const tabAnchor = tab.anchor;
      if (tabAnchor) {
        // Return to the remembered position instead of the top. Only the
        // panes this tab shows take part: a hidden pane is stale by
        // definition and is repositioned from its sibling when shown.
        const restores: Promise<unknown>[] = [];
        if (tab.viewMode !== "viewer") {
          restores.push(
            restoreEditorAnchor(editorComponent?.getEditorView(), tabAnchor),
          );
        }
        if (tab.viewMode !== "editor") {
          restores.push(
            (async () => {
              await viewerComponent?.ensureRendered();
              void viewerComponent?.restoreViewportAnchor(tabAnchor);
            })(),
          );
        }
        await Promise.all(restores);
      } else {
        viewerComponent?.scrollToTop();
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
    await activateTab(insertTab(createTab(viewMode, settingsState.splitRatio)));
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
      // Pause scroll-sync for the duration of the repopulation: the editor's
      // scroll restore is deferred to a rAF (see Editor.setContent) and on
      // WebView2 the editor's scrollTop is briefly clamped to 0 in the
      // meantime, which would otherwise propagate to the viewer and
      // overwrite the viewer's own anchor-based restore.
      scrollSync?.pause();
      try {
        editorState.content = content;
        updateWordCount(content);
        editorComponent?.setContent(content);
        await viewerComponent?.forceRender();
      } finally {
        scrollSync?.resume();
      }
      markSaved();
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

  /** Close this window (titlebar ✕, palette "Close Window"). Returns true
   *  if the window closed. */
  async function handleCloseWindow(): Promise<boolean> {
    if (!(await confirmAllUnsaved(MSG.closeWindowUnsaved))) return false;
    // A window explicitly closed while others remain must not be resurrected
    // at the next launch; the last window keeps its session — the "tabs come
    // back next time" behavior.
    if (await otherWindowsExist()) {
      await dropWindowSession();
    } else {
      await flushSettings();
    }
    try {
      await invoke("save_window_state");
    } catch {
      // best-effort; ignore persistence failures at exit
    }
    await invoke("force_close_window");
    return true;
  }

  // ── Quit All (Ctrl+Q): every open window is restored at the next start ──

  /** Quit gate request, addressed to one window (the initiator walks the
   *  windows one at a time so at most one dialog is open). */
  interface QuitRequest {
    id: string;
    from: string;
    to: string;
  }

  interface QuitResponse {
    id: string;
    ok: boolean;
  }

  /** Ask one window to run its unsaved gate. False = the user cancelled. */
  function requestQuitGate(label: string, id: string): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      let unlisten: (() => void) | undefined;
      const timer = setTimeout(() => {
        unlisten?.();
        reject(new Error(`window ${label} did not respond`));
      }, 5000);
      void listen<QuitResponse>(
        "quit-response",
        (event) => {
          if (event.payload.id !== id) return;
          clearTimeout(timer);
          unlisten?.();
          resolve(event.payload.ok);
        },
        { target: windowLabel },
      )
        .then((un) => {
          unlisten = un;
          void emitTo(label, "quit-request", {
            id,
            from: windowLabel,
            to: label,
          }).catch((e) => {
            clearTimeout(timer);
            unlisten?.();
            reject(e);
          });
        })
        .catch((e) => {
          clearTimeout(timer);
          reject(e);
        });
    });
  }

  /**
   * Quit All (Ctrl+Q, palette "Quit All"): the whole window set is kept
   * and restored at the next start. Unsaved changes are gated one window
   * at a time; a cancel anywhere aborts the quit and nothing closes.
   */
  async function handleQuitAll(): Promise<void> {
    try {
      if (!(await confirmAllUnsaved(MSG.exitUnsaved))) return;
      await flushSettings();
      const others = (await Window.getAll().catch(() => []))
        .map((w) => w.label)
        .filter((label) => label !== windowLabel && label !== "print");
      for (const label of others) {
        const id = `${windowLabel}-quit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        if (!(await requestQuitGate(label, id))) return;
      }
      await invoke("quit_app");
    } catch (e) {
      toast.error("Quit failed", String(e));
    }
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
            scrollSync?.pause();
            try {
              editorState.content = content;
              updateWordCount(content);
              editorComponent?.setContent(content);
            } finally {
              scrollSync?.resume();
            }
            markSaved();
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

  /**
   * Switch view mode. The panes stay mounted across switches (see the
   * template), so the editor keeps its undo history and the viewer its
   * rendered DOM. What does not survive is scroll position: `display: none`
   * resets it, and the hidden pane went stale while the other was being
   * scrolled. So the anchor of the visible pane is captured before the
   * switch and restored into any pane that becomes visible — which puts
   * editor and view back in sync immediately, not on the next scroll.
   */
  async function handleViewModeChange(mode: ViewMode) {
    if (mode === viewMode) return;
    const prev = viewMode;
    const editorShown = mode !== "viewer" && prev === "viewer";
    const viewerShown = mode !== "editor" && prev === "editor";
    if (!editorShown && !viewerShown) {
      // Nothing hidden becomes visible: both panes keep their positions.
      viewMode = mode;
      updateViewMode(mode);
      return;
    }
    const anchor = captureViewportAnchor();
    const gen = pauseScrollSync();
    try {
      viewMode = mode;
      updateViewMode(mode);
      // Let the show/hide take effect before measuring anything.
      await tick();
      if (editorShown) editorComponent?.getEditorView()?.requestMeasure();
      // The viewer may have deferred renders while hidden.
      if (viewerShown) await viewerComponent?.ensureRendered();
      if (editorShown) {
        await restoreEditorAnchor(editorComponent?.getEditorView(), anchor);
      }
      if (viewerShown) void viewerComponent?.restoreViewportAnchor(anchor);
    } finally {
      resumeScrollSync(gen);
    }
  }

  function cycleViewMode() {
    const next: ViewMode = viewMode === 'editor' ? 'split' : viewMode === 'split' ? 'viewer' : 'editor';
    void handleViewModeChange(next);
  }

  /**
   * Print: generate the document's typeset PDF and hand it to the system
   * print dialog (Linux: xdg-desktop-portal, macOS: NSPrintPanel, Windows:
   * the WebView2 print preview — see export/print-preview.ts), falling
   * back to the system's PDF viewer where no dialog can be shown. No save
   * dialog: the preview goes to a fixed cache path and is swept on exit.
   */
  let printInFlight = false;
  async function handlePrint() {
    // One print flow at a time: a second trigger (key repeat, double click)
    // while a dialog or the compile is up must not start a competing flow —
    // it would supersede the confirm dialog's pending request and wedge the
    // first flow. And one error surface for everything below: a print
    // failure must toast, never vanish (`void handlePrint()` and the toolbar
    // handler swallow rejections).
    if (printInFlight) return;
    printInFlight = true;
    try {
      await handlePrintBody();
    } catch (e) {
      console.error("Print failed:", e);
      reportFailure("Print", e);
      toast.error("Print failed", String(e));
    } finally {
      printInFlight = false;
    }
  }

  async function handlePrintBody() {
    // Bail out before any dialog in editor-only mode — there is nothing to
    // print, and the confirmation dialog's hint points at the Export as…
    // menu, which is only rendered alongside the viewer. Mirrors
    // handleExport's up-front guard. (The panes are always mounted, so the
    // presence of the viewer element says nothing about the view mode.)
    if (viewMode === "editor") {
      // Still loud, not silent: the keyboard shortcut and command palette
      // reach here in editor-only mode where there is nothing to print.
      toast.info("Nothing to print — switch to Split or View mode");
      return;
    }
    await viewerComponent?.waitForRender();
    const viewerContent = viewerComponent?.getViewerContentElement();

    // Render markdown to detect frontmatter for the option dialog.
    const { html, frontmatter, tokens } = await renderMarkdown(
      editorState.content,
      fileState.currentFile,
      { forExport: true },
    );

    const hasFrontmatter = frontmatter !== null;
    const pdfOptionGroups = [
      {
        id: "frontmatter",
        label: "Frontmatter",
        options: [
          {
            id: PRINT_FRONTMATTER_OPTION_ID,
            label: "Include frontmatter card",
            hint: "Show the frontmatter or skill card at the top of the exported document.",
            kind: "toggle" as const,
            value: true,
            disabledWhen: () => !hasFrontmatter,
          },
        ],
      },
      {
        id: "style",
        label: "Theme",
        options: [
          {
            id: PRINT_STYLE_OPTION_ID,
            label: "Theme",
            kind: "select" as const,
            value: DEFAULT_PDF_STYLE,
            choices: [
              { value: "theme", label: "Current theme" },
              { value: "neutral-dark", label: "Neutral when dark" },
              { value: "neutral-always", label: "Always neutral" },
            ],
          },
        ],
      },
      {
        id: "headerFooter",
        label: "Header & footer",
        options: [
          {
            id: PRINT_HEADER_FOOTER_OPTION_ID,
            label: "Header & footer",
            hint: "Printed page furniture: page numbers in the footer; the full variant adds the document title and date to the header.",
            kind: "select" as const,
            value: DEFAULT_PDF_HEADER_FOOTER,
            choices: [
              { value: "none", label: "None" },
              { value: "pages", label: "Page numbers" },
              { value: "full", label: "Full (title + date + pages)" },
            ],
          },
        ],
      },
    ];

    let resolvedIncludeFrontmatter = Boolean(
      OPTION_SETTING[PRINT_FRONTMATTER_OPTION_ID]?.get() ?? true,
    );
    let resolvedStyle: unknown =
      OPTION_SETTING[PRINT_STYLE_OPTION_ID]?.get() ?? DEFAULT_PDF_STYLE;
    let resolvedHeaderFooter: unknown =
      OPTION_SETTING[PRINT_HEADER_FOOTER_OPTION_ID]?.get() ??
      DEFAULT_PDF_HEADER_FOOTER;

    if (!settingsState.exportConfirmDismissed) {
      const currentOptions: Record<string, unknown> = {
        [PRINT_FRONTMATTER_OPTION_ID]: resolvedIncludeFrontmatter,
        [PRINT_STYLE_OPTION_ID]: resolvedStyle,
        [PRINT_HEADER_FOOTER_OPTION_ID]: resolvedHeaderFooter,
      };
      const result = await showExportConfirmDialog({
        title: 'Print',
        themeKind: 'viewer',
        themeLabel: getThemeLabel(viewerState.theme),
        actionLabel: "Print",
        exportOnly: false,
        optionGroups: pdfOptionGroups,
        currentOptions,
        darkBackground: isDarkColor(resolveViewerPageFill(viewerContent)),
      });
      if (!result.confirmed) return;
      if (result.options) {
        resolvedIncludeFrontmatter = !!result.options[PRINT_FRONTMATTER_OPTION_ID];
        OPTION_SETTING[PRINT_FRONTMATTER_OPTION_ID]?.set(
          result.options[PRINT_FRONTMATTER_OPTION_ID],
        );
        resolvedStyle = result.options[PRINT_STYLE_OPTION_ID];
        OPTION_SETTING[PRINT_STYLE_OPTION_ID]?.set(resolvedStyle);
        resolvedHeaderFooter = result.options[PRINT_HEADER_FOOTER_OPTION_ID];
        OPTION_SETTING[PRINT_HEADER_FOOTER_OPTION_ID]?.set(
          resolvedHeaderFooter,
        );
      }
    }

    // Lazy: pulls the Typst export pipeline into its own chunk. The entry
    // bundle must not statically import exporter implementations — see
    // export/option-ids.ts.
    const { preparePrintPreview, printPreview } = await import(
      "$lib/export/print-preview"
    );

    // The wait overlay covers ONLY the compile — after it the print
    // dialog (another app) takes over directly. Showing any of our own
    // UI under the overlay would freeze it: the overlay's backdrop
    // (--z-overlay) sits above dialogs (--z-modal) and swallows every click.
    let result;
    startExporting();
    try {
      // Exports always run at zoom 1.0 (physical output must not follow
      // the on-screen zoom) — see withNominalZoom.
      result = await withNominalZoom(() =>
        preparePrintPreview({
          markdown: editorState.content,
          html,
          frontmatter,
          fileName,
          tokens,
          options: {
            [PRINT_FRONTMATTER_OPTION_ID]: resolvedIncludeFrontmatter,
            [PRINT_STYLE_OPTION_ID]: resolvedStyle,
            [PRINT_HEADER_FOOTER_OPTION_ID]: resolvedHeaderFooter,
          },
        }),
      );
    } finally {
      stopExporting();
    }

    if (!result.savedPath) return;
    if (result.warnings.length > 0) {
      // Never a modal mid-flow: warnings are a toast now and land in the
      // "latest warnings" log (⚠ in the toolbar) where the full list is
      // one click away. The preview is a temp file — no "Exported to".
      reportWarnings("Print", result.warnings);
    }
    const outcome = await printPreview(result.savedPath);
    if (outcome === "printed") {
      toast.info("Printed");
    } else if (outcome === "opened") {
      // Windows: the command resolves at dialog open (fire-and-forget).
      toast.info("Print dialog opened");
    } else if (outcome === "fallback") {
      toast.info("Print dialog unavailable — PDF opened in the viewer instead");
    }
    // "cancelled": the user dismissed the dialog on purpose — no feedback.
  }

  /**
   * Non-fatal warnings: one toast (never a modal — the mid-flow warning
   * dialog is gone) plus an entry in the "latest warnings" log (⚠ in the
   * toolbar), where the full list is one click away even after the toast
   * has expired.
   */
  function reportWarnings(
    action: string,
    warnings: string[],
    savedPath?: string | null,
  ) {
    if (warnings.length === 0) return;
    void recordWarningEvent({
      action,
      fileName: fileName || null,
      kind: "warning",
      warnings,
      savedPath: savedPath ?? null,
    });
    const n = warnings.length;
    const detail = warnings[0] + (n > 1 ? `\n…and ${n - 1} more (⚠ in the toolbar)` : "");
    toast.warning(
      `${n} ${n === 1 ? "warning" : "warnings"} during ${action}`,
      savedPath ? `Exported to: ${savedPath}\n${detail}` : detail,
    );
  }

  /** A failed operation: the toast stays the signal, the log keeps it. */
  function reportFailure(action: string, error: unknown) {
    void recordWarningEvent({
      action,
      fileName: fileName || null,
      kind: "error",
      warnings: [String(error)],
    });
  }

  /**
   * Registry-fed export entry point. Used by the ViewerToolbar "Export ▾"
   * dropdown and the CommandPalette export commands. 'html' builds a
   * self-contained standalone document; the others surface their
   * per-export options dialog.
   */
  async function handleExport(id: string) {
    // Editor-only mode: no viewer to export alongside — mirrors
    // handlePrintBody's up-front guard. (The panes are always mounted, so
    // the presence of the viewer element says nothing about the view mode.)
    if (viewMode === "editor") return;
    const viewerContent = viewerComponent?.getViewerContentElement();

    // The exporters load lazily on first use (keeps the export pipeline
    // out of the startup bundle) — make sure they are there before the
    // registry lookup. Idempotent and concurrency-safe.
    await ensureExporters();

    const exporter = getExporter(id);
    if (!exporter) return;

    const titleMap: Record<string, string> = { html: 'Export HTML', 'html-bundle': 'Export HTML Bundle', odt: 'Export ODT', docx: 'Export DOCX', 'typst-pdf': 'Export PDF' };

    // Render markdown early so frontmatter is available for option groups.
    const { html, frontmatter, tokens } = await renderMarkdown(
      editorState.content,
      fileState.currentFile,
      { forExport: true },
    );

    // Respect the user's "don't show again" preference for all exporters,
    // including those that expose per-export options. When the dialog is
    // skipped, saved option values are read from settings automatically.
    const optionGroups =
      exporter.optionGroups?.({
        markdown: editorState.content,
        html,
        frontmatter,
        fileName,
        tokens,
      }) ?? [];
    const hasOptions = optionGroups.length > 0;
    const shouldShowDialog =
      !settingsState.exportConfirmDismissed &&
      (exporter.themeCapable || hasOptions);

    let resolvedOptions: Record<string, unknown> | undefined;

    if (!shouldShowDialog && hasOptions) {
      for (const group of optionGroups) {
        for (const opt of group.options) {
          (resolvedOptions ??= {})[opt.id] =
            OPTION_SETTING[opt.id]?.get() ?? opt.value;
        }
      }
    }

    if (shouldShowDialog) {
      // Pre-fill the option values from settings.
      const currentOptions: Record<string, unknown> = {};
      for (const group of optionGroups) {
        for (const opt of group.options) {
          currentOptions[opt.id] = OPTION_SETTING[opt.id]?.get() ?? opt.value;
        }
      }
      const isNeutral = id === 'odt' || id === 'docx';
      const result = await showExportConfirmDialog({
        title: titleMap[id] ?? 'Export',
        themeKind: isNeutral ? 'neutral' : 'viewer',
        themeLabel: getThemeLabel(viewerState.theme),
        actionLabel: "Export",
        exportOnly: true,
        optionGroups,
        currentOptions,
        // Same dark-background ink check as the Print dialog (the PDF is
        // usually printed — the ink risk is identical).
        darkBackground:
          id === "typst-pdf"
            ? isDarkColor(resolveViewerPageFill(viewerContent))
            : false,
      });
      if (!result.confirmed) return;
      // Persist the chosen option values so future exports reflect the
      // last-used preference even when the dialog is dismissed.
      if (result.options) {
        for (const [k, v] of Object.entries(result.options)) {
          OPTION_SETTING[k]?.set(v);
        }
        resolvedOptions = result.options;
      }
    }

    startExporting();
    try {
      // Runs at zoom 1.0 like the PDF path (measurement-based exporters, e.g.
      // ODT rasterization, must not see the on-screen zoom).
      const result = await withNominalZoom(() =>
        runExporter(id, {
          markdown: editorState.content,
          html,
          frontmatter,
          fileName,
          tokens,
          options: resolvedOptions,
        }),
      );
      if (result.warnings.length > 0) {
        reportWarnings(
          titleMap[id] ?? "Export",
          result.warnings,
          result.savedPath,
        );
      } else if (result.savedPath) {
        toast.info("Exported", result.savedPath);
      }
    } catch (e) {
      console.error("Export failed:", e);
      reportFailure(titleMap[id] ?? "Export", e);
      toast.error("Export failed", String(e));
    } finally {
      stopExporting();
    }
  }

  function handleAbout() {
    showAbout = true;
  }

  function handleCloseAbout() {
    showAbout = false;
  }

  function handleCloseCommandPalette() {
    showCommandPalette = false;
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    registryHandleGlobalKeydown(e, {
      isLoading: fileState.isLoading,
      exporting: exportingState.active,
      // Shortcuts must never act on the background behind a modal — the
      // About dialog's own Ctrl+Tab handling claims its keys first
      // (the registry skips handled events via e.defaultPrevented).
      modalOpen:
        showAbout ||
        showCommandPalette ||
        Boolean(confirmState.current) ||
        Boolean(warningDialogState.current) ||
        Boolean(exportConfirmState.current),
    });
  }

  function initScrollSync() {
    if (scrollSync) {
      scrollSync.destroy();
    }

    const editorView = editorComponent?.getEditorView();
    if (editorView && viewerElement) {
      scrollSync = createScrollSync(editorView, viewerElement);
    }
  }

  function handleViewerReady(element: HTMLDivElement) {
    viewerElement = element;
    initScrollSync();
  }

  // Scroll-sync pause bookkeeping. Mode switches and tab switches await
  // renders and measure passes, so a second switch can begin before the
  // first one reaches its resume — only the latest switch may resume.
  let scrollPauseGen = 0;

  function pauseScrollSync(): number {
    const gen = ++scrollPauseGen;
    scrollSync?.pause();
    return gen;
  }

  /** Resume once the deferred restore writes have settled (two frames). */
  function resumeScrollSync(gen: number): void {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (gen === scrollPauseGen) scrollSync?.resume();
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
    if (viewMode !== "viewer") {
      return (
        captureEditorAnchor(editorComponent?.getEditorView()) ??
        captureViewerAnchor(viewerElement)
      );
    }
    return captureViewerAnchor(viewerElement);
  }

  $effect(() => {
    if (editorComponent && viewerElement) {
      initScrollSync();
    }
  });

  // Persist the file tabs (untitled ones are skipped) for the next start.
  $effect(() => {
    const open: PersistedTab[] = [];
    let active = 0;
    for (const t of tabsState.tabs) {
      const path = tabPath(t);
      if (!path) continue;
      const isActive = t.id === tabsState.activeId;
      if (isActive) active = open.length;
      open.push({
        path,
        viewMode: isActive ? viewMode : t.viewMode,
        splitRatio: isActive ? settingsState.splitRatio : t.splitRatio,
      });
    }
    updateSetting("openTabs", open);
    updateSetting("activeTab", active);
    reportTabs();
  });

  // ── Find & replace (app-wide: one session, same matches in every mode) ──
  let findReturnFocus: HTMLElement | null = null;
  let stopFindWatcher: (() => void) | undefined;

  /**
   * Mod-F / Mod-H: seed the query from the editor selection (single-line
   * only — the find field is one line) and remember where focus was, so
   * closing the bar drops the user back where they were.
   */
  function handleFind(replace: boolean) {
    const view = editorComponent?.getEditorView();
    const sel = view?.state.selection.main;
    const selected =
      view && sel && !sel.empty ? view.state.sliceDoc(sel.from, sel.to) : "";
    findReturnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    openFind({
      replace,
      seed: selected && !selected.includes("\n") ? selected : undefined,
    });
  }

  $effect(() => {
    if (findState.open) return;
    findReturnFocus?.focus();
    findReturnFocus = null;
  });

  /**
   * Mod-Z / Mod-Shift-Z undo and redo the active document wherever focus is
   * — including the Viewer and the find bar's Replace. The editor's own
   * history keys win when it has focus (the registry skips events another
   * handler prevented) and text inputs keep their native undo.
   */
  function runHistory(action: "undo" | "redo") {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.isContentEditable)
    ) {
      return;
    }
    const view = editorComponent?.getEditorView();
    if (!view) return;
    if (action === "undo") undo(view);
    else redo(view);
  }

  /**
   * Paint the current find matches into the Viewer. Called by the find
   * executor and after every committed render (the marks live in the DOM the
   * render rebuilds).
   */
  function repaintViewerFind() {
    const root = viewerComponent?.getViewerContentElement();
    if (!root) return;
    paintViewerFind(root, {
      source: getFindSource(),
      matches: findState.open ? findState.matches : [],
      activeIndex: findState.activeIndex,
      projection: getFindProjection(),
    });
  }

  // Register app commands once.
  registerCommands(
    buildPageCommands(
      {
        handleNew: () => { void handleNew(); },
        handleOpen: () => { void handleOpen(); },
        handleSave: () => { void handleSave(); },
        handleSaveAs: () => { void handleSaveAs(); },
        handleReload: () => { void handleReload(); },
        handleCloseWindow: () => { void handleCloseWindow(); },
        handleQuitAll: () => { void handleQuitAll(); },
        handlePrint: () => { void handlePrint(); },
        togglePalette: () => { showCommandPalette = !showCommandPalette; },
        cycleViewMode,
        nextTab: () => void activateTab(neighborOf(tabsState.activeId, 1)),
        prevTab: () => void activateTab(neighborOf(tabsState.activeId, -1)),
        moveTabLeft: () => moveTabBy(tabsState.activeId, -1),
        moveTabRight: () => moveTabBy(tabsState.activeId, 1),
        closeTab: () => void closeTab(tabsState.activeId),
        zoomIn: () => void zoomIn(),
        zoomOut: () => void zoomOut(),
        resetZoom: () => void resetZoom(),
        handleFormatDocument: () => { void handleFormatDocument(); },
        handleFormatParagraph: () => { void handleFormatParagraph(); },
        handleAbout: () => { void handleAbout(); },
        handleFind: () => handleFind(false),
        handleReplace: () =>
          findState.open ? toggleReplace() : handleFind(true),
        handleFindNext: () => findNext(),
        handleFindPrev: () => findPrev(),
        handleFindClose: () => closeFind(),
        isFindOpen: () => findState.open,
        handleUndo: () => runHistory("undo"),
        handleRedo: () => runHistory("redo"),
        handleFormat,
        handleShowWarnings: () => {
          // Opens the toolbar ⚠ indicator's popover (bounded by its
          // entries: the indicator hides when the log is empty).
          warningsLogState.panelOpen = true;
        },
      },
    ),
  );

  // Export commands derived from the exporter registry. The exporters
  // register lazily, so enumerate reactively: this used to be a one-shot
  // `for` over `listExporters()` at init — which saw the still-empty
  // registry — and the export commands never reached the CommandPalette.
  const registeredExportCommands = new Set<string>();
  $effect(() => {
    for (const e of listExporters()) {
      if (registeredExportCommands.has(e.id)) continue;
      registeredExportCommands.add(e.id);
      registerCommands([
        {
          id: `export-${e.id}`,
          title: e.label,
          category: "Export",
          run: () => handleExport(e.id),
        },
      ]);
    }
  });

  onMount(async () => {
    // Ctrl/Cmd+wheel (and macOS trackpad pinch) zoom. The listener must be
    // non-passive so handleZoomWheel can preventDefault the page gesture.
    window.addEventListener("wheel", handleZoomWheel, { passive: false });

    // Find session side effects: the DOM-free store drives the panes through
    // this executor (marks, reveal, replace edits). Reveals wait for the
    // viewer's pending render so a Replace's rebuild cannot scroll the next
    // match back out of view (utils/find-reveal.ts).
    const revealMatch = createFindReveal<FindMatch>({
      revealEditor: (match) => editorComponent?.revealMatch(match),
      revealViewer: () => {
        if (viewerElement) revealViewerFind(viewerElement);
      },
      waitForRender: () =>
        viewerComponent?.waitForRender() ?? Promise.resolve(),
      pauseSync: () => scrollSync?.pause(),
      resumeSync: () => scrollSync?.resume(),
    });
    registerFindExecutor({
      highlight: (matches, activeIndex) => {
        // Painting must never take find navigation down with it: both
        // revealActive() and publishSearch() call reveal() after this
        // returns, so a paint failure degrades to un-highlighted matches,
        // not to a dead reveal.
        try {
          editorComponent?.setFindHighlight(matches, activeIndex);
          repaintViewerFind();
        } catch (error) {
          console.error("Find highlight failed:", error);
        }
      },
      reveal: (match) => revealMatch(match),
      applyEdits: (edits) => editorComponent?.applyFindEdits(edits),
    });
    stopFindWatcher = startFindWatcher();

    // Keep the visible line anchored across zoom changes (the content above
    // it re-flows: line wrapping, diagram fit). Scroll-sync is paused for the
    // whole capture/restore window so it cannot re-map one pane from the
    // other mid-restore.
    const editorAnchor = createEditorScrollAnchor(() =>
      editorComponent?.getEditorView(),
    );
    const viewerAnchor = createViewerScrollAnchor(() => viewerElement);
    unregisterZoomAnchor = registerZoomScrollAnchor({
      capture() {
        scrollSync?.pause();
        editorAnchor.capture();
        viewerAnchor.capture();
      },
      restore() {
        try {
          editorAnchor.restore();
          viewerAnchor.restore();
        } finally {
          // After the editor anchor's deferred (post-re-measure) restore.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => scrollSync?.resume()),
          );
        }
      },
    });

    // The built-in exporters (HTML, PDF, …) register lazily on the first
    // export interaction — see ensureExporters() — so the export pipeline
    // stays out of the startup bundle.

    // Check whether the in-app updater is available (disabled in Flatpak, Windows Store).
    void initUpdaterEnabled();

    unlistenCloseRequested = await getCurrentWindow().onCloseRequested(
      async (event) => {
        event.preventDefault();
        await handleCloseWindow();
      },
    );

    unlistenFocusChanged = await getCurrentWindow().onFocusChanged(
      async ({ payload: focused }) => {
        if (focused) await checkActiveFileOnDisk();
      },
    );

    // Register the open-file listener BEFORE draining opened_urls so that no
    // RunEvent::Opened delivery (macOS Apple Event) is lost between the drain
    // and listener registration. Scoped to this window's label: the OS-open
    // routing addresses one window (`emit_to`), and a plain `listen` would
    // receive it too — every window would open the same file.
    unlistenOpenFile = await listen<string[]>(
      "open-file",
      async (event) => {
        for (const path of event.payload) await openFile(path);
      },
      { target: windowLabel },
    );

    // Tab transfers from other windows (Move/Copy to Window). The listener
    // is scoped to this window's label and the payload carries its
    // addressee: a plain `listen` receives every emission — including
    // transfers `emitTo`'d elsewhere — and this window must never act on
    // somebody else's transfer. The ack tells the sender the document
    // arrived safely (or that it must keep its tab).
    unlistenTransferTab = await listen<TransferPayload>(
      "transfer-tab",
      async (event) => {
        const transfer = event.payload;
        if (transfer.to !== windowLabel) return;
        const accepted = await applyTransfer(transfer);
        void emitTo(transfer.from, "transfer-ack", {
          id: transfer.id,
          accepted,
        }).catch(() => {});
      },
      { target: windowLabel },
    );

    // Handshake for windows this window creates: resolves the waiters in
    // createDocWindow so the transfer can be sent.
    unlistenWindowReady = await listen<{ label: string }>(
      "window-ready",
      (event) => {
        windowReadyWaiters.get(event.payload.label)?.();
      },
    );

    // Quit All coordination: when the quitting window asks, run this
    // window's unsaved gate (one window at a time) and answer ok/cancel.
    unlistenQuitRequest = await listen<QuitRequest>(
      "quit-request",
      async (event) => {
        const { id, from, to } = event.payload;
        if (to !== windowLabel) return;
        const ok = await confirmAllUnsaved(MSG.exitUnsaved);
        if (ok) await flushSettings();
        void emitTo(from, "quit-response", { id, ok }).catch(() => {});
      },
      { target: windowLabel },
    );

    // Tell whoever created this window (if anyone) that its frontend can
    // receive transfers now. Registered above first, so no transfer can be
    // lost in between.
    void emit("window-ready", { label: windowLabel }).catch(() => {});

    // OS-opened files the routing found already open in this window: switch
    // to the tab instead of opening a duplicate (findTabByPath dedupes, this
    // is the cross-window hand-off of "activate-tab"). Scoped like
    // "open-file" — unscoped, the other windows would fail to find the tab
    // and fall through to opening the file themselves.
    unlistenActivateTab = await listen<string[]>(
      "activate-tab",
      async (event) => {
        for (const path of event.payload) {
          const tab = findTabByPath(path);
          if (tab) await activateTab(tab);
          else await openFile(path);
        }
      },
      { target: windowLabel },
    );

    // Files the app was asked to open but that no longer exist (second-launch
    // forwards). Reported exactly like the startup batch below. Scoped like
    // "open-file" — one toast in the addressed window, not in all of them.
    unlistenMissingFiles = await listen<string[]>(
      "missing-files",
      (event) => {
        const missing = event.payload;
        if (missing.length === 0) return;
        // Kept in the "latest warnings" log exactly like the startup batch
        // below — the toast is easy to miss.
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
      },
      { target: windowLabel },
    );

    // Only main drains the startup files: the drain is one-shot and belongs
    // to the window that was launched with them (a child must never steal
    // them). Children start from their own session only.
    const isMainWindow = windowLabel === "main";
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
      await activateTab(
        tabsState.tabs[1 + Math.min(savedActiveTab, restored.length - 1)],
      );
      // Unless a failed read fell back to it.
      if (first.id !== tabsState.activeId) removeTab(first.id);
    } else if (!isMainWindow) {
      // A child window starts with an empty document — no welcome content
      // and no lastOpenedFile (main owns both fallbacks).
      closeFile();
    } else if (initialUrls.length === 0 && settingsState.lastOpenedFile) {
      await loadContentIntoEditor(settingsState.lastOpenedFile);
    } else if (initialUrls.length === 0) {
      editorState.content = DEFAULT_CONTENT;
      updateWordCount(DEFAULT_CONTENT);
      editorComponent?.setContent(DEFAULT_CONTENT);
      markSaved();
    } else {
      // Files are coming in from the command line: drop the stale
      // lastOpenedFile handle so the empty first tab takes the first file
      // instead of leaving an extra phantom tab behind.
      closeFile();
    }
    for (const path of initialUrls) await openFile(path);
    // The first command-line file is the primary document: show its tab once
    // everything (restored tabs included) has opened.
    const primary = initialUrls[0] ? findTabByPath(initialUrls[0]) : undefined;
    if (primary) await activateTab(primary);
    if (missing.length > 0) {
      // Files the app was asked to open but could not find. Reported as one
      // list; the rest of the startup went through regardless. Also kept in
      // the "latest warnings" log — the toast is easy to miss.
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

    // Bring back the windows that were open at the last exit — main owns
    // this. Each doc-N window restores its own session on mount (the
    // restore above is per-window) and its geometry comes from
    // `window_geometry`; the sessions of explicitly closed windows were
    // dropped at close time, so only live ones come back.
    if (isMainWindow) {
      for (const label of Object.keys(settingsState.windowSessions)) {
        if (label === windowLabel || label === "print") continue;
        // Fire and resolve independently: one window failing to come up
        // must not block the others.
        void createDocWindow(label).catch(() => {});
      }
    }

    if (updaterState.enabled && settingsState.autoCheckUpdates) {
      setTimeout(() => {
        void checkForUpdates();
      }, 3000);
    }
  });

  onDestroy(() => {
    stopFindWatcher?.();
    registerFindExecutor(null);
    unlistenCloseRequested?.();
    unlistenFocusChanged?.();
    unlistenOpenFile?.();
    unlistenActivateTab?.();
    unlistenMissingFiles?.();
    unlistenTransferTab?.();
    unlistenWindowReady?.();
    unlistenQuitRequest?.();
    unregisterZoomAnchor?.();
    window.removeEventListener("wheel", handleZoomWheel);
    if (scrollSync) {
      scrollSync.destroy();
    }
  });
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<SkipLink />

<AppLayout
  {viewMode}
  onViewModeChange={handleViewModeChange}
>
  {#snippet tabBar()}
    <TabBar
      onSelect={(id) => void activateTab(tabById(id))}
      onClose={(id) => void closeTab(id)}
      onCloseOthers={(id) => void closeOthers(id)}
      onCloseToRight={(id) => void closeToRight(id)}
      onMoveToWindow={(id, target) => void transferTabToWindow(id, target, true)}
      onCopyToWindow={(id, target) => void transferTabToWindow(id, target, false)}
    />
  {/snippet}
  {#snippet findBar()}
    {#if findState.open}
      <FindBar />
    {/if}
  {/snippet}
  <!-- Both panes stay mounted across view-mode switches (AppLayout's CSS
       shows/hides them): remounting would rebuild the editor (undo history,
       selection, scroll) and re-render the whole document on every switch. -->
  <div class="editor-pane">
    <EditorToolbar onFormat={handleFormat} />
    <Editor bind:this={editorComponent} content={editorState.content} />
  </div>

  <div class="viewer-pane">
    <ViewerToolbar onPrint={handlePrint} onExport={handleExport} />
    <Viewer
      bind:this={viewerComponent}
      content={editorState.content}
      loading={fileState.isLoadingContent}
      hidden={viewMode === "editor"}
      onViewerReady={handleViewerReady}
      onLocalMarkdownOpen={openFile}
      onRendered={repaintViewerFind}
      onTaskToggle={(line) => editorComponent?.toggleTaskAtLine(line) ?? false}
    />
  </div>
</AppLayout>

<AboutDialog open={showAbout} onClose={handleCloseAbout} />
<CommandPalette
  open={showCommandPalette}
  onClose={handleCloseCommandPalette}
/>

<ConfirmDialog />
<WarningDialog />
<ExportConfirmDialog />
<ExportOverlay />
<Toaster />

<style>
  .editor-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }

  .viewer-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }
</style>
