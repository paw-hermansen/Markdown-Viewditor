/**
 * Viewport scroll anchoring.
 *
 * A `ViewportAnchor` pins a document position — the source line (editor)
 * or rendered `[data-line]` block (viewer) at the scroller's vertical
 * middle — as a line number plus a fraction within that line's block. It
 * is the shared coordinate between three flows:
 *
 *   - zoom changes (webview page zoom): the content above the anchor
 *     re-flows — long lines re-wrap, fit-to-width diagrams shrink — so the
 *     preserved scrollTop lands elsewhere (see zoom.svelte.ts);
 *   - tab switches: each parked tab remembers its anchor and both panes
 *     are restored from it when the tab comes back;
 *   - view-mode switches: the hidden pane's scroll is stale (and `display:
 *     none` resets it), so the anchor is captured from the visible pane
 *     and restored into the pane that becomes visible.
 *
 * WebKit's page zoom preserves `scrollTop` in CSS px exactly, which is why
 * the anchor is line-based rather than a pixel offset: line heights change
 * when lines re-wrap and when rendered blocks resize, but "this line at
 * the middle" survives both.
 */

import type { EditorView } from "@codemirror/view";

/** A line/block position at a fraction of the viewport's vertical middle. */
export interface ViewportAnchor {
  /** Source line number (editor) or `data-line` value (viewer). */
  line: number;
  /** Position of the anchor point within its line/block, 0..1. */
  fraction: number;
}

/** Capture/restore pair invoked around a zoom change (see zoom.svelte.ts). */
export interface ZoomScrollAnchor {
  capture(): void;
  restore(): void;
}

/**
 * Pure scroll math: put `fraction` of the anchor block at the viewport's
 * vertical middle, clamped to the scroll range.
 */
export function scrollTopForAnchor(input: {
  anchorTop: number;
  anchorHeight: number;
  fraction: number;
  viewportHeight: number;
  maxScrollTop: number;
}): number {
  const target =
    input.anchorTop +
    input.fraction * input.anchorHeight -
    input.viewportHeight / 2;
  return Math.min(Math.max(target, 0), Math.max(0, input.maxScrollTop));
}

/** Fraction (0..1) of `viewportCenter` within a block, clamped. */
export function fractionWithinBlock(
  viewportCenter: number,
  blockTop: number,
  blockHeight: number,
): number {
  if (blockHeight <= 0) return 0;
  return Math.min(1, Math.max(0, (viewportCenter - blockTop) / blockHeight));
}

// ---------------------------------------------------------------------------
// Editor (CodeMirror) anchors
// ---------------------------------------------------------------------------

/**
 * The CodeMirror line at the scroller's vertical middle. The line's height
 * changes when lines re-wrap, so the fraction within the line (not a pixel
 * offset) is what makes the anchor stable across reflows.
 */
export function captureEditorAnchor(
  view: EditorView | undefined,
): ViewportAnchor | null {
  if (!view) return null;
  const sc = view.scrollDOM;
  const centerY = sc.scrollTop + sc.clientHeight / 2;
  const block = view.lineBlockAtHeight(centerY);
  return {
    line: view.state.doc.lineAt(block.from).number,
    fraction: fractionWithinBlock(centerY, block.top, block.height),
  };
}

/**
 * Put `anchor`'s line at the editor's viewport middle. Resolves once the
 * position has been applied: CodeMirror measures its layout asynchronously,
 * so the target scrollTop is computed and applied on the next frame and
 * re-applied on the frame after that — an immediate assignment is clamped
 * to 0 on WebView2 while the new content height is still unmeasured (see
 * Editor.applyContent).
 */
export function restoreEditorAnchor(
  view: EditorView | undefined,
  anchor: ViewportAnchor | null,
): Promise<void> {
  if (!view || !anchor) return Promise.resolve();
  // Line heights change when lines re-wrap; let CodeMirror re-measure
  // before reading the new block geometry.
  view.requestMeasure();
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      const apply = () => {
        const sc = view.scrollDOM;
        const doc = view.state.doc;
        const line = Math.min(Math.max(anchor.line, 1), doc.lines);
        const block = view.lineBlockAt(doc.line(line).from);
        sc.scrollTop = scrollTopForAnchor({
          anchorTop: block.top,
          anchorHeight: block.height,
          fraction: anchor.fraction,
          viewportHeight: sc.clientHeight,
          maxScrollTop: sc.scrollHeight - sc.clientHeight,
        });
      };
      apply();
      requestAnimationFrame(() => {
        apply();
        resolve();
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Viewer anchors
// ---------------------------------------------------------------------------

function viewerBlocks(viewer: HTMLElement): HTMLElement[] {
  return Array.from(viewer.querySelectorAll<HTMLElement>("[data-line]"));
}

/** Content offset of an element in the viewer's scrollTop coordinates. */
function viewerContentTop(viewer: HTMLElement, el: HTMLElement): number {
  return (
    el.getBoundingClientRect().top -
    viewer.getBoundingClientRect().top +
    viewer.scrollTop
  );
}

/** The last block starting at or above `position`, else the first. */
function blockAtPosition(
  viewer: HTMLElement,
  position: number,
): HTMLElement | undefined {
  const els = viewerBlocks(viewer);
  let best: HTMLElement | undefined;
  for (const el of els) {
    if (viewerContentTop(viewer, el) <= position) best = el;
    else break;
  }
  return best ?? els[0];
}

/** The block whose `data-line` is closest to (but not after) `line`. */
export function blockForLine(
  viewer: HTMLElement,
  line: number,
): HTMLElement | undefined {
  const els = viewerBlocks(viewer);
  let best: HTMLElement | undefined;
  for (const el of els) {
    if (Number(el.dataset.line ?? 0) <= line) best = el;
    else break;
  }
  return best ?? els[0];
}

/**
 * The rendered `[data-line]` block at the viewer's vertical middle (the
 * same coordinate convention as scroll-sync.ts). Null when the viewer is
 * absent or nothing is anchored.
 */
export function captureViewerAnchor(
  viewer: HTMLElement | undefined,
): ViewportAnchor | null {
  if (!viewer) return null;
  const center = viewer.scrollTop + viewer.clientHeight / 2;
  const el = blockAtPosition(viewer, center);
  if (!el) return null;
  return {
    line: Number(el.dataset.line ?? 0),
    fraction: fractionWithinBlock(
      center,
      viewerContentTop(viewer, el),
      el.getBoundingClientRect().height,
    ),
  };
}

/** Put `anchor`'s block at the viewer's viewport middle. */
export function restoreViewerAnchor(
  viewer: HTMLElement | undefined,
  anchor: ViewportAnchor | null,
): void {
  if (!viewer || !anchor) return;
  const el = blockForLine(viewer, anchor.line);
  if (!el) return;
  viewer.scrollTop = scrollTopForAnchor({
    anchorTop: viewerContentTop(viewer, el),
    anchorHeight: el.getBoundingClientRect().height,
    fraction: anchor.fraction,
    viewportHeight: viewer.clientHeight,
    maxScrollTop: viewer.scrollHeight - viewer.clientHeight,
  });
}

// ---------------------------------------------------------------------------
// Zoom-change wrappers
// ---------------------------------------------------------------------------

/**
 * Editor anchor capture/restore pair for one zoom change. Thin wrapper over
 * `captureEditorAnchor` / `restoreEditorAnchor`.
 */
export function createEditorScrollAnchor(
  getView: () => EditorView | undefined,
): ZoomScrollAnchor {
  let saved: ViewportAnchor | null = null;

  return {
    capture() {
      saved = captureEditorAnchor(getView());
    },
    restore() {
      const anchor = saved;
      saved = null;
      void restoreEditorAnchor(getView(), anchor);
    },
  };
}

/**
 * Viewer anchor capture/restore pair for one zoom change. Thin wrapper over
 * `captureViewerAnchor` / `restoreViewerAnchor`.
 */
export function createViewerScrollAnchor(
  getViewer: () => HTMLElement | undefined,
): ZoomScrollAnchor {
  let saved: ViewportAnchor | null = null;

  return {
    capture() {
      saved = captureViewerAnchor(getViewer());
    },
    restore() {
      const anchor = saved;
      saved = null;
      restoreViewerAnchor(getViewer(), anchor);
    },
  };
}
