// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { toolbarNav } from "../toolbar-nav";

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

const options = { selector: "button" } as const;
const active = () => document.activeElement as HTMLElement | null;

describe("toolbarNav", () => {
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
    expect(toolbarNav(e, root, options)).toBe(true);
    expect(e.defaultPrevented).toBe(true);
    expect(active()?.id).toBe("a"); // wraps past the end
  });

  it("steps backward and wraps", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#a")!.focus();

    toolbarNav(key("ArrowLeft"), root, options);
    expect(active()?.id).toBe("c");
  });

  it("jumps to the ends with Home/End", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#b")!.focus();

    toolbarNav(key("End"), root, options);
    expect(active()?.id).toBe("c");
    toolbarNav(key("Home"), root, options);
    expect(active()?.id).toBe("a");
  });

  it("ignores Home/End when homeEnd is off (the view toggle's contract)", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#b")!.focus();

    const home = key("Home");
    expect(toolbarNav(home, root, { ...options, homeEnd: false })).toBe(false);
    expect(home.defaultPrevented).toBe(false);
    expect(active()?.id).toBe("b");
  });

  it("ignores ArrowUp/Down when vertical is off (the toolbar's contract)", () => {
    const root = row("a", "b", "c");
    root.querySelector<HTMLElement>("#a")!.focus();

    const down = key("ArrowDown");
    expect(toolbarNav(down, root, { ...options, vertical: false })).toBe(false);
    expect(down.defaultPrevented).toBe(false);
    expect(active()?.id).toBe("a");

    toolbarNav(key("ArrowRight"), root, { ...options, vertical: false });
    expect(active()?.id).toBe("b");
  });

  it("moves with the vertical arrows by default", () => {
    const root = row("a", "b");
    root.querySelector<HTMLElement>("#a")!.focus();

    toolbarNav(key("ArrowDown"), root, options);
    expect(active()?.id).toBe("b");
    toolbarNav(key("ArrowUp"), root, options);
    expect(active()?.id).toBe("a");
  });

  it("activates the item when activate is on (radio-group behavior)", () => {
    const root = row("a", "b");
    const clicks: string[] = [];
    root.addEventListener("click", (e) =>
      clicks.push((e.target as HTMLElement).id),
    );
    root.querySelector<HTMLElement>("#a")!.focus();

    toolbarNav(key("ArrowRight"), root, { ...options, activate: true });
    expect(active()?.id).toBe("b");
    expect(clicks).toEqual(["b"]);
  });

  it("scopes the item query to the given root", () => {
    const first = row("a1", "a2");
    const second = row("b1", "b2");
    first.querySelector<HTMLElement>("#a1")!.focus();

    toolbarNav(key("ArrowRight"), first, options);
    expect(active()?.id).toBe("a2");

    // The second instance's buttons never move when the first one is used.
    toolbarNav(key("ArrowRight"), first, options);
    expect(active()?.id).toBe("a1");
    expect(second.contains(document.activeElement)).toBe(false);
  });

  it("keeps the wrap quirk from an untracked focus", () => {
    // The keydown target is usually the container itself (it is tabbable):
    // a forward step lands on the first item, a backward one on the
    // second-to-last — the hand-rolled versions behaved exactly so.
    const root = row("a", "b", "c");
    root.tabIndex = 0;
    root.focus();

    toolbarNav(key("ArrowRight"), root, options);
    expect(active()?.id).toBe("a");
    root.focus();
    toolbarNav(key("ArrowLeft"), root, options);
    expect(active()?.id).toBe("b");
  });

  it("returns false for keys it does not claim", () => {
    const root = row("a");
    const e = key("x");
    expect(toolbarNav(e, root, options)).toBe(false);
    expect(e.defaultPrevented).toBe(false);
  });
});
