<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { ViewMode } from '$lib/types';
  import { settingsState, updateSplitRatio } from '$lib/stores/settings.svelte';
  import { fileState } from '$lib/stores/file.svelte';
  import { startLevelAnalysis } from '$lib/stores/markdown-levels.svelte';
  import { runCommand, commandTitle } from '$lib/commands/registry.svelte';
import { hasUnsavedChanges } from '$lib/stores/editor.svelte';
import { getFileName } from '$lib/stores/file.svelte';
import { updateStatus } from '$lib/stores/update.svelte';
  import ViewToggle from './ViewToggle.svelte';
  import StatusBar from './StatusBar.svelte';
  import WarningsIndicator from './WarningsIndicator.svelte';
  import { onMount, onDestroy } from 'svelte';

  interface Props {
    viewMode: ViewMode;
    onViewModeChange: (mode: ViewMode) => void;
    children: Snippet;
    /** Rendered full-width between the toolbar and the editor/viewer panes. */
    tabBar?: Snippet;
    /** The app-wide find bar, overlaid top-right of the panes. */
    findBar?: Snippet;
  }

  let { viewMode, onViewModeChange, children, tabBar, findBar }: Props =
    $props();

  // State read directly from stores (StatusBar precedent).
  const isModified = $derived(hasUnsavedChanges());
  const fileName = $derived(
    fileState.currentFile ? getFileName(fileState.currentFile) : "Untitled",
  );
  const isLoading = $derived(fileState.isLoading);
  const updateAvailable = $derived(updateStatus.available);
  const updateVersion = $derived(updateStatus.version);

  const EDGE_THRESHOLD = 0.05;

  let isDragging = $state(false);
  let splitRatio = $state(settingsState.splitRatio);
  let nearEdge = $state<'left' | 'right' | 'center' | null>(null);

  // Bookkeeping for the current press/drag (not rendered).
  let dragStartX = 0;
  let dragMoved = false;
  let dragStartMode: ViewMode = 'split';

  let displayRatio = $derived(isDragging ? splitRatio : settingsState.splitRatio);

  let stopLevelAnalysis: (() => void) | undefined;

  function getRatioFromClientX(clientX: number): number {
    const container = document.querySelector('.content');
    if (!container) return 0.5;
    const rect = container.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  function handleDragStart(clientX: number) {
    dragStartX = clientX;
    dragMoved = false;
    dragStartMode = viewMode;

    if (viewMode !== 'split') {
      splitRatio = getRatioFromClientX(clientX);
      onViewModeChange('split');
    } else {
      // Resync the drag copy with the saved ratio. It can be stale — left at
      // the previous drag's raw position, or the saved ratio changed after
      // this component mounted (settings load, double-click) — and the
      // display flips to it the moment isDragging turns true, before the
      // pointer has moved at all.
      splitRatio = settingsState.splitRatio;
    }
    isDragging = true;
  }

  function handleDragMove(clientX: number) {
    if (Math.abs(clientX - dragStartX) > 1) dragMoved = true;
    splitRatio = getRatioFromClientX(clientX);
    if (splitRatio < EDGE_THRESHOLD) {
      nearEdge = 'left';
    } else if (splitRatio > 1 - EDGE_THRESHOLD) {
      nearEdge = 'right';
    } else if (Math.abs(splitRatio - 0.5) < EDGE_THRESHOLD / 2) {
      nearEdge = 'center';
    } else {
      nearEdge = null;
    }
  }

  function handleDragEnd() {
    isDragging = false;
    nearEdge = null;

    if (!dragMoved) {
      // A press without movement is a click, not a drag: leave the ratio and
      // the edge logic alone. If the press switched us into split to prepare
      // a drag, put the mode back the way it was.
      if (dragStartMode !== 'split') onViewModeChange(dragStartMode);
      splitRatio = settingsState.splitRatio;
      return;
    }

    if (splitRatio < EDGE_THRESHOLD) {
      onViewModeChange('viewer');
    } else if (splitRatio > 1 - EDGE_THRESHOLD) {
      onViewModeChange('editor');
    } else {
      if (Math.abs(splitRatio - 0.5) < EDGE_THRESHOLD / 2) {
        splitRatio = 0.5;
      }
      updateSplitRatio(splitRatio);
      // updateSplitRatio clamps; keep the drag copy in sync with the saved one.
      splitRatio = settingsState.splitRatio;
    }
  }

  function handleMouseDown(e: MouseEvent) {
    e.preventDefault();
    handleDragStart(e.clientX);

    const handleMouseMove = (e: MouseEvent) => handleDragMove(e.clientX);
    const handleMouseUp = () => {
      handleDragEnd();
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }

  function handleTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1) return;
    e.preventDefault();
    handleDragStart(e.touches[0].clientX);

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) handleDragMove(e.touches[0].clientX);
    };
    const handleTouchEnd = () => {
      handleDragEnd();
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
    };

    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleTouchEnd);
  }

  function handleDoubleClick() {
    if (viewMode !== 'split') {
      onViewModeChange('split');
    }
    // Update both copies: the drag copy would otherwise stay stale and the
    // next press would jump the divider back to it.
    splitRatio = 0.5;
    updateSplitRatio(0.5);
  }

  onMount(() => {
    stopLevelAnalysis = startLevelAnalysis();
  });

  onDestroy(() => {
    stopLevelAnalysis?.();
  });
</script>

<div class="app-layout">
  <header class="toolbar" aria-label="Main toolbar">
    <div class="toolbar-left">
      <button class="toolbar-btn" onclick={() => void runCommand("file.new")} title={commandTitle("file.new")} aria-label="New file" disabled={isLoading}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 1h7l3 3v9a1 1 0 01-1 1H3a1 1 0 01-1-1V2a1 1 0 011-1z" stroke="currentColor" stroke-width="1.5"/>
          <path d="M10 1v3h3" stroke="currentColor" stroke-width="1.5"/>
          <path d="M6 8h4M8 6v4" stroke="currentColor" stroke-width="1.5"/>
        </svg>
      </button>
      <button class="toolbar-btn" onclick={() => void runCommand("file.open")} title={commandTitle("file.open")} aria-label="Open file" disabled={isLoading}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2 4h4l2 2h6v7a1 1 0 01-1 1H2V4z" stroke="currentColor" stroke-width="1.5"/>
        </svg>
      </button>
      <button class="toolbar-btn" onclick={() => void runCommand("file.save")} title={commandTitle("file.save")} aria-label="Save" disabled={isLoading}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M12 15H3a1 1 0 01-1-1V2a1 1 0 011-1h8l3 3v10a1 1 0 01-1 1z" stroke="currentColor" stroke-width="1.5"/>
          <path d="M10 1v3H5V1M5 10h6" stroke="currentColor" stroke-width="1.5"/>
        </svg>
        {#if isModified}
          <span class="modified-dot">●</span>
        {/if}
      </button>
      <button class="toolbar-btn" onclick={() => void runCommand("file.save-as")} title={commandTitle("file.save-as")} aria-label="Save as" disabled={isLoading}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M12 15H3a1 1 0 01-1-1V2a1 1 0 011-1h8l3 3v10a1 1 0 01-1 1z" stroke="currentColor" stroke-width="1.5"/>
          <path d="M10 1v3H5V1" stroke="currentColor" stroke-width="1.5"/>
          <path d="M5 10h2M5 13h6" stroke="currentColor" stroke-width="1.5"/>
        </svg>
      </button>
      <span class="separator"></span>
      <button class="toolbar-btn" onclick={() => void runCommand("file.reload")} title={commandTitle("file.reload")} aria-label="Reload" disabled={isLoading || !fileName}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2 8a6 6 0 0110.47-4M14 8a6 6 0 01-10.47 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M12 1v3h-3M4 15v-3h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      {#if fileName}
        <span class="separator"></span>
        <span class="file-name" title={fileState.currentFile ?? ''}>{fileName}{#if isModified} *{/if}{#if fileState.isReadOnly} <span class="readonly-indicator" title="Read-only">&#x1F512;</span>{/if}{#if fileState.externallyModified} <span class="external-change-warning" title="Externally modified">&#x26A0;</span>{/if}</span>
      {/if}
    </div>
    <div class="toolbar-center">
      <ViewToggle {viewMode} onchange={onViewModeChange} />
    </div>
    <div class="toolbar-right">
      <WarningsIndicator />
      {#if updateAvailable}
        <button class="toolbar-btn update-available" onclick={() => void runCommand("help.about")} title="Update available: v{updateVersion}" aria-label="Update available">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 8v8"/>
            <path d="M8 14l4 4 4-4"/>
          </svg>
        </button>
      {/if}
      <button class="toolbar-btn" onclick={() => void runCommand("help.about")} title={commandTitle("help.about")} aria-label="About">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"/>
          <path d="M12 16v-4"/>
          <path d="M12 8h.01"/>
        </svg>
      </button>
    </div>
  </header>

  {@render tabBar?.()}

  <main id="main-content" class="content" class:split={viewMode === 'split'} class:editor-only={viewMode === 'editor'} class:viewer-only={viewMode === 'viewer'} style="--split-ratio: {displayRatio}">
    {@render children()}
    {#if findBar}
      <div class="find-bar-slot">
        {@render findBar()}
      </div>
    {/if}
    <button
      class="resize-handle"
      class:dragging={isDragging}
      class:near-edge={nearEdge !== null}
      onmousedown={handleMouseDown}
      ontouchstart={handleTouchStart}
      ondblclick={handleDoubleClick}
      aria-label="Resize editor and viewer panels"
    ></button>
  </main>

  <StatusBar {viewMode} />
</div>

<style>
  .app-layout {
    display: flex;
    flex-direction: column;
    height: 100vh;
    background: var(--bg-primary);
    color: var(--text-primary);
  }

  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    /* Minimum distance between the filename and the Edit/Split/View toggle.
       Flex gaps are invariant spacing between items — they hold even when
       the row overflows — so the two can never touch; space-between alone
       collapses to zero as soon as space runs out. */
    gap: 16px;
    padding: 8px 16px;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border);
    /* min-height so odd zoom rounding can never clip the row (see StatusBar). */
    min-height: 48px;
    user-select: none;
  }

  .toolbar-left,
  .toolbar-center,
  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .toolbar-left {
    flex: 1;
  }

  .toolbar-right {
    flex: 1;
    justify-content: flex-end;
  }

  .file-name {
    font-size: 13px;
    color: var(--text-secondary);
    /* Fallback cap where the clamp() below is unsupported. */
    max-width: 200px;
    /* Fluid yield: the filename is the first thing to give way when the
       window is narrow (long names, or high app zoom — page zoom shrinks
       the CSS viewport exactly like a narrower window, see ViewToggle's
       media query and the StatusBar deco labels). The slope tracks the
       width left over after the fixed toolbar chrome (buttons, view
       toggle, About, padding, gaps), so the row keeps fitting and the
       16px toolbar gap stays the real distance to the toggle; at >= 1067px
       wide the clamp resolves to the 200px design cap. The full path
       stays reachable via the hover tooltip at any width. */
    max-width: clamp(0px, 30vw - 120px, 200px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .external-change-warning {
    color: var(--accent-warning);
  }

  .readonly-indicator {
    color: var(--text-muted);
    font-size: 12px;
  }

  .separator {
    width: 1px;
    height: 20px;
    background: var(--border);
    margin: 0 4px;
  }

  .toolbar-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    min-height: 32px;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: all 150ms ease-in-out;
    position: relative;
  }

  .toolbar-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .toolbar-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
    pointer-events: none;
  }

  .update-available {
    color: var(--accent);
    animation: pulse 2s ease-in-out infinite;
  }

  .update-available:hover {
    color: var(--accent);
    background: var(--bg-hover);
  }

  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.6; }
  }

  .modified-dot {
    position: absolute;
    top: 4px;
    right: 4px;
    font-size: 8px;
    color: var(--accent);
    line-height: 1;
  }

  .content {
    flex: 1;
    display: flex;
    overflow: hidden;
    position: relative;
  }

  .find-bar-slot {
    position: absolute;
    top: 8px;
    right: 12px;
    /* Bounded on both edges so the bar's height cap can be a percentage of
       the pane area — 100vh would ignore the toolbars above and push the
       bar past the window at high zoom. */
    bottom: 16px;
    z-index: var(--z-findbar);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: flex-start;
    /* Hug the rows: the fields are fixed-width now, so the bar would
       otherwise trail empty space. */
    width: fit-content;
    max-width: calc(100% - 24px);
  }

  .content.split > :global(.editor-pane) {
    flex: 0 0 calc(var(--split-ratio, 0.5) * 100%);
    min-width: 0;
    order: 1;
  }

  .content.split > :global(.viewer-pane) {
    flex: 1;
    min-width: 0;
    order: 3;
  }

  .content.editor-only > :global(.editor-pane),
  .content.viewer-only > :global(.viewer-pane) {
    flex: 1;
  }

  .content.editor-only > :global(.viewer-pane),
  .content.viewer-only > :global(.editor-pane) {
    display: none;
  }

  /* Slim visual line (2px) with a wider transparent hit area (8px), so the
     handle looks light and stays easy to grab at every zoom level — under
     webview page zoom a bare thin bar would shrink below 3px at the 70%
     zoom floor. */
  .resize-handle {
    width: 8px;
    cursor: col-resize;
    background: transparent;
    position: relative;
    flex-shrink: 0;
    border: none;
    outline: none;
    padding: 0;
  }

  .resize-handle::before {
    content: "";
    position: absolute;
    inset: 0 3px;
    background: var(--border);
    transition: background 150ms ease-in-out;
  }

  .resize-handle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .resize-handle:hover::before,
  .resize-handle.dragging::before {
    background: var(--accent);
  }

  .resize-handle.near-edge::before {
    background: var(--accent-snap);
    opacity: 0.9;
  }

  .content.split > .resize-handle {
    order: 2;
  }

  .content.editor-only > :global(.editor-pane) {
    order: 1;
  }

  .content.editor-only > .resize-handle {
    order: 2;
  }

  .content.viewer-only > .resize-handle {
    order: 0;
  }

  .content.viewer-only > :global(.viewer-pane) {
    order: 1;
  }

</style>
