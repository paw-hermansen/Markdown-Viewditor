<script lang="ts">
  import type { PersistedTab, ViewMode } from "$lib/types";
  import AppLayout from "$lib/components/Layout/AppLayout.svelte";
  import TabBar from "$lib/components/Layout/TabBar.svelte";
  import Editor from "$lib/components/Editor/Editor.svelte";
  import EditorToolbar from "$lib/components/Editor/EditorToolbar.svelte";
  import Viewer from "$lib/components/Viewer/Viewer.svelte";
  import ViewerToolbar from "$lib/components/Viewer/ViewerToolbar.svelte";
  import AboutDialog from "$lib/components/About/AboutDialog.svelte";
  import SettingsDialog from "$lib/components/Settings/SettingsDialog.svelte";
  import CommandPalette from "$lib/components/CommandPalette/CommandPalette.svelte";
  import FindBar from "$lib/components/Search/FindBar.svelte";
  import ConfirmDialog from "$lib/components/ConfirmDialog.svelte";
  import WarningDialog from "$lib/components/WarningDialog.svelte";
  import ExportConfirmDialog from "$lib/components/ExportConfirmDialog.svelte";
  import Toaster from "$lib/components/Toaster.svelte";
  import ExportOverlay from "$lib/components/ExportOverlay.svelte";
  import SkipLink from "$lib/components/SkipLink.svelte";
  import { editorState } from "$lib/stores/editor.svelte";
  import { fileState, getFileName } from "$lib/stores/file.svelte";
  import { settingsState, updateViewMode, updateSetting } from "$lib/stores/settings.svelte";
  import { activeViewMode, createTab, findTabByPath, moveTabBy, neighborOf, setActiveViewMode, tabById, tabPath, tabsState } from "$lib/stores/tabs.svelte";
  import { zoomIn, zoomOut, resetZoom, handleZoomWheel, registerZoomScrollAnchor } from "$lib/stores/zoom.svelte";
  import { createEditorScrollAnchor, createViewerScrollAnchor, restoreEditorAnchor } from "$lib/utils/zoom-scroll-anchor";
  import {  } from "$lib/stores/viewer.svelte";
  
  
  import { warningsLogState } from "$lib/stores/warnings-log.svelte";
  
import { toast } from "$lib/stores/toast.svelte";
  import { exportingState } from "$lib/stores/exporting.svelte";
  
  
  import { getCurrentWindow } from "@tauri-apps/api/window";
  
  import { listen } from "@tauri-apps/api/event";
  import { createScrollSync } from "$lib/utils/scroll-sync";
  import { onMount, onDestroy, tick } from "svelte";
  import { renderMarkdown } from "$lib/utils/markdown";
import { registerCommands, handleGlobalKeydown as registryHandleGlobalKeydown } from "$lib/commands/registry.svelte";
import { buildPageCommands } from "$lib/commands/page-commands";
import { redo, undo } from "@codemirror/commands";
import { closeFind, findNext, findPrev, findState, toggleReplace, getFindProjection, getFindSource, openFind, registerFindExecutor, startFindWatcher } from "$lib/stores/find.svelte";
import { paintViewerFind, revealViewerFind } from "$lib/utils/viewer-find";
import { applyPrettyToCodeBlocks } from "$lib/highlight/pretty/apply";
import { createFindReveal } from "$lib/utils/find-reveal";
import { currentWindowLabel } from "$lib/utils/window-label";
import { createFileOps } from "$lib/commands/file-ops";
import { reportMissingFiles, restoreSession } from "$lib/session/restore";
import { createQuitProtocol } from "$lib/windowing/quit";
import { createTabTransfers } from "$lib/windowing/transfers";
import { confirmExportOptions, reportFailure, reportWarnings, runWithExportUi } from "$lib/export/flow";
import { pdfOptionGroups, PRINT_OPTION_IDS } from "$lib/export/pdf-options";
import type { FindMatch } from "$lib/utils/find-matches";
  import { runExporter, ensureExporters, getExporter, listExporters } from "$lib/export/registry.svelte";
  import {  } from "$lib/export/option-ids";
  import {  } from "$lib/export/option-settings";
  import {  } from "$lib/export/output-style";
  import {  } from "$lib/export/header-footer";
  import { isDarkColor, resolveViewerPageFill } from "$lib/utils/color";
  import {  } from "$lib/utils/themes";
  import {  } from "$lib/stores/export-confirm-dialog.svelte";
  import { exportConfirmState } from "$lib/stores/export-confirm-dialog.svelte";
  import { confirmState } from "$lib/stores/confirm.svelte";
  import { warningDialogState } from "$lib/stores/warning-dialog.svelte";
  import { checkForUpdates, updaterState, initUpdaterEnabled } from "$lib/stores/update.svelte";

  // The active tab's mode is the runtime truth (stores/tabs.svelte.ts); the
  // persisted setting is only the default new tabs start from.
  let viewMode = $derived(activeViewMode());
  // The first tab stands for the live (still empty) document; onMount
  // restores the tabs saved at the last exit.
  tabsState.tabs = [createTab(settingsState.viewMode, settingsState.splitRatio)];
  tabsState.activeId = tabsState.tabs[0].id;
  let editorComponent = $state<Editor | undefined>(undefined);
  let viewerComponent = $state<Viewer | undefined>(undefined);
  let fileName = $derived(
    fileState.currentFile ? getFileName(fileState.currentFile) : "Untitled",
  );
  let scrollSync: ReturnType<typeof createScrollSync> | undefined;
  let viewerElement: HTMLDivElement | undefined;
  let showAbout = $state(false);
  let showSettings = $state(false);
  let showCommandPalette = $state(false);
  let unlistenCloseRequested: (() => void) | undefined;
  let unlistenWindowing: (() => void) | undefined;
  let unlistenFocusChanged: (() => void) | undefined;
  let unlistenOpenFile: (() => void) | undefined;
  let unlistenActivateTab: (() => void) | undefined;
  let unlistenMissingFiles: (() => void) | undefined;
  let unregisterZoomAnchor: (() => void) | undefined;

  /**
   * This window's label ("main", or "doc-N" for a moved/copied tab). It is
   * only unreadable outside Tauri, where there is one window and "main" is
   * the truth. Guessing is safe here: the listeners below are scoped to this
   * label, so a wrong one misses events instead of receiving another window's.
   */
  const windowLabel = currentWindowLabel() ?? "main";

  // The document/tab session actions (commands/file-ops.ts) need the live
  // pane handles and the scroll-sync driver; everything else is stores.
  const fileOps = createFileOps({
    getEditor: () => editorComponent,
    getViewer: () => viewerComponent,
    getViewerElement: () => viewerElement,
    viewMode: () => viewMode,
    scrollSync: () => scrollSync,
  });

  // Window-set protocols (windowing/): tab transfers and Quit All need the
  // page's tab actions but own their event surfaces.
  const transfers = createTabTransfers({
    label: windowLabel,
    viewMode: () => viewMode,
    activateTab: (tab) => fileOps.activateTab(tab),
    closeTab: (id, opts) => fileOps.closeTab(id, opts),
  });
  const quit = createQuitProtocol({
    label: windowLabel,
    confirmAllUnsaved: (message) => fileOps.confirmAllUnsaved(message),
  });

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
   * Switch view mode. The panes stay mounted across switches (see the
   * template), so the editor keeps its undo history and the viewer its
   * rendered DOM. What does not survive is scroll position: `display: none`
   * resets it, and the hidden pane went stale while the other was being
   * scrolled. So the anchor of the visible pane is captured before the
   * switch and restored into any pane that becomes visible — which puts
   * editor and view back in sync immediately, not on the next scroll.
   */
  /** The one view-mode setter: the active tab holds the live mode; the
   *  persisted setting records the default future tabs start from. */
  function applyViewMode(mode: ViewMode) {
    setActiveViewMode(mode);
    updateViewMode(mode);
  }

  async function handleViewModeChange(mode: ViewMode) {
    if (mode === viewMode) return;
    const prev = viewMode;
    const editorShown = mode !== "viewer" && prev === "viewer";
    const viewerShown = mode !== "editor" && prev === "editor";
    if (!editorShown && !viewerShown) {
      // Nothing hidden becomes visible: both panes keep their positions.
      applyViewMode(mode);
      return;
    }
    const anchor = fileOps.captureViewportAnchor();
    const gen = fileOps.pauseScrollSync();
    try {
      applyViewMode(mode);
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
      fileOps.resumeScrollSync(gen);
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

    // The shared confirm step (export/flow.ts): prefill from the Print
    // flow's saved preferences, confirm, persist.
    const options = await confirmExportOptions({
      title: "Print",
      themeKind: "viewer",
      actionLabel: "Print",
      exportOnly: false,
      optionGroups: pdfOptionGroups(PRINT_OPTION_IDS, frontmatter !== null),
      // Same dark-background ink check as the Export dialog (the PDF is
      // usually printed — the ink risk is identical).
      darkBackground: isDarkColor(resolveViewerPageFill(viewerContent)),
    });
    if (!options) return;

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
    const result = await runWithExportUi(() =>
      preparePrintPreview({
        markdown: editorState.content,
        html,
        frontmatter,
        fileName,
        tokens,
        filePath: fileState.currentFile,
        options,
      }),
    );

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

    // Render markdown early so frontmatter is available for option groups.
    const { html, frontmatter, tokens } = await renderMarkdown(
      editorState.content,
      fileState.currentFile,
      { forExport: true },
    );

    // The shared confirm step (export/flow.ts) — the exporter's own
    // metadata drives the dialog; nothing here names an exporter id.
    const optionGroups =
      exporter.optionGroups?.({
        markdown: editorState.content,
        html,
        frontmatter,
        fileName,
        tokens,
      }) ?? [];
    const resolvedOptions = await confirmExportOptions({
      title: exporter.dialogTitle,
      themeKind: exporter.themeKind,
      actionLabel: "Export",
      exportOnly: true,
      optionGroups,
      // Same dark-background ink check as the Print dialog (the PDF is
      // usually printed — the ink risk is identical).
      darkBackground: exporter.darkBackgroundAware
        ? isDarkColor(resolveViewerPageFill(viewerContent))
        : false,
    });
    if (!resolvedOptions) return;

    try {
      // Runs at zoom 1.0 like the PDF path (measurement-based exporters, e.g.
      // ODT rasterization, must not see the on-screen zoom).
      const result = await runWithExportUi(() =>
        runExporter(id, {
          markdown: editorState.content,
          html,
          frontmatter,
          fileName,
          tokens,
          filePath: fileState.currentFile,
          options: resolvedOptions,
        }),
      );
      if (result.warnings.length > 0) {
        reportWarnings(
          exporter.dialogTitle,
          result.warnings,
          result.savedPath,
        );
      } else if (result.savedPath) {
        toast.info("Exported", result.savedPath);
      }
    } catch (e) {
      console.error("Export failed:", e);
      reportFailure(exporter.dialogTitle, e);
      toast.error("Export failed", String(e));
    }
  }

  function handleAbout() {
    showAbout = true;
  }

  function handleCloseAbout() {
    showAbout = false;
  }

  function handleSettings() {
    showSettings = true;
  }

  function handleCloseSettings() {
    showSettings = false;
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
        showSettings ||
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
    fileOps.reportTabs();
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
  /** The viewer subtree was rebuilt: repaint find marks and let the
   *  scroll-sync measurement cache re-measure (utils/scroll-sync.ts). */
  function handleRendered() {
    scrollSync?.invalidateViewerCache();
    // Pretty-symbol display first: the find marks match the visible text, so
    // the substituted DOM must be in place before they paint.
    applyPrettyToCodeBlocks(
      viewerComponent?.getViewerContentElement() ?? document,
      settingsState.prettySymbols,
    );
    repaintViewerFind();
  }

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
        handleNew: () => { void fileOps.handleNew(); },
        handleOpen: () => { void fileOps.handleOpen(); },
        handleSave: () => { void fileOps.handleSave(); },
        handleSaveAs: () => { void fileOps.handleSaveAs(); },
        handleReload: () => { void fileOps.handleReload(); },
        handleCloseWindow: () => { void quit.handleCloseWindow(); },
        handleQuitAll: () => { void quit.handleQuitAll(); },
        handlePrint: () => { void handlePrint(); },
        togglePalette: () => { showCommandPalette = !showCommandPalette; },
        cycleViewMode,
        nextTab: () => void fileOps.activateTab(neighborOf(tabsState.activeId, 1)),
        prevTab: () => void fileOps.activateTab(neighborOf(tabsState.activeId, -1)),
        moveTabLeft: () => moveTabBy(tabsState.activeId, -1),
        moveTabRight: () => moveTabBy(tabsState.activeId, 1),
        closeTab: () => void fileOps.closeTab(tabsState.activeId),
        zoomIn: () => void zoomIn(),
        zoomOut: () => void zoomOut(),
        resetZoom: () => void resetZoom(),
        handleFormatDocument: () => { void handleFormatDocument(); },
        handleFormatParagraph: () => { void handleFormatParagraph(); },
        handleAbout: () => { void handleAbout(); },
        handleSettings: () => { void handleSettings(); },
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
        await quit.handleCloseWindow();
      },
    );

    unlistenFocusChanged = await getCurrentWindow().onFocusChanged(
      async ({ payload: focused }) => {
        if (focused) await fileOps.checkActiveFileOnDisk();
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
        for (const path of event.payload) await fileOps.openFile(path);
      },
      { target: windowLabel },
    );

    // Tab transfers + Quit All coordination (windowing/): each registers
    // its own addressed listeners. The ready notice to whoever created this
    // window goes out only after the transfer listener is in place, so no
    // transfer can be lost in between.
    const detachTransfers = await transfers.attach();
    const detachQuit = await quit.attach();
    unlistenWindowing = () => {
      detachTransfers();
      detachQuit();
    };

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
          if (tab) await fileOps.activateTab(tab);
          else await fileOps.openFile(path);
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
        reportMissingFiles(event.payload);
      },
      { target: windowLabel },
    );

    // Startup session restore (session/restore.ts): command-line files,
    // persisted tabs, the first-run seed, and the doc windows of the last
    // exit (main only).
    await restoreSession({
      label: windowLabel,
      fileOps,
      restoreWindow: (label) =>
        void transfers.createDocWindow(label).catch(() => {}),
    });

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
    unlistenWindowing?.();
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
      onSelect={(id) => void fileOps.activateTab(tabById(id))}
      onClose={(id) => void fileOps.closeTab(id)}
      onCloseOthers={(id) => void fileOps.closeOthers(id)}
      onCloseToRight={(id) => void fileOps.closeToRight(id)}
      onMoveToWindow={(id, target) => void transfers.transferTabToWindow(id, target, true)}
      onCopyToWindow={(id, target) => void transfers.transferTabToWindow(id, target, false)}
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
      onLocalMarkdownOpen={fileOps.openFile}
      onRendered={handleRendered}
      onTaskToggle={(line) => editorComponent?.toggleTaskAtLine(line) ?? false}
    />
  </div>
</AppLayout>

<AboutDialog open={showAbout} onClose={handleCloseAbout} />
<SettingsDialog open={showSettings} onClose={handleCloseSettings} />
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
