// @vitest-environment jsdom
import { render, fireEvent, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import TabBar from "../TabBar.svelte";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  revealItemInDir: vi.fn().mockResolvedValue(undefined),
}));

const { mockInvoke } = vi.hoisted(() => ({
  mockInvoke: vi.fn<(cmd: string, args?: unknown) => Promise<unknown>>(() =>
    Promise.resolve([]),
  ),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mockInvoke }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "main" }),
}));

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
import { toastState, dismissAll } from "$lib/stores/toast.svelte";
import { registerCommands, clearCommands } from "$lib/commands/registry.svelte";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

function setup() {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  const onCloseOthers = vi.fn();
  const onCloseToRight = vi.fn();
  const onMoveToWindow = vi.fn();
  const onCopyToWindow = vi.fn();
  const utils = render(TabBar, {
    onSelect,
    onClose,
    onCloseOthers,
    onCloseToRight,
    onMoveToWindow,
    onCopyToWindow,
  });
  return {
    ...utils,
    onSelect,
    onClose,
    onCloseOthers,
    onCloseToRight,
    onMoveToWindow,
    onCopyToWindow,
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
    dismissAll();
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

    it("slides tabs into their new slots (spring FLIP)", async () => {
      const { strip } = setup();
      stubLayout(strip);

      try {
        await fireEvent.mouseDown(
          tabEl(strip, 0).querySelector(".tab-label")!,
          {
            clientX: 50,
            button: 0,
          },
        );
        await fireEvent.mouseMove(document, { clientX: 260 });

        // Old order a|b|c at x = 0/100/200 → new order b|c|a: the dragged
        // tab jumps -200px back into place, both siblings +100px — written
        // as spring offsets on the reorder flush.
        const transforms = () =>
          [...strip.querySelectorAll<HTMLElement>(".tab")].map(
            (el) => el.style.transform,
          );
        expect(transforms()).toEqual([
          "translateX(100px)",
          "translateX(100px)",
          "translateX(-200px)",
        ]);

        await fireEvent.mouseUp(document);
        // The springs fly the offsets back to identity and clear them.
        await waitFor(() => expect(transforms()).toEqual(["", "", ""]));
      } finally {
        // Never leave the document listeners attached on assertion failure.
        await fireEvent.mouseUp(document);
      }
    });

    it("squeezes the tab flanking the dragged one while dragging", async () => {
      const { strip } = setup();
      stubLayout(strip);

      await fireEvent.mouseDown(tabEl(strip, 0).querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      await fireEvent.mouseMove(document, { clientX: 260 });

      // Order b|c|a with a dragged last: c sits wedged and gives room.
      const squeezed = [
        ...strip.querySelectorAll<HTMLElement>(".tab.squeezed"),
      ];
      expect(squeezed.length).toBe(1);
      expect(squeezed[0].dataset.id).toBe(tabEl(strip, 1).dataset.id);

      await fireEvent.mouseUp(document);
      expect(strip.querySelectorAll(".tab.squeezed").length).toBe(0);
    });

    it("swaps once the pointer is a third into the neighbor", async () => {
      const { strip } = setup();
      stubLayout(strip);

      await fireEvent.mouseDown(tabEl(strip, 0).querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      // Just short of a third into the second tab (its left edge + 33px):
      // no swap yet.
      await fireEvent.mouseMove(document, { clientX: 131 });
      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);
      // A third in: the neighbor gives way.
      await fireEvent.mouseMove(document, { clientX: 134 });
      expect(order()).toEqual(["/b/readme.md", "/a/readme.md", null]);
      await fireEvent.mouseUp(document);
    });

    it("holds the claim inside the hysteresis band", async () => {
      const { strip } = setup();
      stubLayout(strip);

      await fireEvent.mouseDown(tabEl(strip, 0).querySelector(".tab-label")!, {
        clientX: 50,
        button: 0,
      });
      await fireEvent.mouseMove(document, { clientX: 140 });
      expect(order()).toEqual(["/b/readme.md", "/a/readme.md", null]);
      // The return line sits a sixth of the tab's width short of the yield
      // line (claimed at 133.3 → hold until below 116.7): wiggling inside
      // the band must not flip the tab back.
      await fireEvent.mouseMove(document, { clientX: 120 });
      expect(order()).toEqual(["/b/readme.md", "/a/readme.md", null]);
      // Past the band: the neighbor takes its slot back.
      await fireEvent.mouseMove(document, { clientX: 110 });
      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);
      await fireEvent.mouseUp(document);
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

    it("touch: the hold bar spans pickup and hands over to the drag", async () => {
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
      // Pickup at 350ms: lifted while the bar keeps filling (it ends in the
      // menu at 800ms — see the context-menu tests).
      expect(tab.classList.contains("holding")).toBe(true);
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

  describe("context menu", () => {
    /** Item labels (without shortcut hints). */
    function menuLabels(): (string | undefined)[] {
      return screen
        .getAllByRole("menuitem")
        .map((b) => b.querySelector(".label")?.textContent);
    }

    it("opens on right-click at the cursor with the tab actions, without selecting", async () => {
      const { strip, onSelect, queryByRole } = setup();
      stubLayout(strip);

      await fireEvent.contextMenu(tabEl(strip, 1), {
        clientX: 120,
        clientY: 20,
      });

      expect(queryByRole("menu")).toBeTruthy();
      // The reveal label is platform-aware; jsdom's UA takes the default.
      expect(menuLabels()).toEqual([
        "Close Tab",
        "Close Other Tabs",
        "Close Tabs to the Right",
        "Move Left",
        "Move Right",
        "Move to Window",
        "Copy to Window",
        "Copy Path",
        "Open Containing Folder",
      ]);
      // Opens at the cursor (the placement probe is anchored there).
      expect(
        document.querySelector(".menu-probe")?.getAttribute("style"),
      ).toContain("left: 120px");
      expect(onSelect).not.toHaveBeenCalled(); // right-click never activates
    });

    it("disables actions by position", async () => {
      const { strip, queryByRole, getAllByRole } = setup();
      stubLayout(strip);
      const disabled = () =>
        Object.fromEntries(
          getAllByRole("menuitem").map((b) => [
            b.querySelector(".label")?.textContent,
            b.getAttribute("aria-disabled") === "true",
          ]),
        );

      await fireEvent.contextMenu(tabEl(strip, 0));
      expect(disabled()).toMatchObject({
        "Close Other Tabs": false,
        "Close Tabs to the Right": false,
        "Move Left": true,
        "Move Right": false,
      });
      await fireEvent.keyDown(document, { key: "Escape" });

      await fireEvent.contextMenu(tabEl(strip, 2));
      expect(disabled()).toMatchObject({
        "Close Tabs to the Right": true,
        "Move Left": false,
        "Move Right": true,
      });
      await fireEvent.keyDown(document, { key: "Escape" });

      tabsState.tabs = [tabsState.tabs[0]];
      await fireEvent.contextMenu(tabEl(strip, 0));
      expect(disabled()).toMatchObject({ "Close Other Tabs": true });
      expect(queryByRole("menu")).toBeTruthy();
    });

    it("routes the close actions to the clicked tab and closes the menu", async () => {
      const { strip, onClose, onCloseOthers, onCloseToRight, queryByRole } =
        setup();
      stubLayout(strip);
      const id = tabsState.tabs[0].id;

      await fireEvent.contextMenu(tabEl(strip, 0));
      await fireEvent.click(
        screen.getByRole("menuitem", { name: /^Close Tab$/ }),
      );
      expect(onClose).toHaveBeenCalledWith(id);
      expect(queryByRole("menu")).toBeNull();

      await fireEvent.contextMenu(tabEl(strip, 0));
      await fireEvent.click(
        screen.getByRole("menuitem", { name: /^Close Other Tabs$/ }),
      );
      expect(onCloseOthers).toHaveBeenCalledWith(id);

      await fireEvent.contextMenu(tabEl(strip, 0));
      await fireEvent.click(
        screen.getByRole("menuitem", { name: /^Close Tabs to the Right$/ }),
      );
      expect(onCloseToRight).toHaveBeenCalledWith(id);
    });

    it("Move Left/Right reorder the clicked tab without touching the active one", async () => {
      const { strip, queryByRole } = setup();
      stubLayout(strip);
      const activeId = tabsState.activeId;

      await fireEvent.contextMenu(tabEl(strip, 2)); // the last tab
      await fireEvent.click(
        screen.getByRole("menuitem", { name: /^Move Left$/ }),
      );

      expect(order()).toEqual(["/a/readme.md", null, "/b/readme.md"]);
      expect(tabsState.activeId).toBe(activeId); // no park/load happened
      expect(queryByRole("menu")).toBeNull();
    });

    it("shows shortcut hints from the command registry", async () => {
      clearCommands();
      registerCommands([
        {
          id: "tab.close",
          title: "Close Tab",
          category: "File",
          shortcut: { code: "KeyW", mod: true, shift: false },
          run: () => {},
        },
      ]);
      try {
        const { strip } = setup();
        stubLayout(strip);
        await fireEvent.contextMenu(tabEl(strip, 0));
        const item = screen
          .getAllByRole("menuitem")
          .find((b) => b.querySelector(".label")?.textContent === "Close Tab");
        expect(item?.querySelector(".hint")?.textContent).toBe("Ctrl+W");
      } finally {
        clearCommands();
      }
    });

    it("opens on Shift+F10 / the ContextMenu key and returns focus on Escape", async () => {
      const { strip, queryByRole } = setup();
      stubLayout(strip);
      const label = tabEl(strip, 1).querySelector<HTMLButtonElement>(
        ".tab-label",
      )!;
      label.focus();

      await fireEvent.keyDown(label, { key: "F10", shiftKey: true });
      expect(queryByRole("menu")).toBeTruthy();
      await fireEvent.keyDown(document, { key: "Escape" });
      expect(queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(label); // focus went home

      await fireEvent.keyDown(label, { key: "ContextMenu" });
      expect(queryByRole("menu")).toBeTruthy();
    });

    it("touch: holding still past 800ms opens the menu and drops the drag", async () => {
      vi.useFakeTimers();
      const { strip, queryByRole, onSelect } = setup();
      stubLayout(strip);
      const tab = tabEl(strip, 0);

      tab.dispatchEvent(touch("touchstart", tab, 50));
      vi.advanceTimersByTime(400); // pickup happened
      await tick();
      expect(tab.classList.contains("dragging")).toBe(true);

      vi.advanceTimersByTime(500); // still stationary → menu
      await tick();
      expect(queryByRole("menu")).toBeTruthy();
      expect(tab.classList.contains("dragging")).toBe(false); // drag dropped
      expect(order()).toEqual(["/a/readme.md", "/b/readme.md", null]);

      // The release must not click-select through the just-opened menu.
      const end = touch("touchend", document, 50);
      document.dispatchEvent(end);
      expect(end.defaultPrevented).toBe(true);
      await fireEvent.click(tab.querySelector(".tab-label")!);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("touch: movement cancels the menu stage", async () => {
      vi.useFakeTimers();
      const { strip, queryByRole } = setup();
      stubLayout(strip);
      const tab = tabEl(strip, 0);

      tab.dispatchEvent(touch("touchstart", tab, 50));
      vi.advanceTimersByTime(400);
      document.dispatchEvent(touch("touchmove", document, 260)); // a drag
      vi.advanceTimersByTime(1000);
      document.dispatchEvent(touch("touchend", document, 260));

      expect(queryByRole("menu")).toBeNull();
      expect(order()).toEqual(["/b/readme.md", null, "/a/readme.md"]); // it dragged
    });

    it("suppresses a synthesized contextmenu during a touch gesture", async () => {
      // Windows press-and-hold synthesizes a right-click; the gesture's own
      // hold timer owns the menu, so the contextmenu must be swallowed.
      vi.useFakeTimers();
      const { strip, queryByRole } = setup();
      stubLayout(strip);
      const tab = tabEl(strip, 0);

      tab.dispatchEvent(touch("touchstart", tab, 50));
      await fireEvent.contextMenu(tab, { clientX: 50, clientY: 10 });
      expect(queryByRole("menu")).toBeNull();

      vi.advanceTimersByTime(900);
      await tick();
      expect(queryByRole("menu")).toBeTruthy(); // the hold timer's own menu
    });

    it("Copy Path copies the clicked tab's path and confirms with a toast", async () => {
      const { strip } = setup();
      stubLayout(strip);

      await fireEvent.contextMenu(tabEl(strip, 0));
      await fireEvent.click(
        screen.getByRole("menuitem", { name: /^Copy Path$/ }),
      );

      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith("/a/readme.md"),
      );
      await waitFor(() =>
        expect(toastState.items.some((i) => i.message === "Path copied")).toBe(
          true,
        ),
      );
    });

    it("Reveal opens the containing folder; file actions are disabled for Untitled tabs", async () => {
      const { strip, getAllByRole } = setup();
      stubLayout(strip);
      const byLabel = () =>
        Object.fromEntries(
          getAllByRole("menuitem").map((b) => [
            b.querySelector(".label")?.textContent,
            b.getAttribute("aria-disabled") === "true",
          ]),
        );

      await fireEvent.contextMenu(tabEl(strip, 2)); // the Untitled tab
      expect(byLabel()).toMatchObject({
        "Copy Path": true,
        "Open Containing Folder": true,
      });
      await fireEvent.keyDown(document, { key: "Escape" });

      await fireEvent.contextMenu(tabEl(strip, 0));
      expect(byLabel()).toMatchObject({ "Copy Path": false });
      await fireEvent.click(
        screen.getByRole("menuitem", { name: /^Open Containing Folder$/ }),
      );
      await waitFor(() =>
        expect(revealItemInDir).toHaveBeenCalledWith("/a/readme.md"),
      );
    });

    it("shows an honest error when the clipboard refuses", async () => {
      vi.mocked(writeText).mockRejectedValueOnce("no clipboard");
      const { strip } = setup();
      stubLayout(strip);

      await fireEvent.contextMenu(tabEl(strip, 0));
      await fireEvent.click(
        screen.getByRole("menuitem", { name: /^Copy Path$/ }),
      );

      await waitFor(() =>
        expect(
          toastState.items.some((i) => i.message === "Failed to copy the path"),
        ).toBe(true),
      );
    });

    describe("Move/Copy to Window", () => {
      /** Two windows in the registry: main (own, filtered) and doc-1. */
      function stubWindows() {
        mockInvoke.mockImplementation((cmd: string) =>
          cmd === "list_windows"
            ? Promise.resolve([
                { label: "main", title: "b/readme.md" },
                { label: "doc-1", title: "notes.md" },
              ])
            : Promise.resolve([]),
        );
      }

      /** Open the context menu and wait for the window list to arrive. */
      async function openMenu(strip: HTMLElement) {
        await fireEvent.contextMenu(tabEl(strip, 0));
        await waitFor(() =>
          expect(mockInvoke).toHaveBeenCalledWith("list_windows"),
        );
        await tick();
      }

      const subLabels = () =>
        screen
          .getAllByRole("menuitem")
          .map((b) => b.querySelector(".label")?.textContent);

      it("lists the other windows by their active tab plus New Window", async () => {
        stubWindows();
        const { strip } = setup();
        stubLayout(strip);

        await openMenu(strip);
        await fireEvent.click(
          screen.getByRole("menuitem", { name: /^Move to Window/ }),
        );

        // The own window is filtered out; the rest are titled by their
        // active tab (the window registry's reported title).
        expect(subLabels()).toContain("notes.md");
        expect(subLabels()).toContain("New Window");
        expect(subLabels()).not.toContain("b/readme.md");
      });

      it("opens the submenu on hover", async () => {
        stubWindows();
        const { strip } = setup();
        stubLayout(strip);

        await openMenu(strip);
        await fireEvent.mouseEnter(
          screen.getByRole("menuitem", { name: /^Copy to Window/ }),
        );

        expect(subLabels()).toContain("New Window");
      });

      it("moves the clicked tab to the chosen window", async () => {
        stubWindows();
        const { strip, onMoveToWindow, queryByRole } = setup();
        stubLayout(strip);
        const id = tabsState.tabs[0].id;

        await openMenu(strip);
        await fireEvent.click(
          screen.getByRole("menuitem", { name: /^Move to Window/ }),
        );
        await fireEvent.click(
          screen.getByRole("menuitem", { name: /^notes\.md$/ }),
        );

        expect(onMoveToWindow).toHaveBeenCalledWith(id, "doc-1");
        expect(queryByRole("menu")).toBeNull(); // the whole chain closed
      });

      it("copies to a fresh window via the submenu's New Window", async () => {
        stubWindows();
        const { strip, onCopyToWindow, queryByRole } = setup();
        stubLayout(strip);
        const id = tabsState.tabs[0].id;

        await openMenu(strip);
        await fireEvent.click(
          screen.getByRole("menuitem", { name: /^Copy to Window/ }),
        );
        await fireEvent.click(
          screen.getByRole("menuitem", { name: /^New Window$/ }),
        );

        expect(onCopyToWindow).toHaveBeenCalledWith(id, null);
        expect(queryByRole("menu")).toBeNull();
      });

      it("keeps the submenu open when the opening click lands (hover then click)", async () => {
        stubWindows();
        const { strip } = setup();
        stubLayout(strip);

        await openMenu(strip);
        const row = screen.getByRole("menuitem", { name: /^Move to Window/ });
        await fireEvent.mouseEnter(row); // hover opens…
        expect(subLabels()).toContain("New Window");

        // …and the click that follows must NOT dismiss it: the opening
        // click used to bubble to the submenu's own outside-click handler
        // and close it in the same dispatch ("the submenu never opens").
        await fireEvent.click(row);
        expect(subLabels()).toContain("New Window");

        // Leaving both the row and the submenu closes it after the
        // grace delay.
        await fireEvent.mouseLeave(row);
        await new Promise((r) => setTimeout(r, 250));
        expect(subLabels()).not.toContain("New Window");
      });

      it("rebuilds the submenu at the row it belongs to when switching hover", async () => {
        stubWindows();
        const { strip, onMoveToWindow, onCopyToWindow } = setup();
        stubLayout(strip);

        await openMenu(strip);
        const moveRow = screen.getByRole("menuitem", {
          name: /^Move to Window/,
        });
        const copyRow = screen.getByRole("menuitem", {
          name: /^Copy to Window/,
        });
        // Distinct row positions, so where the submenu anchors is observable.
        const rect = (top: number): DOMRect =>
          ({
            left: 20,
            right: 120,
            top,
            bottom: top + 24,
            width: 100,
            height: 24,
            x: 20,
            y: top,
            toJSON: () => {},
          }) as DOMRect;
        moveRow.getBoundingClientRect = () => rect(100);
        copyRow.getBoundingClientRect = () => rect(140);

        await fireEvent.mouseEnter(moveRow);
        const firstProbe = document.querySelector(
          ".sub-anchor .menu-probe",
        ) as HTMLElement;
        expect(firstProbe.getAttribute("style")).toContain("top: 96px");

        await fireEvent.mouseEnter(copyRow);
        // Switching rows REBUILDS the submenu at the new row — a kept-alive
        // popup only places itself once at mount and would keep showing at
        // the previous row's position (the "submenu never moves" bug).
        const probes = document.querySelectorAll(".sub-anchor .menu-probe");
        expect(probes.length).toBe(1);
        expect(probes[0]).not.toBe(firstProbe);
        expect((probes[0] as HTMLElement).getAttribute("style")).toContain(
          "top: 136px",
        );

        // And it is the Copy submenu that is live now.
        await fireEvent.click(
          screen.getByRole("menuitem", { name: /^New Window$/ }),
        );
        expect(onCopyToWindow).toHaveBeenCalledWith(tabsState.tabs[0].id, null);
        expect(onMoveToWindow).not.toHaveBeenCalled();
      });

      it("keeps the parent menu open while the submenu is hovered", async () => {
        stubWindows();
        const { strip, queryByRole } = setup();
        stubLayout(strip);

        await openMenu(strip);
        await fireEvent.click(
          screen.getByRole("menuitem", { name: /^Move to Window/ }),
        );
        const wrap = document.querySelector(".sub-anchor") as HTMLElement;
        expect(wrap).toBeTruthy();

        // A click landing inside the submenu must not dismiss the parent.
        await fireEvent.mouseDown(document.body, { bubbles: true });
        await fireEvent.click(wrap);
        expect(queryByRole("menu")).toBeTruthy();
      });
    });
  });
});

function getByLabelTextFrom(root: HTMLElement, label: string): HTMLElement {
  return [...root.querySelectorAll<HTMLElement>("button")].find(
    (b) => b.getAttribute("aria-label") === label,
  )!;
}
