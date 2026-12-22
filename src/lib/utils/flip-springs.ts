import { Spring } from "svelte/motion";

/**
 * True when the user asked for reduced motion. Springs are JS-driven, so the
 * app.css reduced-motion override doesn't reach them — the check is explicit.
 * (typeof guard: jsdom has no matchMedia.)
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** One animated item: a stable id and the element it maps to. */
export interface FlipItem {
  id: number;
  el: HTMLElement;
}

export interface FlipSpringsOptions {
  /** Spring tuning for the flight back to the resting offset. */
  stiffness?: number;
  damping?: number;
  /** Item position along the animated axis (default: the box's left edge). */
  position?: (el: HTMLElement) => number;
  /**
   * Write the animated offset to the element (default: `translateX`, snapped
   * to identity near zero so the style attribute stays clean).
   */
  apply?: (el: HTMLElement, x: number) => void;
  /** Reduced-motion probe (default: {@link prefersReducedMotion}). */
  reducedMotion?: () => boolean;
  /**
   * Called whenever a spring is created. The caller bumps a `$state` counter
   * with it so its repaint effect re-runs and tracks the new spring's ticks.
   */
  onCreate?: () => void;
}

/**
 * Generic FLIP spring engine: positions are captured before a DOM patch
 * ({@link FlipSprings.capture} in `$effect.pre`) and compared after
 * ({@link FlipSprings.commit} in `$effect`). Each item's layout delta becomes
 * a spring that flies its offset back to zero with momentum; the
 * instantaneous jump a reorder needs (the item must visually continue from
 * where it was) is kept OUTSIDE the spring, so an interrupted spring keeps
 * its velocity — whiplashing an item between slots chains the motion instead
 * of restarting it. {@link FlipSprings.paint} writes the current offsets;
 * call it untracked from the commit effect and from a per-frame repaint
 * effect (its reads of the springs' reactive `current` are the ticks that
 * re-trigger that effect).
 */
export interface FlipSprings {
  /** `$effect.pre` half: snapshot positions before the DOM patch. */
  capture(items: Iterable<FlipItem>): void;
  /**
   * `$effect` half: fold each item's layout delta into its jump and re-target
   * its spring. One-shot per capture — consuming the capture makes any
   * re-run of the effect a no-op instead of double-counting deltas.
   */
  commit(items: Iterable<FlipItem>): void;
  /** Paint the current offsets onto the items. */
  paint(items: Iterable<FlipItem>): void;
}

const DEFAULT_STIFFNESS = 0.2;
const DEFAULT_DAMPING = 0.72;

/** Create a {@link FlipSprings} engine. Driven entirely from caller effects. */
export function createFlipSprings(
  options: FlipSpringsOptions = {},
): FlipSprings {
  const {
    stiffness = DEFAULT_STIFFNESS,
    damping = DEFAULT_DAMPING,
    position = (el) => el.getBoundingClientRect().left,
    apply = (el, x) => {
      el.style.transform = x > 0.05 || x < -0.05 ? `translateX(${x}px)` : "";
    },
    reducedMotion = prefersReducedMotion,
    onCreate,
  } = options;

  const springs = new Map<number, Spring<number>>();
  // The instantaneous jump folded into each item so far (kept out of the
  // spring, so an interrupted spring keeps its velocity).
  const jumps = new Map<number, number>();
  // Captured positions waiting to be folded (cleared by commit).
  let from = new Map<number, number>();

  function springFor(id: number): Spring<number> {
    let s = springs.get(id);
    if (!s) {
      s = new Spring(0, { stiffness, damping });
      springs.set(id, s);
      onCreate?.();
    }
    return s;
  }

  return {
    capture(items) {
      from = new Map();
      for (const { id, el } of items) from.set(id, position(el));
    },

    commit(items) {
      const live = new Set<number>();
      for (const { id } of items) live.add(id);
      for (const id of [...springs.keys()]) {
        if (!live.has(id)) {
          springs.delete(id);
          jumps.delete(id);
        }
      }
      if (reducedMotion()) {
        from = new Map();
        return;
      }
      for (const { id, el } of items) {
        const before = from.get(id);
        if (before === undefined) continue;
        const dx = before - position(el);
        if (dx === 0) continue;
        const jump = (jumps.get(id) ?? 0) + dx;
        jumps.set(id, jump);
        springFor(id).target = -jump;
      }
      from = new Map();
    },

    paint(items) {
      for (const { id, el } of items) {
        const x = (springs.get(id)?.current ?? 0) + (jumps.get(id) ?? 0);
        apply(el, x);
      }
    },
  };
}
