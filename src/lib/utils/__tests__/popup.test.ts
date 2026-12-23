// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPopupController, listNav, exclusiveGroup } from "../popup";

function makeEl(id: string): HTMLElement {
  const el = document.createElement("div");
  el.id = id;
  document.body.appendChild(el);
  return el;
}

describe("createPopupController", () => {
  let popup: HTMLElement;
  let anchor: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = "";
    popup = makeEl("popup");
    anchor = makeEl("anchor");
  });

  it("calls onDismiss('outside') on a document click outside", async () => {
    const onDismiss = vi.fn();
    const ctl = createPopupController(
      () => popup,
      () => anchor,
      {
        onDismiss,
      },
    );
    ctl.open();
    await new Promise((r) => requestAnimationFrame(r));
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onDismiss).toHaveBeenCalledWith("outside");
  });

  it("does not dismiss when clicking inside the popup", async () => {
    const onDismiss = vi.fn();
    const ctl = createPopupController(
      () => popup,
      () => anchor,
      {
        onDismiss,
      },
    );
    ctl.open();
    popup.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("calls onDismiss('escape') on Escape", async () => {
    const onDismiss = vi.fn();
    const ctl = createPopupController(
      () => popup,
      () => anchor,
      {
        onDismiss,
      },
    );
    ctl.open();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onDismiss).toHaveBeenCalledWith("escape");
  });

  it("claims the Escape key so layered UI does not also dismiss", async () => {
    // Global handlers (the find bar's close command) skip events another
    // handler already prevented — dismissing a popup must not take the find
    // session with it.
    const onDismiss = vi.fn();
    const ctl = createPopupController(
      () => popup,
      () => anchor,
      {
        onDismiss,
      },
    );
    ctl.open();
    const e = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    document.dispatchEvent(e);
    expect(onDismiss).toHaveBeenCalledWith("escape");
    expect(e.defaultPrevented).toBe(true);
  });

  it("removes listeners on close", async () => {
    const onDismiss = vi.fn();
    const ctl = createPopupController(
      () => popup,
      () => anchor,
      {
        onDismiss,
      },
    );
    ctl.open();
    ctl.close();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  function rect(left: number, right: number, top: number, bottom: number) {
    return () =>
      ({
        left,
        right,
        top,
        bottom,
        width: right - left,
        height: bottom - top,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
  }

  it("capHeight:false leaves max-height unset", () => {
    anchor.getBoundingClientRect = rect(320, 400, 740, 780);
    popup.getBoundingClientRect = rect(180, 400, 600, 740);
    const ctl = createPopupController(
      () => popup,
      () => anchor,
      {
        align: "right",
        openDirection: "up",
        capHeight: false,
      },
    );
    ctl.place();
    expect(popup.style.maxHeight).toBe("");
  });

  it("fixed position writes viewport top/left", () => {
    anchor.getBoundingClientRect = rect(320, 400, 740, 780);
    popup.getBoundingClientRect = rect(180, 400, 600, 740);
    const ctl = createPopupController(
      () => popup,
      () => anchor,
      {
        position: "fixed",
        clip: "viewport",
        align: "left",
        openDirection: "down",
      },
      { getTrigger: () => anchor },
    );
    ctl.place();
    expect(popup.style.top).not.toBe("");
    expect(popup.style.left).not.toBe("");
  });
});

describe("listNav", () => {
  it("handles ArrowDown/Up", () => {
    const a = makeEl("a");
    const b = makeEl("b");
    const items = [a, b];
    expect(
      listNav(new KeyboardEvent("keydown", { key: "ArrowDown" }), items, 0),
    ).toBe(true);
    expect(
      listNav(new KeyboardEvent("keydown", { key: "ArrowUp" }), items, 1),
    ).toBe(true);
    expect(
      listNav(new KeyboardEvent("keydown", { key: "Home" }), items, 1),
    ).toBe(true);
    expect(
      listNav(new KeyboardEvent("keydown", { key: "End" }), items, 0),
    ).toBe(true);
    expect(listNav(new KeyboardEvent("keydown", { key: "x" }), items, 0)).toBe(
      false,
    );
  });
});

describe("exclusiveGroup", () => {
  it("toggles and closes", () => {
    let openId: string | null = null;
    const g = exclusiveGroup(["x", "y"], {
      get: () => openId,
      set: (id) => (openId = id),
    });
    g.toggle("x");
    expect(openId).toBe("x");
    g.toggle("y");
    expect(openId).toBe("y");
    g.close();
    expect(openId).toBeNull();
  });

  it("ignores unknown ids", () => {
    let openId: string | null = null;
    const g = exclusiveGroup(["x"], {
      get: () => openId,
      set: (id) => (openId = id),
    });
    g.toggle("z");
    expect(openId).toBeNull();
  });
});

/* ── row navigation (toolbar rows; folded from toolbar-nav.test.ts) ── */

function row(...ids: string[]): HTMLElement {
  const root = document.createElement("div");
  for (const id of ids) {
    const btn = document.createElement("button");
    btn.id = id;
    root.appendChild(btn);
  }
  document.body.appendChild(root);
  return root;
}

function key(k: string): KeyboardEvent {
  return new KeyboardEvent("keydown", {
    key: k,
    bubbles: true,
    cancelable: true,
  });
}

const active = () => document.activeElement as HTMLElement | null;

/** The scoped-query call shape the toolbar rows use. */
function rowNav(
  e: KeyboardEvent,
  root: HTMLElement,
  options: {
    axis?: "vertical" | "horizontal" | "both";
    homeEnd?: boolean;
    activate?: boolean;
  } = {},
): boolean {
  const items = Array.from(root.querySelectorAll<HTMLElement>("button"));
  return listNav(
    e,
    items,
    items.indexOf(document.activeElement as HTMLElement),
    {
      axis: "both",
      enterSpace: false,
      ...options,
    },
  );
}

describe("listNav — row navigation", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("steps forward and wraps, focusing each item", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#c")!.focus();
    const e = key("ArrowRight");
    expect(rowNav(e, root)).toBe(true);
    expect(e.defaultPrevented).toBe(true);
    expect(active()?.id).toBe("a");
  });

  it("steps backward and wraps", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#a")!.focus();
    rowNav(key("ArrowLeft"), root);
    expect(active()?.id).toBe("c");
  });

  it("jumps to the ends with Home/End", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#b")!.focus();
    rowNav(key("End"), root);
    expect(active()?.id).toBe("c");
    rowNav(key("Home"), root);
    expect(active()?.id).toBe("a");
  });

  it("ignores Home/End when homeEnd is off (the view toggle's contract)", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#b")!.focus();
    const home = key("Home");
    expect(rowNav(home, root, { homeEnd: false })).toBe(false);
    expect(home.defaultPrevented).toBe(false);
    expect(active()?.id).toBe("b");
  });

  it("ignores the cross axis when the axis is horizontal (the toolbar's contract)", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#a")!.focus();
    const down = key("ArrowDown");
    expect(rowNav(down, root, { axis: "horizontal" })).toBe(false);
    expect(down.defaultPrevented).toBe(false);
    expect(active()?.id).toBe("a");
    rowNav(key("ArrowRight"), root, { axis: "horizontal" });
    expect(active()?.id).toBe("b");
  });

  it("moves with both axes by default (radio-group rows)", () => {
    const root = row("a", "b");
    root.querySelector<HTMLElement>("#a")!.focus();
    rowNav(key("ArrowDown"), root);
    expect(active()?.id).toBe("b");
    rowNav(key("ArrowUp"), root);
    expect(active()?.id).toBe("a");
  });

  it("activates the item when activate is on (radio-group behavior)", () => {
    const root = row("a", "b");
    const clicks: string[] = [];
    root.addEventListener("click", (e) =>
      clicks.push((e.target as HTMLElement).id),
    );
    root.querySelector<HTMLElement>("#a")!.focus();
    rowNav(key("ArrowRight"), root, { activate: true });
    expect(active()?.id).toBe("b");
    expect(clicks).toEqual(["b"]);
  });

  it("keeps instances isolated (the scoped-query shape)", () => {
    const first = row("a1", "a2");
    const second = row("b1", "b2");
    first.querySelector<HTMLElement>("#a1")!.focus();
    rowNav(key("ArrowRight"), first);
    expect(active()?.id).toBe("a2");
    rowNav(key("ArrowRight"), first);
    expect(active()?.id).toBe("a1");
    expect(second.contains(document.activeElement)).toBe(false);
  });

  it("keeps the wrap quirk from an untracked focus", () => {
    // The keydown target is usually the container itself (it is tabbable):
    // forward lands on the first item, backward on the second-to-last —
    // the hand-rolled versions behaved exactly so.
    const root = row("a", "b", "c");
    root.tabIndex = 0;
    root.focus();
    rowNav(key("ArrowRight"), root);
    expect(active()?.id).toBe("a");
    root.focus();
    rowNav(key("ArrowLeft"), root);
    expect(active()?.id).toBe("b");
  });

  it("returns false for keys it does not claim", () => {
    const root = row("a");
    root.querySelector<HTMLElement>("#a")!.focus();
    expect(rowNav(key("Tab"), root)).toBe(false);
    expect(active()?.id).toBe("a");
  });
});
