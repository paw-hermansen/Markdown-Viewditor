// @vitest-environment jsdom
import { render, screen, waitFor, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Viewer from "../Viewer.svelte";
import { viewerState } from "$lib/stores/viewer.svelte";
import { settingsState } from "$lib/stores/settings.svelte";
import { toastState, dismissAll } from "$lib/stores/toast.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";

const {
  mockFileState,
  mockRenderMarkdown,
  mockOpenUrl,
  mockOpenPath,
  mockSyncViewerBackground,
  mockWriteText,
  mockSampleVisualTheme,
  mockSaveVisualPngFile,
} = vi.hoisted(() => ({
  mockFileState: { currentFile: "/home/user/test.md" },
  mockRenderMarkdown: vi.fn().mockResolvedValue({
    html: "<h1>Hello World</h1><p>Test content</p>",
    frontmatter: null,
  }),
  mockOpenUrl: vi.fn().mockResolvedValue(undefined),
  mockOpenPath: vi.fn().mockResolvedValue(undefined),
  mockSyncViewerBackground: vi.fn(),
  mockWriteText: vi.fn().mockResolvedValue(undefined),
  mockSampleVisualTheme: vi.fn(() => ({
    inkColor: "rgb(1, 2, 3)",
    backgroundColor: "rgb(4, 5, 6)",
  })),
  mockSaveVisualPngFile: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: mockWriteText,
}));

vi.mock(
  "$lib/stores/viewer.svelte",
  () => import("./viewer-state-mock.svelte"),
);

vi.mock("$lib/stores/file.svelte", () => ({
  fileState: mockFileState,
}));

vi.mock("$lib/utils/markdown", () => ({
  renderMarkdown: mockRenderMarkdown,
  syncViewerBackground: mockSyncViewerBackground,
}));

vi.mock("$lib/export/visual-download", () => ({
  sampleVisualTheme: mockSampleVisualTheme,
  saveVisualPngFile: mockSaveVisualPngFile,
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: mockOpenUrl,
  openPath: mockOpenPath,
}));

// $lib/utils/path is deliberately NOT mocked: the link-click tests exercise
// the real resolveLink chain (verbatim `\\?\` prefix stripping included).

describe("Viewer", () => {
  const originalGetBoundingClientRect =
    HTMLElement.prototype.getBoundingClientRect;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    dismissAll();
    mockRenderMarkdown.mockReset().mockResolvedValue({
      html: "<h1>Hello World</h1><p>Test content</p>",
      frontmatter: null,
    });
    mockWriteText.mockReset().mockResolvedValue(undefined);
    viewerState.theme = "github-dark";
    mockFileState.currentFile = "/home/user/test.md";
  });

  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  function makeRect(top: number, bottom: number): DOMRect {
    return {
      x: 0,
      y: top,
      top,
      bottom,
      left: 0,
      right: 0,
      width: 0,
      height: bottom - top,
      toJSON: () => ({}),
    } as DOMRect;
  }

  // Simulate layout: the viewer container's top edge sits at y=100 and the
  // data-line="5" paragraph's screen position responds to scroll changes.
  function stubAnchorRects(getParaTop: () => number) {
    HTMLElement.prototype.getBoundingClientRect = function (
      this: HTMLElement,
    ): DOMRect {
      if (this.classList.contains("viewer-container")) {
        return makeRect(100, 600);
      }
      if (this.getAttribute("data-line") === "5") {
        const top = getParaTop();
        return makeRect(top, top + 20);
      }
      return originalGetBoundingClientRect.call(this);
    };
  }

  it("renders markdown content as HTML after debounce", async () => {
    render(Viewer, { props: { content: "# Hello World" } });
    await vi.advanceTimersByTimeAsync(200);
    expect(mockRenderMarkdown).toHaveBeenCalledWith(
      "# Hello World",
      "/home/user/test.md",
      // The heavy-work reporter: the Mermaid pre-render pass raises the
      // busy overlay through it for 2+ cache-missing diagrams.
      {
        onHeavyRenderWork: expect.any(Function),
        collectCodeBlocks: true,
        collectVisuals: true,
      },
    );
  });

  it("fires onRendered after each committed render", async () => {
    const onRendered = vi.fn();
    const { rerender } = render(Viewer, {
      props: { content: "# Hello World", onRendered },
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(onRendered).toHaveBeenCalledTimes(1);

    await rerender({ content: "# Changed" });
    await vi.advanceTimersByTimeAsync(200);
    expect(onRendered).toHaveBeenCalledTimes(2);
  });

  it("calls onViewerReady with viewer element", async () => {
    const onViewerReady = vi.fn();
    render(Viewer, { props: { content: "# Test", onViewerReady } });
    await waitFor(() => {
      expect(onViewerReady).toHaveBeenCalledWith(expect.any(HTMLDivElement));
    });
  });

  it("derives the app background (--viewer-bg) once mounted", async () => {
    // The theme background copy must happen here, not from a startup rAF:
    // see syncViewerBackground in utils/markdown.ts.
    render(Viewer, { props: { content: "# Hello" } });
    await waitFor(() => {
      expect(mockSyncViewerBackground).toHaveBeenCalled();
    });
  });

  it("renders immediately on first load, debounces subsequent changes", async () => {
    const { rerender } = render(Viewer, { props: { content: "initial" } });
    // First render is immediate — no debounce.
    await vi.advanceTimersByTimeAsync(0);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);

    // Subsequent content changes are debounced by 150 ms.
    rerender({ content: "updated" });
    await vi.advanceTimersByTimeAsync(50);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(150);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(2);
  });

  it("waitForRender waits for an initial render and the DOM flush", async () => {
    let resolveInitial!: (result: { html: string; frontmatter: null }) => void;
    const initialRender = new Promise<{
      html: string;
      frontmatter: null;
    }>((resolve) => {
      resolveInitial = resolve;
    });
    mockRenderMarkdown.mockImplementationOnce(() => initialRender);

    const view = render(Viewer, { props: { content: "initial" } });
    let ready = false;
    const renderReady = view.component.waitForRender().then(() => {
      ready = true;
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(ready).toBe(false);
    expect(
      screen.queryByText("Delayed initial render"),
    ).not.toBeInTheDocument();

    resolveInitial({
      html: "<p>Delayed initial render</p>",
      frontmatter: null,
    });
    await renderReady;

    expect(screen.getByText("Delayed initial render")).toBeInTheDocument();
  });

  it("does not let a stale initial render replace newer content", async () => {
    let resolveInitial!: (result: { html: string; frontmatter: null }) => void;
    const initialRender = new Promise<{
      html: string;
      frontmatter: null;
    }>((resolve) => {
      resolveInitial = resolve;
    });
    mockRenderMarkdown
      .mockImplementationOnce(() => initialRender)
      .mockResolvedValueOnce({
        html: "<p>Current content</p>",
        frontmatter: null,
      });

    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);

    view.rerender({ content: "current" });
    await view.component.waitForRender();
    expect(screen.getByText("Current content")).toBeInTheDocument();

    resolveInitial({ html: "<p>Stale content</p>", frontmatter: null });
    await vi.advanceTimersByTimeAsync(0);

    expect(screen.getByText("Current content")).toBeInTheDocument();
    expect(screen.queryByText("Stale content")).not.toBeInTheDocument();
  });

  it("renders frontmatter card when present", async () => {
    mockRenderMarkdown.mockResolvedValueOnce({
      html: "<p>Content</p>",
      frontmatter: { name: "test-skill", description: "A test skill" },
    });
    render(Viewer, {
      props: { content: "---\nname: test-skill\n---\nContent" },
    });
    await vi.advanceTimersByTimeAsync(0);
    await waitFor(() => {
      expect(screen.getByText("test-skill")).toBeInTheDocument();
      expect(screen.getByText("Skill")).toBeInTheDocument();
    });
  });

  it("renders regular frontmatter when name/description not both present", async () => {
    mockRenderMarkdown.mockResolvedValueOnce({
      html: "<p>Content</p>",
      frontmatter: { license: "MIT" },
    });
    render(Viewer, { props: { content: "---\nlicense: MIT\n---\nContent" } });
    await vi.advanceTimersByTimeAsync(0);
    await waitFor(() => {
      expect(screen.getByText("MIT")).toBeInTheDocument();
    });
    expect(screen.queryByText("Frontmatter")).not.toBeInTheDocument();
    expect(screen.queryByText("Skill")).not.toBeInTheDocument();
  });

  it("forceRender recreates the DOM even when the HTML is unchanged", async () => {
    const view = render(Viewer, { props: { content: "# Hello World" } });
    await vi.advanceTimersByTimeAsync(0);
    await waitFor(() => {
      expect(screen.getByText("Hello World")).toBeInTheDocument();
    });

    const heading = screen.getByText("Hello World");
    heading.setAttribute("data-marker", "stale");

    await view.component.forceRender();

    const recreated = screen.getByText("Hello World");
    expect(recreated).not.toBe(heading);
    expect(recreated.hasAttribute("data-marker")).toBe(false);
  });

  it("forceRender restores the scroll position", async () => {
    const view = render(Viewer, { props: { content: "# Hello World" } });
    await vi.advanceTimersByTimeAsync(0);
    await waitFor(() => {
      expect(screen.getByText("Hello World")).toBeInTheDocument();
    });

    const container = document.querySelector(
      ".viewer-container",
    ) as HTMLDivElement;
    container.scrollTop = 123;

    await view.component.forceRender();

    expect(container.scrollTop).toBe(123);
  });

  it("forceRender appends a cache-busting parameter to external and local image URLs", async () => {
    mockRenderMarkdown.mockResolvedValue({
      html:
        '<p><img src="https://picsum.photos/128" alt="pic"></p>' +
        '<p><img src="localimg://localhost/img.png" alt="local"></p>' +
        '<p><img src="https://example.com/a.png?x=1" alt="has-query"></p>',
      frontmatter: null,
    });
    const view = render(Viewer, { props: { content: "images" } });
    await vi.advanceTimersByTimeAsync(0);

    const renderDone = view.component.forceRender();
    await vi.advanceTimersByTimeAsync(2100);
    await renderDone;

    const imgs = document.querySelectorAll("img");
    expect(imgs[0].getAttribute("src")).toMatch(
      /^https:\/\/picsum\.photos\/128\?_r=\d+$/,
    );
    expect(imgs[1].getAttribute("src")).toMatch(
      /^localimg:\/\/localhost\/img\.png\?_r=\d+$/,
    );
    expect(imgs[2].getAttribute("src")).toMatch(
      /^https:\/\/example\.com\/a\.png\?x=1&_r=\d+$/,
    );
  });

  it("forceRender uses a fresh cache-busting nonce on each call", async () => {
    mockRenderMarkdown.mockResolvedValue({
      html: '<p><img src="https://picsum.photos/128" alt="pic"></p>',
      frontmatter: null,
    });
    const view = render(Viewer, { props: { content: "images" } });
    await vi.advanceTimersByTimeAsync(0);

    const firstRender = view.component.forceRender();
    await vi.advanceTimersByTimeAsync(2100);
    await firstRender;
    const first = document.querySelector("img")?.getAttribute("src");

    const secondRender = view.component.forceRender();
    await vi.advanceTimersByTimeAsync(2100);
    await secondRender;
    const second = document.querySelector("img")?.getAttribute("src");

    expect(first).not.toBe(second);
  });

  it("forceRender leaves data: image URLs untouched", async () => {
    mockRenderMarkdown.mockResolvedValue({
      html: '<p><img src="data:image/png;base64,AAA" alt="inline"></p>',
      frontmatter: null,
    });
    const view = render(Viewer, { props: { content: "images" } });
    await vi.advanceTimersByTimeAsync(0);

    const renderDone = view.component.forceRender();
    await vi.advanceTimersByTimeAsync(2100);
    await renderDone;

    expect(document.querySelector("img")?.getAttribute("src")).toBe(
      "data:image/png;base64,AAA",
    );
  });

  it("forceRender compensates a layout shift via the data-line anchor", async () => {
    mockRenderMarkdown.mockResolvedValue({
      html: '<p data-line="5">Anchor</p>',
      frontmatter: null,
    });
    const view = render(Viewer, { props: { content: "anchor" } });
    await vi.advanceTimersByTimeAsync(0);

    const container = document.querySelector(
      ".viewer-container",
    ) as HTMLDivElement;
    container.scrollTop = 123;
    // Paragraph sits 10px above the container top at scrollTop=123; its
    // screen position tracks the scroll offset.
    let shift = 0;
    stubAnchorRects(() => 90 + shift + (123 - container.scrollTop));

    const renderDone = view.component.forceRender();
    shift = -5; // content above the anchor shrank by 5px during re-render
    await vi.advanceTimersByTimeAsync(2100);
    await renderDone;

    expect(container.scrollTop).toBe(118);
  });

  it("forceRender skips sub-pixel scroll adjustments", async () => {
    mockRenderMarkdown.mockResolvedValue({
      html: '<p data-line="5">Anchor</p>',
      frontmatter: null,
    });
    const view = render(Viewer, { props: { content: "anchor" } });
    await vi.advanceTimersByTimeAsync(0);

    const container = document.querySelector(
      ".viewer-container",
    ) as HTMLDivElement;
    container.scrollTop = 123;
    let shift = 0;
    stubAnchorRects(() => 90 + shift + (123 - container.scrollTop));

    const renderDone = view.component.forceRender();
    // At fractional devicePixelRatio, assigning scrollTop snaps the position
    // to whole device pixels (losing up to 1/dpr CSS px per assignment), so
    // sub-pixel adjustments must not touch scrollTop at all.
    shift = -0.3;
    await vi.advanceTimersByTimeAsync(2100);
    await renderDone;

    expect(container.scrollTop).toBe(123);
  });

  it("defers renders while hidden and flushes once the pane is shown", async () => {
    const view = render(Viewer, {
      props: { content: "initial", hidden: true },
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(mockRenderMarkdown).not.toHaveBeenCalled();

    view.rerender({ content: "initial", hidden: false });
    await view.component.ensureRendered();
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);

    // Already on screen: ensureRendered must not re-render unchanged content.
    await view.component.ensureRendered();
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);
  });

  it("renders content that changed while hidden when the pane is shown", async () => {
    const view = render(Viewer, {
      props: { content: "initial", hidden: true },
    });
    await vi.advanceTimersByTimeAsync(200);
    view.rerender({ content: "updated", hidden: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(mockRenderMarkdown).not.toHaveBeenCalled();

    view.rerender({ content: "updated", hidden: false });
    await view.component.ensureRendered();
    expect(mockRenderMarkdown).toHaveBeenCalledWith(
      "updated",
      "/home/user/test.md",
      {
        onHeavyRenderWork: expect.any(Function),
        collectCodeBlocks: true,
        collectVisuals: true,
      },
    );
  });

  it("drops a debounced render when the pane is hidden before it fires", async () => {
    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);

    view.rerender({ content: "updated" });
    await vi.advanceTimersByTimeAsync(50);
    view.rerender({ content: "updated", hidden: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);

    view.rerender({ content: "updated", hidden: false });
    await view.component.ensureRendered();
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(2);
  });

  it("restoreViewportAnchor puts the anchored block at the viewport middle", async () => {
    mockRenderMarkdown.mockResolvedValue({
      html: '<p data-line="5">Anchor</p><p data-line="9">Tail</p>',
      frontmatter: null,
    });
    const view = render(Viewer, { props: { content: "anchor" } });
    await vi.advanceTimersByTimeAsync(0);

    const container = document.querySelector(
      ".viewer-container",
    ) as HTMLDivElement;
    Object.defineProperty(container, "clientHeight", { get: () => 100 });
    Object.defineProperty(container, "scrollHeight", { get: () => 500 });
    // Block data-line 5 sits at content offset 200 wherever the view is
    // scrolled (screen top = container top + content top - scrollTop).
    stubAnchorRects(() => 300 - container.scrollTop);

    await view.component.restoreViewportAnchor({ line: 5, fraction: 0 });

    // block top 200 + 0 - 100/2 = 150
    expect(container.scrollTop).toBe(150);
  });

  it("restoreViewportAnchor leaves the scroll alone without an anchor", async () => {
    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);

    const container = document.querySelector(
      ".viewer-container",
    ) as HTMLDivElement;
    container.scrollTop = 42;

    await view.component.restoreViewportAnchor(null);

    expect(container.scrollTop).toBe(42);
  });

  it("never shows the busy overlay for routine content re-renders", async () => {
    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);

    let resolveUpdate!: (result: { html: string; frontmatter: null }) => void;
    mockRenderMarkdown.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    view.rerender({ content: "updated" });
    // Past the debounce: the render has started and is still pending —
    // a major render would have raised the overlay at this point.
    await vi.advanceTimersByTimeAsync(160);
    await vi.advanceTimersByTimeAsync(200);
    expect(screen.queryByText("Rendering…")).not.toBeInTheDocument();

    resolveUpdate({ html: "<p>Updated</p>", frontmatter: null });
    await view.component.waitForRender();
    expect(screen.getByText("Updated")).toBeInTheDocument();
    expect(screen.queryByText("Rendering…")).not.toBeInTheDocument();
  });

  it("shows the busy overlay for a theme change immediately while the render is pending", async () => {
    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(1);

    let resolveTheme!: (result: { html: string; frontmatter: null }) => void;
    mockRenderMarkdown.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveTheme = resolve;
        }),
    );

    viewerState.theme = "github-light";
    // Theme-change renders are major: they start without the debounce and
    // raise the overlay at once.
    await vi.advanceTimersByTimeAsync(0);
    expect(mockRenderMarkdown).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Rendering…")).toBeInTheDocument();

    resolveTheme({ html: "<p>Themed</p>", frontmatter: null });
    await view.component.waitForRender();
    expect(screen.getByText("Themed")).toBeInTheDocument();
    expect(screen.queryByText("Rendering…")).not.toBeInTheDocument();
  });

  it("shows the busy overlay for the first render while it is pending", async () => {
    let resolveInitial!: (result: { html: string; frontmatter: null }) => void;
    mockRenderMarkdown.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInitial = resolve;
        }),
    );

    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText("Rendering…")).toBeInTheDocument();

    resolveInitial({ html: "<p>First</p>", frontmatter: null });
    await view.component.waitForRender();
    expect(screen.getByText("First")).toBeInTheDocument();
    expect(screen.queryByText("Rendering…")).not.toBeInTheDocument();
  });

  it("shows the busy overlay during forceRender and hides it once the DOM updates", async () => {
    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);

    let resolveForce!: (result: { html: string; frontmatter: null }) => void;
    mockRenderMarkdown.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveForce = resolve;
        }),
    );
    const done = view.component.forceRender();
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText("Rendering…")).toBeInTheDocument();

    resolveForce({ html: "<p>Reloaded</p>", frontmatter: null });
    await done;
    expect(screen.getByText("Reloaded")).toBeInTheDocument();
    expect(screen.queryByText("Rendering…")).not.toBeInTheDocument();
  });

  it("drops the overlay when a major render is superseded and a stale settle cannot revive it", async () => {
    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);

    let resolveStale!: (result: { html: string; frontmatter: null }) => void;
    mockRenderMarkdown
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStale = resolve;
          }),
      )
      .mockResolvedValueOnce({ html: "<p>Current</p>", frontmatter: null });

    // Reload (major) raises the overlay and stays pending …
    const done = view.component.forceRender();
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText("Rendering…")).toBeInTheDocument();

    // … until a routine content render supersedes it. Routine renders never
    // show the overlay, so it must drop immediately.
    view.rerender({ content: "current" });
    await vi.advanceTimersByTimeAsync(200);
    expect(screen.queryByText("Rendering…")).not.toBeInTheDocument();
    expect(screen.getByText("Current")).toBeInTheDocument();

    // The superseded render settling late must not touch the overlay or the DOM.
    resolveStale({ html: "<p>Stale</p>", frontmatter: null });
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(screen.queryByText("Rendering…")).not.toBeInTheDocument();
    expect(screen.queryByText("Stale")).not.toBeInTheDocument();
  });

  it("keeps the re-render overlay non-blocking (pointer-events: none class)", async () => {
    const view = render(Viewer, { props: { content: "initial" } });
    await vi.advanceTimersByTimeAsync(0);

    let resolveForce!: (result: { html: string; frontmatter: null }) => void;
    mockRenderMarkdown.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveForce = resolve;
        }),
    );
    const done = view.component.forceRender();
    await vi.advanceTimersByTimeAsync(0);

    const overlay = document.querySelector(".loading-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay!.classList.contains("rendering-overlay")).toBe(true);

    resolveForce({ html: "<p>Done</p>", frontmatter: null });
    await done;
  });

  it("keeps the file-open overlay blocking with its 'Loading…' label", async () => {
    render(Viewer, { props: { content: "initial", loading: true } });
    await vi.advanceTimersByTimeAsync(0);

    expect(screen.getByText("Loading…")).toBeInTheDocument();
    const overlay = document.querySelector(".loading-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay!.classList.contains("rendering-overlay")).toBe(false);
  });

  it.skip("has no accessibility violations", async () => {
    // TODO: Fix timeout issue with $effect and tick()
    const { container } = render(Viewer, {
      props: { content: "# Hello World" },
    });
    await vi.advanceTimersByTimeAsync(200);
    await checkA11y(container);
  });

  describe("re-render DOM ownership", () => {
    // Regression: code-copy/visual-actions wrap @html-owned blocks in shells,
    // moving them out of the sibling range Svelte removes on the next @html
    // update. The shells must be unwound BEFORE html changes, or old blocks
    // survive beside the new document and the Viewer appears stuck on a
    // previous tab.
    it("removes stale wrapped code and visual blocks on re-render", async () => {
      const firstHtml =
        '<pre data-code-copy="0"><code>old code 0</code></pre>' +
        '<pre data-code-copy="1"><code>old code 1</code></pre>' +
        '<div class="mermaid-block" data-visual-id="0"><span>old diagram</span></div>' +
        "<p>Tail</p>";
      mockRenderMarkdown
        .mockResolvedValueOnce({
          html: firstHtml,
          frontmatter: null,
          tokens: [],
          codeBlocks: [
            { id: 0, source: "old code 0", language: "" },
            { id: 1, source: "old code 1", language: "" },
          ],
          visuals: [
            {
              id: 0,
              kind: "mermaid" as const,
              source: "old diagram",
              options: {},
            },
          ],
        })
        .mockResolvedValueOnce({
          html: "<p>Current content</p>",
          frontmatter: null,
          tokens: [],
          codeBlocks: [],
          visuals: [],
        });

      const view = render(Viewer, { props: { content: "first" } });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelectorAll(".code-copy-block")).toHaveLength(2);
      expect(document.querySelectorAll(".visual-download-block")).toHaveLength(
        1,
      );

      view.rerender({ content: "second" });
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);

      expect(screen.getByText("Current content")).toBeInTheDocument();
      expect(screen.queryByText("old code 0")).not.toBeInTheDocument();
      expect(screen.queryByText("old code 1")).not.toBeInTheDocument();
      expect(screen.queryByText("old diagram")).not.toBeInTheDocument();
      expect(screen.queryByText("Tail")).not.toBeInTheDocument();
      expect(document.querySelectorAll(".code-copy-block")).toHaveLength(0);
      expect(document.querySelectorAll(".visual-download-block")).toHaveLength(
        0,
      );
      expect(document.querySelectorAll("#viewer-content pre")).toHaveLength(0);
      expect(
        document.querySelectorAll("#viewer-content .mermaid-block"),
      ).toHaveLength(0);
    });

    it("removes stale wrapped blocks on forceRender (Reload)", async () => {
      mockRenderMarkdown.mockResolvedValue({
        html:
          '<pre data-code-copy="0"><code>block 0</code></pre>' +
          '<pre data-code-copy="1"><code>block 1</code></pre>',
        frontmatter: null,
        tokens: [],
        codeBlocks: [
          { id: 0, source: "block 0", language: "" },
          { id: 1, source: "block 1", language: "" },
        ],
        visuals: [],
      });

      const view = render(Viewer, { props: { content: "doc" } });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelectorAll("pre")).toHaveLength(2);
      expect(document.querySelectorAll(".code-copy-block")).toHaveLength(2);

      await view.component.forceRender();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);

      expect(document.querySelectorAll("#viewer-content pre")).toHaveLength(2);
      expect(document.querySelectorAll(".code-copy-block")).toHaveLength(2);
      expect(document.querySelectorAll(".code-copy-btn")).toHaveLength(2);
      expect(screen.getAllByText("block 0")).toHaveLength(1);
      expect(screen.getAllByText("block 1")).toHaveLength(1);
    });
  });

  describe("link clicks", () => {
    async function renderLink(
      href: string,
      props: Record<string, unknown> = {},
    ) {
      mockRenderMarkdown.mockResolvedValueOnce({
        html: `<p><a href="${href}">Local file</a></p>`,
        frontmatter: null,
      });
      render(Viewer, { props: { content: "link", ...props } });
      await vi.advanceTimersByTimeAsync(0);
      return await waitFor(() => screen.getByText("Local file"));
    }

    it("opens local markdown links in-app on every platform", async () => {
      // Regression: this used to be macOS-only (isMacOS UA gate).
      mockFileState.currentFile = "/home/user/doc.md";
      const onLocalMarkdownOpen = vi.fn();
      const link = await renderLink("README.md", { onLocalMarkdownOpen });

      await fireEvent.click(link);

      await waitFor(() => {
        expect(onLocalMarkdownOpen).toHaveBeenCalledWith(
          "/home/user/README.md",
        );
      });
      expect(mockOpenPath).not.toHaveBeenCalled();
    });

    it("resolves against a verbatim base file without leaking '//?/' to openPath", async () => {
      // Regression: `fs::canonicalize` hands `\\?\C:\...` base files on
      // Windows; resolved links used to reach openPath as `//?/C:/...` and
      // ShellExecute showed "Windows cannot find '//?/C:/...'".
      mockFileState.currentFile =
        "\\\\?\\C:\\Users\\paw\\testing\\Rendering-All.md";
      const onLocalMarkdownOpen = vi.fn();
      const link = await renderLink("README.md", { onLocalMarkdownOpen });

      await fireEvent.click(link);

      await waitFor(() => {
        expect(onLocalMarkdownOpen).toHaveBeenCalledWith(
          "C:/Users/paw/testing/README.md",
        );
      });
    });

    it("sends local non-markdown files to the OS handler with a clean path", async () => {
      mockFileState.currentFile =
        "\\\\?\\C:\\Users\\paw\\testing\\Rendering-All.md";
      const onLocalMarkdownOpen = vi.fn();
      const link = await renderLink("ai_flower.png", { onLocalMarkdownOpen });

      await fireEvent.click(link);

      await waitFor(() => {
        expect(mockOpenPath).toHaveBeenCalledWith(
          "C:/Users/paw/testing/ai_flower.png",
        );
      });
      expect(onLocalMarkdownOpen).not.toHaveBeenCalled();
    });

    it("falls back to the OS handler for markdown links without a handler", async () => {
      mockFileState.currentFile = "/home/user/doc.md";
      const link = await renderLink("README.md");

      await fireEvent.click(link);

      await waitFor(() => {
        expect(mockOpenPath).toHaveBeenCalledWith("/home/user/README.md");
      });
    });

    it("opens external URLs with openUrl", async () => {
      const link = await renderLink("https://example.com");

      await fireEvent.click(link);

      await waitFor(() => {
        expect(mockOpenUrl).toHaveBeenCalledWith("https://example.com");
      });
      expect(mockOpenPath).not.toHaveBeenCalled();
    });

    it("handles anchor links in-page without opening anything", async () => {
      const link = await renderLink("#tables");

      await fireEvent.click(link);

      expect(mockOpenUrl).not.toHaveBeenCalled();
      expect(mockOpenPath).not.toHaveBeenCalled();
    });
  });

  describe("task checkboxes", () => {
    const taskHtml =
      '<ul class="contains-task-list">' +
      '<li class="task-list-item" data-line="1">' +
      '<input class="task-list-item-checkbox" disabled="" type="checkbox"> one</li>' +
      '<li class="task-list-item" data-line="2">' +
      '<input class="task-list-item-checkbox" checked="" disabled="" type="checkbox"> two</li>' +
      "</ul>";

    function firstCheckbox(): HTMLInputElement {
      return document.querySelector<HTMLInputElement>(
        "input.task-list-item-checkbox",
      )!;
    }

    it("enables rendered checkboxes and toggles the source line on click", async () => {
      mockRenderMarkdown.mockResolvedValue({
        html: taskHtml,
        frontmatter: null,
      });
      const onTaskToggle = vi.fn().mockReturnValue(true);
      render(Viewer, {
        props: { content: "- [ ] one\n- [x] two", onTaskToggle },
      });
      await vi.advanceTimersByTimeAsync(0);

      const input = firstCheckbox();
      await waitFor(() => expect(input.disabled).toBe(false));
      expect(input.getAttribute("aria-label")).toBe("one");

      await fireEvent.click(input);
      expect(onTaskToggle).toHaveBeenCalledWith(1);
      expect(input.checked).toBe(true);
    });

    it("snaps the checkbox to the source truth when the render is stale", async () => {
      // The rendered HTML predates the source: line 1 is checked in the
      // source but the DOM still shows it unchecked. The click must not edit
      // the source and must show what the source says.
      mockRenderMarkdown.mockResolvedValue({
        html: taskHtml,
        frontmatter: null,
      });
      const onTaskToggle = vi.fn().mockReturnValue(true);
      render(Viewer, {
        props: { content: "- [x] one\n- [x] two", onTaskToggle },
      });
      await vi.advanceTimersByTimeAsync(0);

      const input = firstCheckbox();
      await fireEvent.click(input);

      expect(onTaskToggle).not.toHaveBeenCalled();
      expect(input.checked).toBe(true);
    });

    it("snaps the checkbox back when the source edit is not applied", async () => {
      mockRenderMarkdown.mockResolvedValue({
        html: taskHtml,
        frontmatter: null,
      });
      const onTaskToggle = vi.fn().mockReturnValue(false);
      render(Viewer, {
        props: { content: "- [ ] one\n- [x] two", onTaskToggle },
      });
      await vi.advanceTimersByTimeAsync(0);

      const input = firstCheckbox();
      await fireEvent.click(input);

      expect(onTaskToggle).toHaveBeenCalledWith(1);
      expect(input.checked).toBe(false);
    });

    it("ignores clicks on checkboxes without a source line", async () => {
      mockRenderMarkdown.mockResolvedValue({
        html:
          '<ul class="contains-task-list">' +
          '<li class="task-list-item">' +
          '<input class="task-list-item-checkbox" disabled="" type="checkbox"> one</li>' +
          "</ul>",
        frontmatter: null,
      });
      const onTaskToggle = vi.fn().mockReturnValue(true);
      render(Viewer, { props: { content: "- [ ] one", onTaskToggle } });
      await vi.advanceTimersByTimeAsync(0);

      const input = firstCheckbox();
      await fireEvent.click(input);

      expect(onTaskToggle).not.toHaveBeenCalled();
      expect(input.checked).toBe(false);
    });
  });

  describe("code block copy controls", () => {
    const codeHtml =
      '<pre data-line="1" data-code-copy="0"><code class="hljs language-python">' +
      "<span class=\"hljs-keyword\">def</span> f(): return 'ℕ'" +
      "</code></pre>";
    const codeBlocks = [
      { id: 0, source: "def f(): return 'Nat'", language: "python" },
    ];

    it("enhances rendered code blocks and copies raw token source", async () => {
      mockRenderMarkdown.mockResolvedValue({
        html: codeHtml,
        frontmatter: null,
        tokens: [],
        codeBlocks,
      });
      render(Viewer, { props: { content: "```python\n..." } });
      await vi.advanceTimersByTimeAsync(0);

      const button = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(".code-copy-btn");
        expect(el).toBeTruthy();
        return el!;
      });
      expect(button.getAttribute("aria-label")).toBe("Copy Python code");
      expect(
        button.closest(".code-copy-block")?.querySelector('pre[data-line="1"]'),
      ).toBeTruthy();

      await fireEvent.click(button);
      await vi.advanceTimersByTimeAsync(0);

      expect(mockWriteText).toHaveBeenCalledWith("def f(): return 'Nat'");
      expect(button.classList.contains("is-copied")).toBe(true);
      expect(button.textContent).toContain("Copied");
      const live = document.querySelector('.sr-only[role="status"]');
      expect(live).toHaveTextContent("Python code copied");

      await vi.advanceTimersByTimeAsync(1600);
      expect(button.classList.contains("is-copied")).toBe(false);
    });

    it("replaces controls and sources after a re-render", async () => {
      mockRenderMarkdown
        .mockResolvedValueOnce({
          html: '<pre data-line="1" data-code-copy="0"><code>old</code></pre>',
          frontmatter: null,
          tokens: [],
          codeBlocks: [{ id: 0, source: "old source", language: "" }],
        })
        .mockResolvedValueOnce({
          html: '<pre data-line="1" data-code-copy="0"><code>new</code></pre>',
          frontmatter: null,
          tokens: [],
          codeBlocks: [{ id: 0, source: "new source", language: "js" }],
        });
      const view = render(Viewer, { props: { content: "first" } });
      await vi.advanceTimersByTimeAsync(0);
      const firstButton = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(".code-copy-btn");
        expect(el).toBeTruthy();
        return el!;
      });

      view.rerender({ content: "second" });
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);

      const secondButton =
        document.querySelector<HTMLButtonElement>(".code-copy-btn");
      expect(secondButton).toBeTruthy();
      expect(secondButton).not.toBe(firstButton);
      expect(secondButton?.getAttribute("aria-label")).toBe(
        "Copy JavaScript code",
      );
      expect(firstButton.isConnected).toBe(false);
      // The previous decoration must not leave a stale shell/button behind.
      expect(document.querySelectorAll(".code-copy-block")).toHaveLength(1);
      expect(document.querySelectorAll(".code-copy-btn")).toHaveLength(1);

      await fireEvent.click(secondButton!);
      await vi.advanceTimersByTimeAsync(0);
      expect(mockWriteText).toHaveBeenLastCalledWith("new source");
    });

    it("uses refreshed sources on forceRender (Reload)", async () => {
      mockRenderMarkdown
        .mockResolvedValueOnce({
          html: '<pre data-line="1" data-code-copy="0"><code>v1</code></pre>',
          frontmatter: null,
          tokens: [],
          codeBlocks: [{ id: 0, source: "v1", language: "" }],
        })
        .mockResolvedValueOnce({
          html: '<pre data-line="1" data-code-copy="0"><code>v2</code></pre>',
          frontmatter: null,
          tokens: [],
          codeBlocks: [{ id: 0, source: "v2", language: "" }],
        });
      const view = render(Viewer, { props: { content: "doc" } });
      await vi.advanceTimersByTimeAsync(0);
      const firstButton =
        document.querySelector<HTMLButtonElement>(".code-copy-btn");
      expect(firstButton).toBeTruthy();

      await view.component.forceRender();
      await vi.advanceTimersByTimeAsync(0);
      const button =
        document.querySelector<HTMLButtonElement>(".code-copy-btn");
      expect(button).toBeTruthy();
      expect(button).not.toBe(firstButton);
      await fireEvent.click(button!);
      await vi.advanceTimersByTimeAsync(0);
      expect(mockWriteText).toHaveBeenLastCalledWith("v2");
    });

    it("reports clipboard failures through the error toast", async () => {
      mockWriteText.mockRejectedValueOnce(new Error("no clipboard"));
      mockRenderMarkdown.mockResolvedValue({
        html: codeHtml,
        frontmatter: null,
        tokens: [],
        codeBlocks,
      });
      render(Viewer, { props: { content: "```python\n..." } });
      await vi.advanceTimersByTimeAsync(0);
      const button = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(".code-copy-btn");
        expect(el).toBeTruthy();
        return el!;
      });

      await fireEvent.click(button);
      await vi.advanceTimersByTimeAsync(0);

      expect(button.classList.contains("is-error")).toBe(true);
      expect(
        toastState.items.some((t) => t.message === "Failed to copy code"),
      ).toBe(true);
      expect(toastState.items.at(-1)?.detail).toBe("Error: no clipboard");
    });
  });

  describe("block visual download controls", () => {
    const mathHtml =
      '<p class="katex-block" data-align="center" data-visual-id="0">' +
      '<span class="katex">x²</span></p>';
    const visuals = [
      {
        id: 0,
        kind: "math" as const,
        source: "x^2",
        options: { align: "center", leqno: false, fleqn: false, fontsize: 1 },
      },
    ];

    it("enhances rendered visuals, opens the dialog and saves the PNG", async () => {
      settingsState.imageRasterResolution = 2;
      settingsState.imageTransparentBackground = false;
      mockRenderMarkdown.mockResolvedValue({
        html: mathHtml,
        frontmatter: null,
        tokens: [],
        visuals,
      });
      mockSaveVisualPngFile.mockResolvedValue({
        savedPath: "/home/user/test-math.png",
      });

      render(Viewer, { props: { content: "$$x^2$$" } });
      await vi.advanceTimersByTimeAsync(0);
      const button = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(
          ".visual-download-btn",
        );
        expect(el).toBeTruthy();
        return el!;
      });
      expect(button.getAttribute("aria-label")).toBe(
        "Download math formula as PNG",
      );
      expect(
        button
          .closest(".visual-download-block")
          ?.querySelector('p[data-visual-id="0"]'),
      ).toBeTruthy();

      await fireEvent.click(button);
      const title = await screen.findByRole("heading", {
        name: "Download math formula as PNG",
      });
      expect(title).toBeTruthy();
      expect(button.getAttribute("aria-expanded")).toBe("true");

      // Change the resolution in the dialog; confirming persists it.
      await fireEvent.click(screen.getByRole("button", { name: "Resolution" }));
      await fireEvent.click(
        screen.getByRole("option", { name: "3× (288 DPI)" }),
      );
      await fireEvent.click(screen.getByRole("button", { name: "Save PNG…" }));
      await vi.advanceTimersByTimeAsync(0);

      expect(settingsState.imageRasterResolution).toBe(3);
      expect(mockSampleVisualTheme).toHaveBeenCalled();
      expect(mockSaveVisualPngFile).toHaveBeenCalledWith(
        visuals[0],
        { resolution: 3, transparent: false },
        { inkColor: "rgb(1, 2, 3)", backgroundColor: "rgb(4, 5, 6)" },
      );
      expect(
        toastState.items.some(
          (t) =>
            t.message === "PNG saved" &&
            t.detail === "/home/user/test-math.png",
        ),
      ).toBe(true);
      expect(
        document.querySelector(".visual-download-block.is-dialog-open"),
      ).toBeNull();
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(button.classList.contains("is-pending")).toBe(false);
    });

    it("cancels without saving and closes the dialog", async () => {
      mockRenderMarkdown.mockResolvedValue({
        html: mathHtml,
        frontmatter: null,
        tokens: [],
        visuals,
      });
      render(Viewer, { props: { content: "$$x^2$$" } });
      await vi.advanceTimersByTimeAsync(0);
      const button = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(
          ".visual-download-btn",
        );
        expect(el).toBeTruthy();
        return el!;
      });
      await fireEvent.click(button);
      await screen.findByRole("heading", {
        name: "Download math formula as PNG",
      });
      await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await vi.advanceTimersByTimeAsync(0);

      expect(mockSaveVisualPngFile).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("heading", {
          name: "Download math formula as PNG",
        }),
      ).toBeNull();
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(button.classList.contains("is-pending")).toBe(false);
    });

    it("reports save failures through an error toast and resets the button", async () => {
      mockRenderMarkdown.mockResolvedValue({
        html: mathHtml,
        frontmatter: null,
        tokens: [],
        visuals,
      });
      mockSaveVisualPngFile.mockRejectedValue(new Error("too large"));
      render(Viewer, { props: { content: "$$x^2$$" } });
      await vi.advanceTimersByTimeAsync(0);
      const button = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(
          ".visual-download-btn",
        );
        expect(el).toBeTruthy();
        return el!;
      });
      await fireEvent.click(button);
      await screen.findByRole("heading", {
        name: "Download math formula as PNG",
      });
      await fireEvent.click(screen.getByRole("button", { name: "Save PNG…" }));
      await vi.advanceTimersByTimeAsync(0);

      expect(
        toastState.items.some((t) => t.message === "Failed to save PNG"),
      ).toBe(true);
      expect(toastState.items.at(-1)?.detail).toBe("too large");
      expect(button.classList.contains("is-pending")).toBe(false);
      expect(button.getAttribute("aria-busy")).toBeNull();
    });

    it("replaces controls after a re-render and on forceRender", async () => {
      mockRenderMarkdown
        .mockResolvedValueOnce({
          html: mathHtml,
          frontmatter: null,
          tokens: [],
          visuals,
        })
        .mockResolvedValueOnce({
          html: mathHtml,
          frontmatter: null,
          tokens: [],
          visuals,
        });
      const view = render(Viewer, { props: { content: "$$x^2$$" } });
      await vi.advanceTimersByTimeAsync(0);
      const first = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(
          ".visual-download-btn",
        );
        expect(el).toBeTruthy();
        return el!;
      });

      await view.component.forceRender();
      await vi.advanceTimersByTimeAsync(0);
      const second = await waitFor(() => {
        const el = document.querySelector<HTMLButtonElement>(
          ".visual-download-btn",
        );
        expect(el).toBeTruthy();
        expect(el).not.toBe(first);
        return el!;
      });
      expect(document.querySelectorAll(".visual-download-block")).toHaveLength(
        1,
      );
      expect(document.querySelectorAll(".visual-download-btn")).toHaveLength(1);
      expect(second.isConnected).toBe(true);
    });
  });
});
