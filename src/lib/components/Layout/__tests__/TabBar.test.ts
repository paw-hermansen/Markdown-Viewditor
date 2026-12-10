// @vitest-environment jsdom
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import TabBar from "../TabBar.svelte";

vi.mock("$lib/stores/editor.svelte", () => ({
  editorState: { content: "" },
  getSavedContent: vi.fn(() => ""),
  hasUnsavedChanges: vi.fn(() => false),
  markSaved: vi.fn(),
  updateWordCount: vi.fn(),
}));

vi.mock("$lib/stores/settings.svelte", () => ({
  settingsState: { splitRatio: 50, recentFiles: [], lastOpenedFile: null },
  updateLastOpenedFile: vi.fn(),
}));

vi.mock("$lib/stores/file.svelte", () => ({
  fileState: {
    currentFile: null as string | null,
    currentFileMtime: null,
    currentFileSize: null,
    changeStatus: "unchanged",
    externallyModified: false,
    isReadOnly: null,
    forceSaveAs: false,
  },
}));

import { tabsState, createTab } from "$lib/stores/tabs.svelte";
import { fileState } from "$lib/stores/file.svelte";

function setup() {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  const utils = render(TabBar, { onSelect, onClose });
  return {
    ...utils,
    onSelect,
    onClose,
    strip: utils.getByRole("tablist") as HTMLElement,
  };
}

/**
 * Give the strip and the tabs deterministic geometry: tabs are 100px wide,
 * laid out left to right. Each tab's rect is computed from its *current*
 * position, so live reorders keep measuring correctly.
 */
function stubLayout(strip: HTMLElement, tabWidth = 100) {
  const rectFor = (left: number, width: number): DOMRect =>
    ({
      left,
      right: left + width,
      top: 0,
      bottom: 30,
      width,
      height: 30,
      x: left,
      y: 0,
      toJSON: () => {},
    }) as DOMRect;
  strip.getBoundingClientRect = () =>
    rectFor(0, tabWidth * strip.querySelectorAll(".tab").length);
  for (const el of strip.querySelectorAll<HTMLElement>(".tab")) {
    el.getBoundingClientRect = () => {
      const i = [...el.parentElement!.children].indexOf(el);
      return rectFor(i * tabWidth, tabWidth);
    };
  }
}

/** The rendered order as `path` values (null = Untitled). */
function order(): (string | null)[] {
  return tabsState.tabs.map((t) => t.file.currentFile);
}

function tabEl(strip: HTMLElement, index: number): HTMLElement {
  return strip.querySelectorAll<HTMLElement>(".tab")[index];
}

/** A touch event carrying just what the handlers read (`touches`). */
function touch(type: string, target: EventTarget, clientX: number): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "touches", {
    value: [{ clientX }],
  });
  return e;
}

describe("TabBar", () => {
  beforeEach(() => {
    const a = createTab("split", 50, "/a/readme.md");
    const b = createTab("split", 50, "/b/readme.md");
    const c = createTab("split", 50, null);
    tabsState.tabs = [a, b, c];
    tabsState.activeId = b.id;
    fileState.currentFile = "/b/readme.md";
    // The parked (inactive) tab is dirty: content differs from saved.
    tabsState.tabs[2].content = "draft";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders disambiguated labels with tooltips and marks the active tab", () => {
    const { getAllByRole } = setup();
    const tabs = getAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("title"))).toEqual([
      "a/readme.md",
      "b/readme.md",
      "Untitled",
    ]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(tabs[2].textContent).toContain("●");
    expect(tabs[0].textContent).not.toContain("●");
  });

  it("selects on label click and closes on × without selecting", async () => {
    const { getAllByRole, getByLabelText, onSelect, onClose } = setup();
    await fireEvent.click(getAllByRole("tab")[0]);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toBe(tabsState.tabs[0].id);

    await fireEvent.click(getByLabelText("Close Untitled"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose.mock.calls[0][0]).toBe(tabsState.tabs[2].id);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("scrolls horizontally with the wheel but leaves Ctrl+wheel (zoom) alone", async () => {
    const { getByRole } = setup();
    const strip = getByRole("tablist");
    await fireEvent.wheel(strip, { deltaY: 40 });
    expect(strip.scrollLeft).toBe(40);
    await fireEvent.wheel(strip, { deltaY: 40, ctrlKey: true });
    expect(strip.scrollLeft).toBe(40);
  });

  describe("drag to reorder", () => {
    it("drops the dragged tab at the pointer (mouse)", async () => {
      const { strip, onSelect } = setup();
      stubLayout(strip);

      // Drag the first tab past the middle of the third one.
      await fireEvent.mouseDown(tabEl(strip, 0).querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      await fireEvent.mouseMove(document, { clientX: 260 });
      await fireEvent.mouseUp(document);

      expect(order()).toEqual(["/b/readme.md", null, "/a/readme.md"]);
      // A drag is not a click.
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("drops by insertion index among the other tabs", async () => {
      const { strip } = setup();
      stubLayout(strip);

      // Drag the third tab to the very front.
      await fireEvent.mouseDown(tabEl(strip, 2).querySelector(".tab-label")!, {
        clientX: 250,
        button: 0,
      });
      await fireEvent.mouseMove(document, { clientX: 10 });
      await fireEvent.mouseUp(document);

      expect(order()).toEqual([null, "/a/readme.md", "/b/readme.md"]);
    });

    it("moves nothing without a movement threshold (that's a click)", async () => {
      const { strip, onSelect } = setup();
      stubLayout(strip);

      await fireEvent.mouseDown(tabEl(strip, 0).querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      await fireEvent.mouseMove(document, { clientX: 52 });
      await fireEvent.mouseUp(document);
      await fireEvent.click(tabEl(strip, 0).querySelector(".tab-label")!);

      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);
      expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it("marks the dragged tab and drops it where it entered", async () => {
      const { strip } = setup();
      stubLayout(strip);
      const dragged = tabEl(strip, 0);

      await fireEvent.mouseDown(dragged.querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      await fireEvent.mouseMove(document, { clientX: 55 });
      expect(dragged.classList.contains("dragging")).toBe(true);

      await fireEvent.mouseUp(document);
      await tick();
      expect(dragged.classList.contains("dragging")).toBe(false);
      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);
    });

    it("never starts a drag from the close button", async () => {
      const { strip, onClose } = setup();
      stubLayout(strip);

      await fireEvent.mouseDown(
        getByLabelTextFrom(strip, "Close a/readme.md"),
        {
          clientX: 50,
          button: 0,
        },
      );
      await fireEvent.mouseMove(document, { clientX: 250 });
      await fireEvent.mouseUp(document);
      await fireEvent.click(getByLabelTextFrom(strip, "Close a/readme.md"));

      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("touch: a tap selects; a long-press-then-drag reorders and stays a drag", async () => {
      vi.useFakeTimers();
      const { strip, onSelect } = setup();
      stubLayout(strip);
      const target = tabEl(strip, 0);

      // Tap: no hold, no move. The browser follows up with a click (jsdom
      // does not synthesize it, so it is sent here explicitly).
      target.dispatchEvent(touch("touchstart", target, 50));
      const tapEnd = touch("touchend", target, 50);
      target.dispatchEvent(tapEnd);
      expect(tapEnd.defaultPrevented).toBe(false); // a tap keeps its click
      await fireEvent.click(target.querySelector(".tab-label")!);
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);

      // Hold, then move: the drag engages, owns the gesture and reorders.
      onSelect.mockClear();
      target.dispatchEvent(touch("touchstart", target, 50));
      vi.advanceTimersByTime(400);
      const move = touch("touchmove", document, 260);
      document.dispatchEvent(move);
      const dragEnd = touch("touchend", document, 260);
      document.dispatchEvent(dragEnd);

      expect(move.defaultPrevented).toBe(true); // scroll is suppressed
      expect(dragEnd.defaultPrevented).toBe(true); // so is the release click
      expect(order()).toEqual(["/b/readme.md", null, "/a/readme.md"]);

      // Belt and braces: even a late click must not select the dropped tab.
      await fireEvent.click(target.querySelector(".tab-label")!);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("touch: moving before the hold completes leaves the reorder alone", async () => {
      vi.useFakeTimers();
      const { strip } = setup();
      stubLayout(strip);

      const target = tabEl(strip, 0);
      target.dispatchEvent(touch("touchstart", target, 50));
      const move = touch("touchmove", document, 120); // a swipe = strip scroll
      document.dispatchEvent(move);
      vi.advanceTimersByTime(1000);
      document.dispatchEvent(touch("touchend", document, 120));

      expect(move.defaultPrevented).toBe(false); // scrolling kept its gesture
      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);
    });

    it("slides tabs into their new slots (FLIP)", async () => {
      const animate = vi.fn();
      const proto = Element.prototype as typeof Element.prototype & {
        animate?: unknown;
      };
      proto.animate = animate;
      try {
        const { strip } = setup();
        stubLayout(strip);

        await fireEvent.mouseDown(
          tabEl(strip, 0).querySelector(".tab-label")!,
          {
            clientX: 50,
            button: 0,
          },
        );
        await fireEvent.mouseMove(document, { clientX: 260 });
        await fireEvent.mouseUp(document);

        // Old order a|b|c at x = 0/100/200 → new order b|c|a: the dragged
        // tab slides -200px back into place, both siblings +100px.
        const starts = animate.mock.calls.map((call) => {
          const frames = call[0] as [{ transform: string }];
          return frames[0].transform;
        });
        expect(starts.sort()).toEqual([
          "translateX(-200px)",
          "translateX(100px)",
          "translateX(100px)",
        ]);
        expect(animate.mock.calls[0][1]).toMatchObject({ duration: 150 });
      } finally {
        Reflect.deleteProperty(proto, "animate");
      }
    });

    it("auto-scrolls the strip when the pointer holds at an edge", async () => {
      const { strip } = setup();
      stubLayout(strip);

      await fireEvent.mouseDown(tabEl(strip, 0).querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      // Past the right edge of the 300px strip: the auto-scroll zone.
      await fireEvent.mouseMove(document, { clientX: 295 });
      expect(strip.scrollLeft).toBe(0); // starts on the next frame

      await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => requestAnimationFrame(r));
      expect(strip.scrollLeft).toBeGreaterThan(0);

      await fireEvent.mouseUp(document);
    });
  });

  describe("drag affordances", () => {
    it("mouse: pressing a tab shows the pick-up state, releasing clears it", async () => {
      const { strip } = setup();
      stubLayout(strip);
      const tab = tabEl(strip, 0);

      await fireEvent.mouseDown(tab.querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      expect(tab.classList.contains("pressed")).toBe(true);

      await fireEvent.mouseUp(document);
      await tick();
      expect(tab.classList.contains("pressed")).toBe(false);
    });

    it("touch: the hold draws its progress bar and hands over to the drag", async () => {
      vi.useFakeTimers();
      const { strip } = setup();
      stubLayout(strip);
      const tab = tabEl(strip, 0);

      tab.dispatchEvent(touch("touchstart", tab, 50));
      await tick();
      expect(tab.classList.contains("holding")).toBe(true);
      expect(tab.classList.contains("pressed")).toBe(true);

      vi.advanceTimersByTime(400);
      await tick();
      expect(tab.classList.contains("holding")).toBe(false);
      expect(tab.classList.contains("dragging")).toBe(true);

      document.dispatchEvent(touch("touchend", document, 50));
    });

    it("touch: a swipe cancels the hold affordance", async () => {
      vi.useFakeTimers();
      const { strip } = setup();
      stubLayout(strip);
      const tab = tabEl(strip, 0);

      tab.dispatchEvent(touch("touchstart", tab, 50));
      await tick();
      expect(tab.classList.contains("holding")).toBe(true);

      document.dispatchEvent(touch("touchmove", document, 120));
      await tick();
      expect(tab.classList.contains("holding")).toBe(false);
      expect(tab.classList.contains("pressed")).toBe(false);

      document.dispatchEvent(touch("touchend", document, 120));
    });
  });
});

function getByLabelTextFrom(root: HTMLElement, label: string): HTMLElement {
  return [...root.querySelectorAll<HTMLElement>("button")].find(
    (b) => b.getAttribute("aria-label") === label,
  )!;
}
