// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { tooltip } from "$lib/utils/tooltip";
import {
  tooltipState,
  scheduleTooltip,
  showTooltip,
  hideTooltip,
} from "$lib/stores/tooltip.svelte";

function makeButton(title: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.setAttribute("title", title);
  document.body.appendChild(btn);
  return btn;
}

describe("use:tooltip", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    hideTooltip();
    document.body.innerHTML = "";
  });

  it("keeps the title attribute in the DOM (tests and assistive tech)", () => {
    const btn = makeButton("New File (Ctrl+N)");
    const action = tooltip(btn, undefined);
    expect(btn.getAttribute("title")).toBe("New File (Ctrl+N)");
    action?.destroy?.();
  });

  it("suppresses the native title while hovered and shows after the delay", () => {
    const btn = makeButton("Save (Ctrl+S)");
    const action = tooltip(btn, undefined);

    btn.dispatchEvent(new Event("pointerenter"));
    // The native tooltip must not be able to appear next to ours.
    expect(btn.hasAttribute("title")).toBe(false);
    expect(tooltipState.visible).toBe(false);

    vi.advanceTimersByTime(500);
    expect(tooltipState.visible).toBe(true);
    expect(tooltipState.text).toBe("Save (Ctrl+S)");

    action?.destroy?.();
  });

  it("hides and restores the title on pointerleave", () => {
    const btn = makeButton("About (F1)");
    const action = tooltip(btn, undefined);

    btn.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(500);
    expect(tooltipState.visible).toBe(true);

    btn.dispatchEvent(new Event("pointerleave"));
    expect(tooltipState.visible).toBe(false);
    expect(btn.getAttribute("title")).toBe("About (F1)");

    action?.destroy?.();
  });

  it("never shows when the pointer leaves before the delay", () => {
    const btn = makeButton("Reload from Disk (Ctrl+R)");
    const action = tooltip(btn, undefined);

    btn.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(200);
    btn.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(500);
    expect(tooltipState.visible).toBe(false);

    action?.destroy?.();
  });

  it("shows immediately on keyboard focus and hides on blur", () => {
    const btn = makeButton("Print (Ctrl+P)");
    vi.spyOn(btn, "matches").mockImplementation(
      (sel) => sel === ":focus-visible",
    );
    const action = tooltip(btn, undefined);

    btn.dispatchEvent(new Event("focusin"));
    expect(tooltipState.visible).toBe(true);
    expect(tooltipState.text).toBe("Print (Ctrl+P)");

    btn.dispatchEvent(new Event("focusout"));
    expect(tooltipState.visible).toBe(false);
    expect(btn.getAttribute("title")).toBe("Print (Ctrl+P)");

    action?.destroy?.();
  });

  it("ignores mouse-click focus (no :focus-visible, no tooltip)", () => {
    const btn = makeButton("Save (Ctrl+S)");
    vi.spyOn(btn, "matches").mockImplementation(() => false);
    const action = tooltip(btn, undefined);

    btn.dispatchEvent(new Event("focusin"));
    expect(tooltipState.visible).toBe(false);

    action?.destroy?.();
  });

  it("restores the title when destroyed mid-hover", () => {
    const btn = makeButton("Close");
    const action = tooltip(btn, undefined);

    btn.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(500);
    expect(tooltipState.visible).toBe(true);

    action?.destroy?.();
    expect(tooltipState.visible).toBe(false);
    expect(btn.getAttribute("title")).toBe("Close");
  });
});

describe("tooltip store", () => {
  afterEach(() => hideTooltip());

  it("records the anchor rect when shown", () => {
    const el = document.createElement("div");
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
      left: 10,
      top: 20,
      width: 30,
      height: 40,
      right: 40,
      bottom: 60,
      x: 10,
      y: 20,
      toJSON: () => ({}),
    } as DOMRect);
    showTooltip(el, "Tip");
    expect(tooltipState.visible).toBe(true);
    expect(tooltipState.anchor).toEqual({ x: 10, y: 20, w: 30, h: 40 });
  });

  it("does not show for empty text", () => {
    const el = document.createElement("div");
    scheduleTooltip(el, "");
    vi.useFakeTimers();
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    expect(tooltipState.visible).toBe(false);
  });
});
