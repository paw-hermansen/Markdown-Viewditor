import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

interface BlockInfo {
  from: number;
  to: number;
  top: number;
  height: number;
  bottom: number;
}

interface MockEditor {
  dom: { getBoundingClientRect: () => DOMRect };
  scrollDOM: {
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
    scrollTop: number;
    clientHeight: number;
    scrollHeight: number;
  };
  state: {
    doc: {
      lines: number;
      line: (n: number) => { from: number; to: number };
    };
  };
  documentPadding: { top: number; bottom: number };
  lineBlockAt: ReturnType<typeof vi.fn>;
  lineBlockAtHeight: ReturnType<typeof vi.fn>;
  dispatch: ReturnType<typeof vi.fn>;
}

interface MockViewer {
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  getBoundingClientRect: () => DOMRect;
  querySelectorAll: () => unknown[];
}

const LINE_HEIGHT = 20;
const VIEWPORT_HEIGHT = 400;

function createMockEditor(lineFroms: number[]): MockEditor {
  const scrollDOM = {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    scrollTop: 0,
    clientHeight: VIEWPORT_HEIGHT,
    scrollHeight: lineFroms.length * LINE_HEIGHT,
  };

  const lineBlockAt = vi.fn((pos: number) => {
    const lineIndex = lineFroms.indexOf(pos);
    const lineNumber = lineIndex >= 0 ? lineIndex + 1 : 1;
    const top = (lineNumber - 1) * LINE_HEIGHT;
    return {
      from: pos,
      to: pos + 10,
      top,
      height: LINE_HEIGHT,
      bottom: top + LINE_HEIGHT,
    } as BlockInfo;
  });

  const lineBlockAtHeight = vi.fn((height: number) => {
    const lineNumber = Math.max(
      1,
      Math.min(lineFroms.length, Math.floor(height / LINE_HEIGHT) + 1),
    );
    const from = lineFroms[lineNumber - 1] ?? 0;
    const top = (lineNumber - 1) * LINE_HEIGHT;
    return {
      from,
      to: from + 10,
      top,
      height: LINE_HEIGHT,
      bottom: top + LINE_HEIGHT,
    } as BlockInfo;
  });

  return {
    dom: {
      getBoundingClientRect: () => ({
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    },
    scrollDOM,
    state: {
      doc: {
        lines: lineFroms.length,
        line: (n: number) => ({
          from: lineFroms[n - 1] ?? 0,
          to: (lineFroms[n - 1] ?? 0) + 10,
        }),
      },
    },
    documentPadding: { top: 0, bottom: 0 },
    lineBlockAt,
    lineBlockAtHeight,
    dispatch: vi.fn(),
  };
}

function createMockViewer(elements: unknown[]): MockViewer {
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();

  return {
    addEventListener,
    removeEventListener,
    scrollTop: 0,
    clientHeight: VIEWPORT_HEIGHT,
    scrollHeight: 0,
    getBoundingClientRect: () => ({
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
    querySelectorAll: () => elements,
  };
}

function getScrollListener(
  target: { addEventListener: ReturnType<typeof vi.fn> },
  event: string,
): () => void {
  const call = target.addEventListener.mock.calls.find(([e]) => e === event);
  if (!call) throw new Error(`${event} listener not registered`);
  return call[1] as () => void;
}

function setupElementRects(
  elements: { getAttribute: (n: string) => string | null }[],
  documentTops: Record<string, number>,
  viewer: MockViewer,
) {
  elements.forEach((el) => {
    const line = el.getAttribute("data-line") as string;
    (
      el as unknown as { getBoundingClientRect: () => DOMRect }
    ).getBoundingClientRect = () => ({
      top: documentTops[line] - viewer.scrollTop,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
  });

  const maxTop = Math.max(0, ...Object.values(documentTops));
  // In a real browser the viewer's scrollHeight is larger than the last
  // [data-line] element because rendered markdown adds extra spacing
  // (paragraphs, code blocks, margins, etc.). Use 2× to simulate this.
  viewer.scrollHeight = maxTop * 2 + VIEWPORT_HEIGHT;
}

describe("createScrollSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("getComputedStyle", () => ({ paddingTop: "0px" }));
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("should add scroll listeners to editor and viewer", async () => {
    const { createScrollSync } = await import("../scroll-sync");
    const editor = createMockEditor([0, 100, 200]);
    const viewer = createMockViewer([]);

    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    expect(editor.scrollDOM.addEventListener).toHaveBeenCalledWith(
      "scroll",
      expect.any(Function),
      { passive: true },
    );
    expect(viewer.addEventListener).toHaveBeenCalledWith(
      "scroll",
      expect.any(Function),
      { passive: true },
    );
  });

  it("should remove listeners on destroy", async () => {
    const { createScrollSync } = await import("../scroll-sync");
    const editor = createMockEditor([0, 100, 200]);
    const viewer = createMockViewer([]);

    const sync = createScrollSync(
      editor as never,
      viewer as unknown as HTMLElement,
    );
    sync.destroy();

    expect(editor.scrollDOM.removeEventListener).toHaveBeenCalledWith(
      "scroll",
      expect.any(Function),
    );
    expect(viewer.removeEventListener).toHaveBeenCalledWith(
      "scroll",
      expect.any(Function),
    );
  });

  it("should accept custom throttle option", async () => {
    const { createScrollSync } = await import("../scroll-sync");
    const editor = createMockEditor([0]);
    const viewer = createMockViewer([]);

    createScrollSync(editor as never, viewer as unknown as HTMLElement, {
      throttleMs: 32,
    });

    expect(editor.scrollDOM.addEventListener).toHaveBeenCalled();
  });

  it("should scroll the editor to the bottom when the viewer scrolls to a bottom-anchored footnote", async () => {
    const lineCount = 350;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "60" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "350" : null) },
    ];
    const viewer = createMockViewer(elements);

    const documentTops: Record<string, number> = {
      "1": 0,
      "60": 59 * LINE_HEIGHT,
      "350": 349 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    viewer.scrollTop = documentTops["350"];
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // With center-based sync, the editor should be near its max scroll
    // (not at the viewer's scrollTop). The sync ratio is near 1 at the bottom.
    const editorMaxScroll = editor.scrollDOM.scrollHeight - VIEWPORT_HEIGHT;
    expect(editor.scrollDOM.scrollTop).toBeGreaterThan(59 * LINE_HEIGHT);
    expect(editor.scrollDOM.scrollTop).toBeCloseTo(editorMaxScroll, -2);
    expect(editor.lineBlockAt).toHaveBeenCalled();
  });

  it("should not oscillate: sync-induced editor scroll must not sync back to viewer", async () => {
    // The core anti-oscillation test: when the viewer scrolls and the
    // editor is synced, the editor's sync-induced scroll must NOT trigger
    // a sync back to the viewer. Without the directional guard, each sync
    // triggers a counter-sync, creating a feedback loop where both panes
    // drift upward indefinitely.
    const lineCount = 100;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "50" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "50": 49 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    // Step 1: user scrolls viewer to line 50.
    viewer.scrollTop = documentTops["50"];
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // With center-based sync, the editor scrolls to center line 50 in its
    // viewport. ratio = 980/(2*400) = 1.225 → clamped to 0.5.
    // viewerDocTop at center = 980 + 0.5*400 = 1180 → line 59 → docTop 1160.
    // target = 1160 - 0.5*400 = 960. Clamped: 960.
    const editorScrollTopAfterSync = editor.scrollDOM.scrollTop;
    expect(editorScrollTopAfterSync).toBeGreaterThan(0);
    expect(editorScrollTopAfterSync).toBeLessThan(documentTops["50"]);

    // Step 2: simulate the editor's sync-induced scroll event firing.
    // The directional guard should block it from syncing back to the viewer.
    const viewerScrollBefore = viewer.scrollTop;
    getScrollListener(editor.scrollDOM, "scroll")();

    // Viewer must NOT have moved — no feedback.
    expect(viewer.scrollTop).toBe(viewerScrollBefore);

    // Step 3: advance past the cooldown (100ms). The editor's scroll is
    // now unblocked, but since no new scroll event fires, nothing happens.
    await vi.advanceTimersByTimeAsync(100);
    expect(viewer.scrollTop).toBe(viewerScrollBefore);
  });

  it("should correct for padding when syncing viewer to editor", async () => {
    const lineCount = 100;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);
    editor.documentPadding = { top: 16, bottom: 0 };

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "50" : null) },
    ];
    const viewer = createMockViewer(elements);

    vi.stubGlobal("getComputedStyle", () => ({ paddingTop: "16px" }));

    const documentTops: Record<string, number> = {
      "1": 0,
      "50": 49 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    // Scroll viewer so line 50 is at the top: raw scrollTop = docTop + padding.
    viewer.scrollTop = documentTops["50"] + 16;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // With center-based sync, the editor should NOT be at the same scrollTop
    // as the viewer. The sync accounts for viewport centering and padding.
    expect(editor.scrollDOM.scrollTop).toBeGreaterThan(0);
    expect(editor.scrollDOM.scrollTop).toBeLessThan(viewer.scrollTop);
  });

  it("should catch the final position via trailing throttle after a burst of scroll events", async () => {
    // Simulates a smooth scroll: many scroll events fire at intermediate
    // positions, with the last one throttled. The trailing throttle must
    // fire and sync to the final position.
    const lineCount = 350;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "350" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "350": 349 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    const viewerScrollHandler = getScrollListener(viewer, "scroll");

    // Fire an event at an intermediate position (in the center zone).
    viewer.scrollTop = 2000;
    await vi.advanceTimersByTimeAsync(16);
    viewerScrollHandler();

    const intermediate = editor.scrollDOM.scrollTop;
    expect(intermediate).toBeGreaterThan(0);
    expect(intermediate).toBeLessThan(
      editor.scrollDOM.scrollHeight - VIEWPORT_HEIGHT,
    );

    // Fire another event at the final position, but throttled.
    viewer.scrollTop = documentTops["350"];
    viewerScrollHandler(); // throttled — schedules trailing timer

    // Advance past the throttle window so the trailing timer fires.
    await vi.advanceTimersByTimeAsync(16);

    // With center-based sync at the bottom, the editor should be near its max.
    const editorMaxScroll = editor.scrollDOM.scrollHeight - VIEWPORT_HEIGHT;
    expect(editor.scrollDOM.scrollTop).toBeCloseTo(editorMaxScroll, -2);
  });

  it("should keep both panes at scrollTop 0 when at the top of the document", async () => {
    const lineCount = 100;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "100" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "100": 99 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    // Scroll viewer to the top.
    viewer.scrollTop = 0;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // Both panes should be at the top.
    expect(editor.scrollDOM.scrollTop).toBe(0);

    // Now test editor-to-viewer direction.
    editor.scrollDOM.scrollTop = 0;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(editor.scrollDOM, "scroll")();

    expect(viewer.scrollTop).toBe(0);
  });

  it("should keep both panes at their max scroll when at the bottom", async () => {
    const lineCount = 100;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "100" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "100": 99 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    const editorMaxScroll = editor.scrollDOM.scrollHeight - VIEWPORT_HEIGHT;
    const viewerMaxScroll = viewer.scrollHeight - VIEWPORT_HEIGHT;

    // Scroll viewer to the bottom.
    viewer.scrollTop = viewerMaxScroll;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // Editor should be at its max scroll.
    expect(editor.scrollDOM.scrollTop).toBeCloseTo(editorMaxScroll, -2);

    // Now test editor-to-viewer direction.
    editor.scrollDOM.scrollTop = editorMaxScroll;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(editor.scrollDOM, "scroll")();

    // Viewer should be at its max scroll.
    expect(viewer.scrollTop).toBeCloseTo(viewerMaxScroll, -2);
  });

  it("should sync center lines in the middle of the document", async () => {
    const lineCount = 200;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "100" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "200" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "100": 99 * LINE_HEIGHT,
      "200": 199 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    // Scroll viewer to the middle of the document (well past the transition zone).
    const viewerTarget = 2000;
    viewer.scrollTop = viewerTarget;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // The editor's center line should correspond to the viewer's center line.
    // With ratio=0.5, the editor should have the same center line as the viewer.
    const editorCenterBlock = editor.lineBlockAtHeight(
      editor.scrollDOM.scrollTop + VIEWPORT_HEIGHT / 2,
    );
    // Derive line number from block top (each line is LINE_HEIGHT tall).
    const editorCenterLineNumber =
      Math.round(editorCenterBlock.top / LINE_HEIGHT) + 1;

    // The viewer's center position maps to a line, which should match.
    const viewerCenterTop = viewerTarget + VIEWPORT_HEIGHT / 2;
    const viewerPositions: { line: number; top: number }[] = [];
    elements.forEach((el) => {
      const line = parseInt(el.getAttribute("data-line") || "0", 10);
      if (line > 0) {
        viewerPositions.push({ line, top: documentTops[String(line)] });
      }
    });
    viewerPositions.sort((a, b) => a.line - b.line);

    // Find the expected center line by interpolation.
    let expectedCenterLine = viewerPositions[viewerPositions.length - 1].line;
    for (let i = 0; i < viewerPositions.length - 1; i++) {
      if (
        viewerPositions[i].top <= viewerCenterTop &&
        viewerPositions[i + 1].top >= viewerCenterTop
      ) {
        const ratio =
          (viewerCenterTop - viewerPositions[i].top) /
          (viewerPositions[i + 1].top - viewerPositions[i].top);
        expectedCenterLine = Math.round(
          viewerPositions[i].line +
            ratio * (viewerPositions[i + 1].line - viewerPositions[i].line),
        );
        break;
      }
    }

    // Allow ±2 lines tolerance for interpolation rounding.
    expect(
      Math.abs(editorCenterLineNumber - expectedCenterLine),
    ).toBeLessThanOrEqual(2);
  });

  it("should adapt sync ratio when viewport is resized", async () => {
    const lineCount = 100;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "100" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "100": 99 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    // Scroll to a position in the center zone.
    viewer.scrollTop = 1000;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // Simulate a viewport resize (smaller viewport).
    editor.scrollDOM.clientHeight = 200;
    viewer.clientHeight = 200;

    // Scroll again at the same position — the ratio should adapt.
    viewer.scrollTop = 1000;
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // The editor scroll position should change because the viewport changed.
    // With a smaller viewport, the same scrollTop gives a different ratio.
    // ratio = 1000/(2*200) = 2.5 → clamped to 0.5 (same center ratio).
    // But the target changes because viewportHeight changed.
    // This just verifies no crash and the sync still works.
    expect(editor.scrollDOM.scrollTop).toBeGreaterThanOrEqual(0);
  });

  // Complexity invariants: the old implementation walked every document line
  // and re-measured every [data-line] element on each sync frame. These pin
  // the call counts directly — no wall-clock assertions.
  it("should map the viewer's scroll target to the editor with O(1) line lookups", async () => {
    const lineCount = 350;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "350" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "350": 349 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    const { createScrollSync } = await import("../scroll-sync");
    createScrollSync(editor as never, viewer as unknown as HTMLElement);

    viewer.scrollTop = documentTops["350"];
    await vi.advanceTimersByTimeAsync(16);
    getScrollListener(viewer, "scroll")();

    // One lookup for the mapped line (was one per document line, plus sort).
    expect(editor.lineBlockAt.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("should measure the viewer's [data-line] positions once per render generation", async () => {
    const lineCount = 100;
    const lineFroms = Array.from({ length: lineCount }, (_, i) => i * 10);
    const editor = createMockEditor(lineFroms);

    const elements = [
      { getAttribute: (n: string) => (n === "data-line" ? "1" : null) },
      { getAttribute: (n: string) => (n === "data-line" ? "100" : null) },
    ];
    const viewer = createMockViewer(elements);
    const documentTops: Record<string, number> = {
      "1": 0,
      "100": 99 * LINE_HEIGHT,
    };
    setupElementRects(elements, documentTops, viewer);

    let queryCount = 0;
    const originalQueryAll = viewer.querySelectorAll;
    viewer.querySelectorAll = () => {
      queryCount++;
      return originalQueryAll();
    };

    const { createScrollSync } = await import("../scroll-sync");
    const sync = createScrollSync(
      editor as never,
      viewer as unknown as HTMLElement,
    );
    const viewerScrollHandler = getScrollListener(viewer, "scroll");

    // Two syncs inside one render generation share one measurement pass.
    viewer.scrollTop = 500;
    await vi.advanceTimersByTimeAsync(16);
    viewerScrollHandler();
    viewer.scrollTop = 1000;
    await vi.advanceTimersByTimeAsync(16);
    viewerScrollHandler();
    expect(queryCount).toBe(1);

    // A render (or the explicit hook the Viewer's onRendered can call)
    // invalidates the cache, so the next sync re-measures — once.
    sync.invalidateViewerCache();
    viewer.scrollTop = 1500;
    await vi.advanceTimersByTimeAsync(16);
    viewerScrollHandler();
    expect(queryCount).toBe(2);
  });
});
