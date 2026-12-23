import { prefersReducedMotion } from "$lib/utils/flip-springs";

/** A tab's element paired with its id, in DOM order. */
export interface TabItem {
  id: number;
  el: HTMLElement;
}

/** What the drag machinery needs from the tab strip that owns it. */
export interface TabDragHost {
  /** The live tabs in DOM order (the strip's `.tab` elements). */
  tabs(): TabItem[];
  /** The scrolling strip (edge auto-scroll). */
  strip(): HTMLElement | undefined;
  /** Reorder tab `id` to `to` (live splice; never activates a tab). */
  move(id: number, to: number): void;
  /** Open the tab's context menu (the touch hold). */
  openMenu(id: number, x: number, y: number): void;
  /** Re-measure the strip's scroll affordances after an auto-scroll step. */
  onScroll(): void;
}

// Mouse: a press becomes a drag after DRAG_THRESHOLD px of movement.
// Touch: only a stationary long-press does — a swipe is a strip scroll
// and cancels the pending hold. Holding still past HOLD_MENU_MS opens the
// context menu instead (the drag is dropped). Both drag paths share
// updateDrag(); move/up listeners live on `document` and are removed on
// release (AppLayout splitter precedent). Reordering is a live `move`
// splice — it never activates a tab.
const DRAG_THRESHOLD = 4;
const SCROLL_SLOP = 10;
const LONG_PRESS_MS = 350;
const HOLD_MENU_MS = 800;
const EDGE_ZONE = 24;
const EDGE_SPEED = 8;

// Swap thresholds, measured from the edge the neighbor shares with the
// dragged tab's slot: it yields the first time once the pointer is a
// third of its width past that edge (early — the drag must feel light).
// Every return across the same boundary needs a sixth of the width more
// travel than the crossing before it, so the pair of thresholds brackets
// a hysteresis band where the claim is held — the tab cannot flutter at
// the boundary. The last crossing's threshold is remembered per tab.
const YIELD = 1 / 3;
const STEP = 1 / 6;

/**
 * Drag-to-reorder behavior for one tab strip: pointer + touch gestures,
 * edge auto-scroll, the yield/hysteresis swap thresholds and the
 * squeeze/tilt decorations. Reactive fields feed the template's state
 * classes; everything else is gesture bookkeeping. The caller keeps its
 * Svelte event attributes (mousedown/touchstart/contextmenu) and forwards
 * them here, so the close button's stopPropagation contract is untouched.
 */
export class TabDrag {
  // The tab in mid-drag (drawn lifted).
  dragId = $state<number | null>(null);
  // Press feedback: the tab is "in hand" (mouse or touch) before it moves.
  pressedId = $state<number | null>(null);
  // Touch only: the long-press is in progress (drawn as a filling bar).
  holdingId = $state<number | null>(null);
  // Tabs flanking the dragged one — drawn slightly squeezed while dragging.
  squeezeIds = $state<number[]>([]);

  // Bookkeeping for the current press/drag (not rendered).
  private pressId: number | null = null;
  private dragStartX = 0;
  private lastX = 0;
  private dragVx = 0;
  private lastMoveT = 0;
  private autoDir = 0;
  private autoRaf = 0;
  private longPressTimer = 0;
  private menuTimer = 0;
  private openedMenu = false;
  private justDragged = false;
  private crossed = new Map<number, { line: number; dir: "left" | "right" }>();

  constructor(private host: TabDragHost) {}

  /** Swallow the click a just-finished drag ends with (it would select). */
  consumeClick(): boolean {
    if (!this.justDragged) return false;
    this.justDragged = false;
    return true;
  }

  mouseDown(e: MouseEvent, id: number): void {
    if (e.button !== 0) return;
    this.justDragged = false;
    this.pressId = id;
    this.pressedId = id;
    this.dragStartX = e.clientX;

    const move = (e: MouseEvent) => {
      if (this.dragId === null) {
        if (Math.abs(e.clientX - this.dragStartX) < DRAG_THRESHOLD) return;
        this.startDrag(this.pressId!);
      }
      this.updateDrag(e.clientX);
    };
    const up = () => {
      this.endDrag();
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }

  touchStart(e: TouchEvent, id: number): void {
    if (e.touches.length !== 1) return;
    this.justDragged = false;
    this.openedMenu = false;
    this.pressId = id;
    this.pressedId = id;
    this.holdingId = id;
    this.dragStartX = e.touches[0].clientX;
    clearTimeout(this.longPressTimer);
    clearTimeout(this.menuTimer);
    this.longPressTimer = window.setTimeout(() => {
      if (this.pressId !== null) this.startDrag(this.pressId);
    }, LONG_PRESS_MS);
    // Holding still past the pickup opens the context menu (the drag is
    // dropped): one finger gets scroll, drag and menu without conflicts.
    this.menuTimer = window.setTimeout(() => {
      const held = this.pressId;
      if (held === null) return;
      this.openedMenu = true;
      this.endDrag();
      const rect = this.host
        .tabs()
        .find((t) => t.id === held)
        ?.el.getBoundingClientRect();
      this.host.openMenu(held, (rect?.left ?? 0) + 8, rect?.bottom ?? 0);
    }, HOLD_MENU_MS);

    const move = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      if (Math.abs(x - this.dragStartX) > SCROLL_SLOP) {
        // Any real movement is a strip scroll or a drag — never the menu.
        clearTimeout(this.longPressTimer);
        clearTimeout(this.menuTimer);
        this.holdingId = null;
        if (this.dragId === null) {
          this.pressedId = null;
          return;
        }
      } else if (this.dragId === null) {
        return; // jitter before the hold completes
      }
      e.preventDefault(); // non-passive: the drag owns the gesture now
      this.updateDrag(x);
    };
    const end = (e: TouchEvent) => {
      // Kill the synthetic click a drag — or a menu — ends with (a plain tap
      // keeps its click).
      if ((this.dragId !== null || this.openedMenu) && e.cancelable)
        e.preventDefault();
      this.endDrag();
      this.openedMenu = false;
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", end);
    };
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", end);
  }

  /** Right-click: menu for the pressed tab — never activates it. */
  contextMenu(e: MouseEvent, id: number): void {
    e.preventDefault();
    // stopPropagation: the app's global context-menu suppression (+layout)
    // never sees this, and the menu is ours alone.
    e.stopPropagation();
    // A touch gesture in progress owns the menu timing (its hold timer).
    if (this.pressId !== null) return;
    this.host.openMenu(id, e.clientX, e.clientY);
  }

  /** Insertion index among the OTHER tabs: how many the pointer has claimed. */
  private dropIndexFor(clientX: number): number {
    const others = this.host
      .tabs()
      .filter((t) => t.id !== this.dragId)
      .sort(
        (a, b) =>
          a.el.getBoundingClientRect().left - b.el.getBoundingClientRect().left,
      );
    let to = this.host.tabs().findIndex((t) => t.id === this.dragId);
    // Claim tabs to the right — or re-cross them on the way back.
    while (to < others.length) {
      const { el } = others[to];
      const r = el.getBoundingClientRect();
      const prev = this.crossed.get(others[to].id);
      const line = prev
        ? prev.line + r.width * STEP // returning across: w/6 past the last line
        : r.left + r.width * YIELD; // first crossing: a third in
      if (clientX <= line) break;
      this.crossed.set(others[to].id, { line, dir: "right" });
      to++;
    }
    // ... and to the left.
    while (to > 0) {
      const { el } = others[to - 1];
      const r = el.getBoundingClientRect();
      const prev = this.crossed.get(others[to - 1].id);
      const line = prev
        ? prev.line - r.width * STEP // returning across: w/6 past the last line
        : r.right - r.width * YIELD; // first crossing: a third in
      if (clientX >= line) break;
      this.crossed.set(others[to - 1].id, { line, dir: "left" });
      to--;
    }
    return to;
  }

  private updateAutoScroll(clientX: number): void {
    const strip = this.host.strip();
    if (!strip) return;
    const rect = strip.getBoundingClientRect();
    this.autoDir =
      clientX < rect.left + EDGE_ZONE
        ? -1
        : clientX > rect.right - EDGE_ZONE
          ? 1
          : 0;
  }

  /** Tilt on the lifted tab + squeeze of the tabs it is wedged between. */
  private applyDragDecorations(): void {
    if (this.dragId === null) return;
    const dragEl = this.host.tabs().find((t) => t.id === this.dragId)?.el;
    if (dragEl && !prefersReducedMotion()) {
      dragEl.style.rotate = `${Math.max(-4, Math.min(4, this.dragVx * 2))}deg`;
    }
    const ids = this.host.tabs().map((t) => t.id);
    const i = ids.indexOf(this.dragId);
    this.squeezeIds =
      prefersReducedMotion() || i === -1
        ? []
        : [ids[i - 1], ids[i + 1]].filter((n): n is number => n !== undefined);
  }

  /** Reorder live while the pointer — or the strip under a still pointer — moves. */
  private updateDrag(clientX: number): void {
    const strip = this.host.strip();
    if (this.dragId === null || !strip) return;
    // Smoothed pointer velocity feeds the tilt on the lifted tab.
    const now = performance.now();
    const dt = now - this.lastMoveT;
    if (dt > 0)
      this.dragVx += ((clientX - this.lastX) / dt - this.dragVx) * 0.3;
    this.lastMoveT = now;
    this.lastX = clientX;
    this.updateAutoScroll(clientX);
    const to = this.dropIndexFor(clientX);
    if (to !== this.host.tabs().findIndex((t) => t.id === this.dragId))
      this.host.move(this.dragId, to);
    this.applyDragDecorations();
  }

  // While the pointer sits in an edge zone the strip scrolls under it, so
  // drop positions beyond the visible tabs are reachable.
  private autoScrollStep = (): void => {
    if (this.dragId === null) return;
    const strip = this.host.strip();
    if (this.autoDir !== 0 && strip) {
      strip.scrollLeft += this.autoDir * EDGE_SPEED;
      this.host.onScroll();
      this.updateDrag(this.lastX);
    }
    this.autoRaf = requestAnimationFrame(this.autoScrollStep);
  };

  private startDrag(id: number): void {
    // The dragging style (lift, shadow) takes over from the pressed one;
    // the hold bar keeps filling (it marks the whole hold-to-menu span).
    this.pressedId = null;
    this.dragId = id;
    this.crossed = new Map();
    this.lastX = this.dragStartX;
    this.lastMoveT = performance.now();
    this.dragVx = 0;
    this.applyDragDecorations();
    this.autoRaf = requestAnimationFrame(this.autoScrollStep);
  }

  private endDrag(): void {
    clearTimeout(this.longPressTimer);
    clearTimeout(this.menuTimer);
    this.pressedId = null;
    this.holdingId = null;
    if (this.dragId !== null) {
      // Ease the tilt back out; the squeeze releases with the drag.
      this.host
        .tabs()
        .find((t) => t.id === this.dragId)
        ?.el.style.removeProperty("rotate");
      this.squeezeIds = [];
      // Swallow the click this gesture ends with (it would select the tab),
      // self-clearing so a later activation is never eaten.
      this.justDragged = true;
      setTimeout(() => {
        this.justDragged = false;
      }, 400);
    }
    this.pressId = null;
    this.dragId = null;
    this.crossed = new Map();
    this.autoDir = 0;
    cancelAnimationFrame(this.autoRaf);
    this.autoRaf = 0;
  }
}
