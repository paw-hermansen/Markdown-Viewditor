import type { EditorView } from "@codemirror/view";

interface ScrollSyncOptions {
  throttleMs?: number;
}

interface LinePosition {
  line: number;
  top: number;
}

/**
 * Shared binary search over a non-decreasing `key`: the index `i` for which
 * `(items[i], items[i + 1])` is the first pair bracketing `value` — i.e.
 * `key(items[i]) <= value <= key(items[i + 1])`, the pair the linear scans
 * used to walk to. Equals `lowerBound(value) - 1`; callers clamp `value` to
 * the first/last key first, so `i` is always a valid pair start.
 */
function findFloorBy<T>(
  items: readonly T[],
  key: (item: T) => number,
  value: number,
): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (key(items[mid]) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function createScrollSync(
  editor: EditorView,
  viewer: HTMLElement,
  options: ScrollSyncOptions = {},
) {
  const { throttleMs = 16 } = options;
  // After a sync moves pane B, ignore pane B's scroll events for this long.
  // This breaks the feedback loop (A→B→A→B→…) that caused the editor and
  // viewer to slowly drift upward by themselves. 100ms is long enough that
  // the sync-induced scroll event (fired synchronously from scrollTop
  // assignment) is always caught, yet short enough that the user doesn't
  // notice a delay when manually switching which pane they scroll.
  const SYNC_COOLDOWN = 100;

  type Direction = "viewer-to-editor" | "editor-to-viewer";
  let syncDirection: Direction | null = null;
  let lastSyncTime = 0;
  let lastEditorScrollTime = 0;
  let lastViewerScrollTime = 0;
  let rafId: number | null = null;
  let editorTrailingTimer: ReturnType<typeof setTimeout> | null = null;
  let viewerTrailingTimer: ReturnType<typeof setTimeout> | null = null;
  // While paused, both scroll handlers are no-ops. Used by Reload (and the
  // external-modification reload) to suppress sync-induced scrolls while the
  // editor and viewer are being repopulated, so a transiently clamped scroll
  // position on one pane (e.g. WebView2 clamping the editor to 0 before its
  // new height is measured) cannot propagate to the other pane and overwrite
  // its own scroll-position restore.
  let paused = false;

  function pause(): void {
    paused = true;
  }

  function resume(): void {
    if (!paused) return;
    paused = false;
    // Drop any pending trailing syncs scheduled before the pause; their
    // captured direction/snapshot may no longer match the restored layout.
    if (editorTrailingTimer) {
      clearTimeout(editorTrailingTimer);
      editorTrailingTimer = null;
    }
    if (viewerTrailingTimer) {
      clearTimeout(viewerTrailingTimer);
      viewerTrailingTimer = null;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    // Reset sync state so the first post-resume user scroll isn't mistaken
    // for a sync-induced scroll and dropped by the cooldown.
    syncDirection = null;
    lastSyncTime = 0;
  }

  function getViewerPaddingTop(): number {
    return parseFloat(getComputedStyle(viewer).paddingTop) || 0;
  }

  // The viewer's `[data-line]` tops are only re-measured when the rendered
  // DOM (or the few inputs the measurement depends on) changed — a render
  // generation bump, a scrollHeight change, or a padding change — instead of
  // `querySelectorAll` + one forced-layout `getBoundingClientRect` per
  // element on every sync frame. A generation is invalidated by the
  // MutationObserver below (any render rewrites the viewer's subtree) and by
  // `invalidateViewerCache()`, so at most one measurement pass happens per
  // render.
  interface ViewerPositionsCache {
    positions: LinePosition[];
    paddingTop: number;
    scrollHeight: number;
    generation: number;
  }
  let viewerPositionsCache: ViewerPositionsCache | null = null;
  let renderGeneration = 0;
  let viewerObserver: MutationObserver | null = null;

  function invalidateViewerCache(): void {
    renderGeneration++;
    viewerPositionsCache = null;
  }

  function getViewerLinePositions(): LinePosition[] {
    const paddingTop = getViewerPaddingTop();
    const scrollHeight = viewer.scrollHeight;
    const cache = viewerPositionsCache;
    if (
      cache &&
      cache.generation === renderGeneration &&
      cache.paddingTop === paddingTop &&
      cache.scrollHeight === scrollHeight
    ) {
      return cache.positions;
    }

    const positions: LinePosition[] = [];
    const elements = viewer.querySelectorAll("[data-line]");
    const viewerRect = viewer.getBoundingClientRect();
    const scrollTop = viewer.scrollTop;

    elements.forEach((el) => {
      const line = parseInt(el.getAttribute("data-line") || "0", 10);
      if (line > 0) {
        const rect = el.getBoundingClientRect();
        const top = rect.top - viewerRect.top + scrollTop - paddingTop;
        positions.push({ line, top });
      }
    });

    positions.sort((a, b) => a.line - b.line);
    viewerPositionsCache = {
      positions,
      paddingTop,
      scrollHeight,
      generation: renderGeneration,
    };
    return positions;
  }

  function getEditorLineAtRatio(ratio: number): number {
    const paddingTop = editor.documentPadding.top;
    const viewportHeight = editor.scrollDOM.clientHeight;
    const height =
      editor.scrollDOM.scrollTop + ratio * viewportHeight - paddingTop;
    const block = editor.lineBlockAtHeight(Math.max(0, height));
    return editor.state.doc.lineAt(block.from).number;
  }

  /**
   * Vertical offset of one source line — a single `lineBlockAt` lookup
   * instead of materializing every line's block. Identical to the old dense
   * `getEditorLinePositions()` array interpolated at this line: the array was
   * built from this very lookup per line, and interpolation at an integer
   * line key yields exactly that line's top (the end clamps match too).
   */
  function getEditorLineTop(line: number): number {
    const lineNumber = Math.max(
      1,
      Math.min(editor.state.doc.lines, Math.round(line)),
    );
    return editor.lineBlockAt(editor.state.doc.line(lineNumber).from).top;
  }

  function getEffectiveSyncRatio(
    scrollTop: number,
    viewportHeight: number,
    maxScroll: number,
  ): number {
    if (viewportHeight <= 0 || maxScroll <= 0) return 0;
    const centerRatio = 0.5;
    const halfViewport = viewportHeight / 2;
    const minRatio = Math.min(centerRatio, scrollTop / halfViewport);
    const maxRatio = Math.max(
      centerRatio,
      1 - (maxScroll - scrollTop) / halfViewport,
    );
    return Math.max(minRatio, Math.min(centerRatio, maxRatio));
  }

  function interpolatePosition(
    targetLine: number,
    positions: LinePosition[],
  ): number {
    if (positions.length === 0) return 0;
    if (positions.length === 1) return positions[0].top;

    if (targetLine <= positions[0].line) {
      return positions[0].top;
    }
    if (targetLine >= positions[positions.length - 1].line) {
      return positions[positions.length - 1].top;
    }

    const i = findFloorBy(positions, (p) => p.line, targetLine);
    const before = positions[i];
    const after = positions[i + 1];

    if (after.line === before.line) return before.top;

    const ratio = (targetLine - before.line) / (after.line - before.line);
    return before.top + ratio * (after.top - before.top);
  }

  function getLineFromPosition(
    targetTop: number,
    positions: LinePosition[],
  ): number {
    if (positions.length === 0) return 1;
    if (positions.length === 1) return positions[0].line;

    if (targetTop <= positions[0].top) {
      return positions[0].line;
    }
    if (targetTop >= positions[positions.length - 1].top) {
      return positions[positions.length - 1].line;
    }

    const i = findFloorBy(positions, (p) => p.top, targetTop);
    const before = positions[i];
    const after = positions[i + 1];

    if (after.top === before.top) return before.line;

    const ratio = (targetTop - before.top) / (after.top - before.top);
    return Math.round(before.line + ratio * (after.line - before.line));
  }

  function syncEditorToViewer(): void {
    const editorViewportHeight = editor.scrollDOM.clientHeight;
    const editorMaxScroll = Math.max(
      0,
      editor.scrollDOM.scrollHeight - editorViewportHeight,
    );
    const viewerViewportHeight = viewer.clientHeight;
    const viewerMaxScroll = Math.max(
      0,
      viewer.scrollHeight - viewerViewportHeight,
    );

    lastSyncTime = Date.now();
    syncDirection = "editor-to-viewer";

    // Direct boundary mapping: if the source pane is at its top or bottom,
    // force the target pane to the corresponding extreme. This ensures both
    // panes reach the document boundaries simultaneously regardless of
    // differing scrollHeight values.
    if (editorMaxScroll <= 0 || editor.scrollDOM.scrollTop <= 0) {
      viewer.scrollTop = 0;
      return;
    }
    if (editor.scrollDOM.scrollTop >= editorMaxScroll) {
      viewer.scrollTop = viewerMaxScroll;
      return;
    }

    const ratio = getEffectiveSyncRatio(
      editor.scrollDOM.scrollTop,
      editorViewportHeight,
      editorMaxScroll,
    );

    const editorLine = getEditorLineAtRatio(ratio);
    const viewerPositions = getViewerLinePositions();
    const viewerDocTop = interpolatePosition(editorLine, viewerPositions);
    const target =
      viewerDocTop - ratio * viewerViewportHeight + getViewerPaddingTop();

    viewer.scrollTop = Math.max(0, Math.min(target, viewerMaxScroll));
  }

  function syncViewerToEditor(): void {
    const viewerViewportHeight = viewer.clientHeight;
    const viewerMaxScroll = Math.max(
      0,
      viewer.scrollHeight - viewerViewportHeight,
    );
    const editorViewportHeight = editor.scrollDOM.clientHeight;
    const editorMaxScroll = Math.max(
      0,
      editor.scrollDOM.scrollHeight - editorViewportHeight,
    );

    lastSyncTime = Date.now();
    syncDirection = "viewer-to-editor";

    // Direct boundary mapping (same rationale as syncEditorToViewer).
    if (viewerMaxScroll <= 0 || viewer.scrollTop <= 0) {
      editor.scrollDOM.scrollTop = 0;
      return;
    }
    if (viewer.scrollTop >= viewerMaxScroll) {
      editor.scrollDOM.scrollTop = editorMaxScroll;
      return;
    }

    const ratio = getEffectiveSyncRatio(
      viewer.scrollTop,
      viewerViewportHeight,
      viewerMaxScroll,
    );

    const viewerDocTop =
      viewer.scrollTop + ratio * viewerViewportHeight - getViewerPaddingTop();
    const viewerPositions = getViewerLinePositions();
    const editorLine = getLineFromPosition(viewerDocTop, viewerPositions);
    const editorDocTop = getEditorLineTop(editorLine);
    const target =
      editorDocTop - ratio * editorViewportHeight + editor.documentPadding.top;

    editor.scrollDOM.scrollTop = Math.max(0, Math.min(target, editorMaxScroll));
  }

  function handleEditorScroll() {
    if (paused) return;
    // Block sync-induced scrolls: if the last sync was viewer-to-editor
    // (i.e., the viewer moved the editor), ignore the editor's scroll
    // events for SYNC_COOLDOWN ms. This breaks the feedback loop that
    // caused both panes to drift upward indefinitely.
    if (
      syncDirection === "viewer-to-editor" &&
      Date.now() - lastSyncTime < SYNC_COOLDOWN
    ) {
      return;
    }

    syncDirection = "editor-to-viewer";

    const now = Date.now();
    if (now - lastEditorScrollTime < throttleMs) {
      // Throttled — schedule a trailing sync to ensure we don't miss the
      // final position after the last scroll event in a burst.
      if (editorTrailingTimer) clearTimeout(editorTrailingTimer);
      editorTrailingTimer = setTimeout(() => {
        editorTrailingTimer = null;
        if (syncDirection !== "editor-to-viewer") return;
        syncEditorToViewer();
      }, throttleMs);
      return;
    }
    lastEditorScrollTime = now;

    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (syncDirection !== "editor-to-viewer") return;
      syncEditorToViewer();
    });
  }

  function handleViewerScroll() {
    if (paused) return;
    // Block sync-induced scrolls: if the last sync was editor-to-viewer
    // (i.e., the editor moved the viewer), ignore the viewer's scroll
    // events for SYNC_COOLDOWN ms.
    if (
      syncDirection === "editor-to-viewer" &&
      Date.now() - lastSyncTime < SYNC_COOLDOWN
    ) {
      return;
    }

    syncDirection = "viewer-to-editor";

    const now = Date.now();
    if (now - lastViewerScrollTime < throttleMs) {
      // Throttled — schedule a trailing sync to catch the final position.
      if (viewerTrailingTimer) clearTimeout(viewerTrailingTimer);
      viewerTrailingTimer = setTimeout(() => {
        viewerTrailingTimer = null;
        if (syncDirection !== "viewer-to-editor") return;
        syncViewerToEditor();
      }, throttleMs);
      return;
    }
    lastViewerScrollTime = now;

    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (syncDirection !== "viewer-to-editor") return;
      syncViewerToEditor();
    });
  }

  editor.scrollDOM.addEventListener("scroll", handleEditorScroll, {
    passive: true,
  });
  viewer.addEventListener("scroll", handleViewerScroll, { passive: true });

  // Render signal for the viewer-positions cache: every render rewrites the
  // viewer's subtree, so any mutation bumps the generation and forces one
  // re-measurement. `invalidateViewerCache()` is the explicit hook for the
  // same thing (the Viewer's `onRendered` can call it); where no
  // MutationObserver can attach, the scrollHeight/padding keys inside
  // `getViewerLinePositions` still break cache staleness.
  if (typeof MutationObserver === "function") {
    try {
      viewerObserver = new MutationObserver(() => {
        invalidateViewerCache();
      });
      viewerObserver.observe(viewer, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
      });
    } catch {
      viewerObserver = null;
    }
  }

  return {
    destroy() {
      editor.scrollDOM.removeEventListener("scroll", handleEditorScroll);
      viewer.removeEventListener("scroll", handleViewerScroll);
      viewerObserver?.disconnect();

      if (rafId) cancelAnimationFrame(rafId);
      if (editorTrailingTimer) clearTimeout(editorTrailingTimer);
      if (viewerTrailingTimer) clearTimeout(viewerTrailingTimer);
    },
    pause,
    resume,
    invalidateViewerCache,
  };
}
