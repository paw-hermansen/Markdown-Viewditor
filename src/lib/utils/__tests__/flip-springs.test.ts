// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createFlipSprings, prefersReducedMotion } from "../flip-springs";
import type { FlipItem } from "../flip-springs";

function rectAt(left: number, width = 100): DOMRect {
  return {
    left,
    right: left + width,
    top: 0,
    bottom: 30,
    width,
    height: 30,
    x: left,
    y: 0,
    toJSON: () => {},
  } as DOMRect;
}

/** Place items left to right in the given DOM order (100px slots). */
function place(order: FlipItem[]) {
  order.forEach((item, i) => {
    item.el.getBoundingClientRect = () => rectAt(i * 100);
  });
}

function makeItems(count: number): FlipItem[] {
  return Array.from({ length: count }, (_, i) => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    return { id: i, el };
  });
}

/** The painted offsets for the given (DOM-ordered) items. */
function transforms(order: FlipItem[]): string[] {
  return order.map(({ el }) => el.style.transform);
}

describe("createFlipSprings", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("folds each layout delta into a jump and paints it back", () => {
    const [a, b, c] = makeItems(3);
    place([a, b, c]);
    const flip = createFlipSprings();

    // Before the patch: a|b|c. After: b|c|a — the same reorder the tab bar
    // sees, measured as left-edge deltas of +100/+100/-200.
    flip.capture([a, b, c]);
    place([b, c, a]);
    flip.commit([b, c, a]);
    flip.paint([b, c, a]);

    expect(transforms([b, c, a])).toEqual([
      "translateX(100px)",
      "translateX(100px)",
      "translateX(-200px)",
    ]);
  });

  it("is a no-op when nothing moved", () => {
    const [a, b] = makeItems(2);
    place([a, b]);
    const flip = createFlipSprings();

    flip.capture([a, b]);
    flip.commit([a, b]);
    flip.paint([a, b]);

    // Near-zero offsets snap back to identity instead of leaving a transform.
    expect(transforms([a, b])).toEqual(["", ""]);
  });

  it("accumulates jumps across reorders (an interrupted spring chains)", () => {
    const [a, b, c] = makeItems(3);
    place([a, b, c]);
    const flip = createFlipSprings();

    // Two reorders land before any frame paints — the deltas accumulate into
    // each item's jump instead of restarting the motion.
    flip.capture([a, b, c]);
    place([b, c, a]);
    flip.commit([b, c, a]);
    flip.capture([b, c, a]);
    place([c, a, b]);
    flip.commit([c, a, b]);
    flip.paint([c, a, b]);

    expect(transforms([c, a, b])).toEqual([
      "translateX(200px)",
      "translateX(-100px)",
      "translateX(-100px)",
    ]);
  });

  it("drops the springs of removed items", () => {
    const [a, b, c] = makeItems(3);
    place([a, b, c]);
    let created = 0;
    const flip = createFlipSprings({ onCreate: () => created++ });

    // a|b|c -> c|b|a: a and c move (b's spring is never needed).
    flip.capture([a, b, c]);
    place([c, b, a]);
    flip.commit([c, b, a]);
    expect(created).toBe(2);

    // The item set shrinks — the removed item's spring must not linger (the
    // repaint effect would keep ticking it forever). Bringing it back with
    // movement re-creates its spring, proving the old one was dropped.
    flip.capture([a, b]);
    flip.commit([a, b]);
    place([c, a, b]);
    flip.capture([c, a, b]);
    place([a, c, b]);
    flip.commit([a, c, b]);
    expect(created).toBe(3);
  });

  it("notifies onCreate exactly once per new spring", () => {
    const [a, b] = makeItems(2);
    place([a, b]);
    let created = 0;
    const flip = createFlipSprings({ onCreate: () => created++ });

    // Move, move again: two springs total, not four.
    for (let i = 0; i < 2; i++) {
      flip.capture([a, b]);
      place([b, a]);
      flip.commit([b, a]);
      flip.capture([b, a]);
      place([a, b]);
      flip.commit([a, b]);
    }
    expect(created).toBe(2);
  });

  it("paints nothing but identity under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(prefersReducedMotion()).toBe(true);

    const [a, b] = makeItems(2);
    place([a, b]);
    const flip = createFlipSprings();

    flip.capture([a, b]);
    place([b, a]);
    flip.commit([b, a]);
    flip.paint([b, a]);

    expect(transforms([b, a])).toEqual(["", ""]);
  });

  it("honors a custom axis position and offset writer", () => {
    const [a] = makeItems(1);
    a.el.dataset.pos = "0";
    const offsets: number[] = [];
    const flip = createFlipSprings({
      position: (el) => Number(el.dataset.pos),
      apply: (_el, x) => offsets.push(x),
    });

    flip.capture([a]);
    a.el.dataset.pos = "40";
    flip.commit([a]);
    flip.paint([a]);

    // The delta along the custom axis is painted through the custom writer.
    expect(offsets).toEqual([-40]);
  });
});
