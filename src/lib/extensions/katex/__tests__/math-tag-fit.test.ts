// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  MATH_TAG_PAIR_CLASS,
  shouldPairMathTag,
  updateMathTagFit,
} from "../math-tag-fit";

/**
 * jsdom has no layout: every test stubs getBoundingClientRect with the
 * geometry the decision reads (all values in one coordinate space — the
 * comparison is zoom-invariant by construction).
 */

interface Rect {
  left?: number;
  right?: number;
  width?: number;
}

function setRect(el: Element, rect: Rect): void {
  const { left = 0, width = 0 } = rect;
  const right = rect.right ?? left + width;
  el.getBoundingClientRect = () =>
    ({
      left,
      right,
      width: right - left,
      top: 0,
      bottom: 0,
      height: 0,
      x: left,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

/**
 * A numbered display-math block: `formulaWidth` of formula starting at
 * `formulaLeft`, a number box of `tagWidth` (which carries the 1em gap as
 * padding), inside a block of `blockWidth`.
 */
function makeBlock(opts: {
  align?: string;
  formulaLeft: number;
  formulaWidth: number;
  tagWidth: number;
  blockWidth: number;
}): HTMLElement {
  const block = document.createElement("p");
  block.className = "katex-block";
  block.dataset.tag = "right";
  if (opts.align) block.dataset.align = opts.align;
  block.innerHTML = `
    <span class="katex-display"><span class="katex"><span class="katex-html">
      <span class="base"></span><span class="base"></span><span class="tag"></span>
    </span></span></span>`;
  setRect(block, { left: 0, width: opts.blockWidth });
  const bases = block.querySelectorAll(".base");
  setRect(bases[0], { left: opts.formulaLeft, width: 1 });
  setRect(bases[bases.length - 1], {
    right: opts.formulaLeft + opts.formulaWidth,
  });
  setRect(block.querySelector(".tag")!, {
    left: opts.formulaLeft + opts.formulaWidth,
    width: opts.tagWidth,
  });
  return block;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("shouldPairMathTag", () => {
  it("keeps the stock margin placement when the container has room", () => {
    // formula 100 + 2 × (number+gap 30) = 160 ≤ 200: the number reaches the
    // container edge without touching the centered formula.
    const block = makeBlock({
      formulaLeft: 50,
      formulaWidth: 100,
      tagWidth: 30,
      blockWidth: 200,
    });
    expect(shouldPairMathTag(block)).toBe(false);
  });

  it("pairs when the container is snug (the shrink-wrapped layout cell)", () => {
    // A hug-width cell is exactly the formula's width — the stock number
    // would paint over the formula's last glyphs.
    const block = makeBlock({
      formulaLeft: 0,
      formulaWidth: 100,
      tagWidth: 30,
      blockWidth: 100,
    });
    expect(shouldPairMathTag(block)).toBe(true);
  });

  it("pairs over-wide formulas (the scrollbar case)", () => {
    const block = makeBlock({
      formulaLeft: 0,
      formulaWidth: 300,
      tagWidth: 30,
      blockWidth: 200,
    });
    expect(shouldPairMathTag(block)).toBe(true);
  });

  it("uses the same threshold for leqno numbers (symmetric geometry)", () => {
    const roomy = makeBlock({
      formulaLeft: 50,
      formulaWidth: 100,
      tagWidth: 30,
      blockWidth: 200,
    });
    expect(shouldPairMathTag(roomy)).toBe(false);
    const snug = makeBlock({
      formulaLeft: 10,
      formulaWidth: 100,
      tagWidth: 30,
      blockWidth: 120,
    });
    expect(shouldPairMathTag(snug)).toBe(true);
  });

  it("never switches non-centered math (CSS resolves its number placement)", () => {
    for (const align of ["left", "right"]) {
      const block = makeBlock({
        align,
        formulaLeft: 0,
        formulaWidth: 100,
        tagWidth: 30,
        blockWidth: 100,
      });
      expect(shouldPairMathTag(block)).toBe(false);
    }
  });

  it("skips untagged math and unmeasurable geometry", () => {
    const untagged = document.createElement("p");
    untagged.className = "katex-block";
    untagged.innerHTML =
      '<span class="katex-display"><span class="katex"><span class="katex-html"><span class="base"></span></span></span></span>';
    expect(shouldPairMathTag(untagged)).toBe(false);

    // Zero-width rects (hidden container / jsdom defaults): keep whatever
    // placement is active instead of flipping on noise.
    const hidden = makeBlock({
      formulaLeft: 0,
      formulaWidth: 100,
      tagWidth: 30,
      blockWidth: 100,
    });
    setRect(hidden, { left: 0, width: 0 });
    expect(shouldPairMathTag(hidden)).toBe(false);
  });
});

describe("updateMathTagFit", () => {
  it("toggles katex-pair on and off per block", () => {
    const snug = makeBlock({
      formulaLeft: 0,
      formulaWidth: 100,
      tagWidth: 30,
      blockWidth: 100,
    });
    const roomy = makeBlock({
      formulaLeft: 50,
      formulaWidth: 100,
      tagWidth: 30,
      blockWidth: 200,
    });
    document.body.append(snug, roomy);

    updateMathTagFit(document);
    expect(snug.classList.contains(MATH_TAG_PAIR_CLASS)).toBe(true);
    expect(roomy.classList.contains(MATH_TAG_PAIR_CLASS)).toBe(false);

    // Re-evaluation is reversible (e.g. the pane widened).
    setRect(snug, { left: 0, width: 400 });
    updateMathTagFit(document);
    expect(snug.classList.contains(MATH_TAG_PAIR_CLASS)).toBe(false);
  });
});
