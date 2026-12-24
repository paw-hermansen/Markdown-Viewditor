/**
 * Display-math equation-number fit switch ("tag space" polish).
 *
 * Centered display math is the only alignment whose formula position
 * depends on the equation number's width: the formula centers on the
 * container's true center while the number sits at the container edge
 * (KaTeX stock placement — the LaTeX look). That layout needs the
 * container to hold `formula + 2 × (number + gap)` — less and the number
 * paints over the formula (shrink-wrapped layout cells, very wide
 * formulas). The comparison is a content-vs-container width threshold,
 * which CSS cannot express (flex auto margins split free space linearly),
 * so it is measured here — once per render/resize/zoom — and applied as a
 * single `katex-pair` class (markdown.css) that lets the number join the
 * formula's line box instead.
 *
 * Left- and right-aligned math never needs this: their flex auto-margin
 * placements (markdown.css) resolve "margin when roomy, hug the formula
 * when snug" natively. The measurement is a plain comparison of rects in
 * one coordinate space — page zoom and devicePixelRatio scale both sides
 * equally — and it runs outside the render/cache path, so a failure here
 * degrades to today's look rather than to broken math.
 */

/** Class that switches a math block to "number joins the line box". */
export const MATH_TAG_PAIR_CLASS = "katex-pair";

/** Math block wrappers carrying an equation number (see math-tags.ts). */
const MATH_BLOCK_SELECTOR = "[data-tag]";

function mathBlocks(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(MATH_BLOCK_SELECTOR));
}

/**
 * Whether this math block must pair formula and number instead of keeping
 * the stock margin placement. Only centered math keeps the stock placement
 * at all; every other alignment resolves the space in CSS. Measurement is
 * layout-independent (works in either mode), so the decision can be
 * re-evaluated at any time without class-toggling dances.
 */
export function shouldPairMathTag(block: HTMLElement): boolean {
  const align = block.dataset.align ?? "center";
  if (align !== "center") return false;
  const tag = block.querySelector<HTMLElement>(".katex-html > .tag");
  const bases = block.querySelectorAll<HTMLElement>(".katex-html > .base");
  if (!tag || bases.length === 0) return false;
  const width = block.getBoundingClientRect().width;
  const tagWidth = tag.getBoundingClientRect().width;
  if (width <= 0 || tagWidth <= 0) return false;
  const first = bases[0].getBoundingClientRect();
  const last = bases[bases.length - 1].getBoundingClientRect();
  const formulaWidth = last.right - first.left;
  // The .tag box carries the 1em gap as padding (markdown.css), so the
  // stock placement stays clear only when the container holds the formula
  // plus one tag box on each side.
  return formulaWidth + 2 * tagWidth > width;
}

/** Re-evaluate the pair decision for every numbered math block under `root`. */
export function updateMathTagFit(root: ParentNode): void {
  for (const block of mathBlocks(root)) {
    block.classList.toggle(MATH_TAG_PAIR_CLASS, shouldPairMathTag(block));
  }
}

let observer: ResizeObserver | null = null;

/**
 * Watch every numbered math block under `root` for container resizes (and
 * re-register after a render swapped the DOM). Call {@link updateMathTagFit}
 * after each render commit; this covers window/pane resizes afterwards.
 * No-op without `ResizeObserver` (jsdom).
 */
export function observeMathTagFit(root: ParentNode): void {
  if (typeof ResizeObserver === "undefined") return;
  if (!observer) {
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const block = entry.target as HTMLElement;
        if (!block.isConnected) continue;
        block.classList.toggle(MATH_TAG_PAIR_CLASS, shouldPairMathTag(block));
      }
    });
  }
  // The render replaced the previous DOM wholesale; drop the dead targets
  // (ResizeObserver holds strong references) and watch the current blocks.
  observer.disconnect();
  for (const block of mathBlocks(root)) observer.observe(block);
}
