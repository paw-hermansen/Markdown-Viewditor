/**
 * Popup scaffold (PR-16): one placement + settle + dismissal contract for the
 * anchored popups, on top of the pure placement math in `popup-placement.ts`.
 */

import {
  anchorPopup,
  computePopupPlacement,
  findClipRect,
  naturalBoxHeight,
  type PopupRect,
} from "./popup-placement";

export type DismissReason =
  "outside" | "escape" | "scroll" | "resize" | "hover-out";

export interface PopupControllerConfig {
  anchor?: "trigger" | "cursor";
  clip?: "ancestor" | "viewport";
  align?: "left" | "right" | (() => "left" | "right");
  openDirection?: "down" | "up" | "flip";
  gap?: number;
  capHeight?: boolean;
  onDismiss?: (reason: DismissReason) => void;
  focus?: { initial?: () => void; restore?: () => void };
  /** What a window resize does. Default "re-place". */
  onResize?: "re-place" | "dismiss";
  /** What a scroll does. Default "dismiss". */
  onScroll?: "dismiss" | "ignore";
  /** Whether to measure and write placement styles. Default true (CSS-modal
   * popups like the CommandPalette set this false and keep their own CSS). */
  place?: boolean;
  /**
   * Extra elements to treat as "inside" the popup for outside-click
   * dismissal — e.g. a submenu rendered outside this popup's DOM. Default:
   * none.
   */
  getExtraElements?: () => (HTMLElement | null)[];
  /**
   * "absolute" (default) writes `left`/`right` offsets for a popup inside a
   * positioned ancestor (anchorPopup). "fixed" writes viewport `left`/`top`
   * for a `position: fixed` popup (SelectField).
   */
  position?: "absolute" | "fixed";
  /** Minimum popup width in px (fixed mode). */
  minWidth?: number;
}

export interface PopupControllerOptions {
  /** Separate element to measure as the trigger (defaults to the anchor). */
  getTrigger?: () => HTMLElement | null;
}

export interface PopupController {
  /** Settle one frame, measure and write the inline styles. */
  place: () => void;
  /** Install dismissal listeners (bubble-phase outside click, Escape —
   * which the listener claims via `preventDefault`). */
  open: () => void;
  /** Remove listeners and clean up. */
  close: () => void;
  destroy: () => void;
}

function clampFlip(
  trigger: PopupRect,
  clip: PopupRect,
  popupHeight: number,
  gap: number,
): "down" | "up" {
  const spaceDown = clip.bottom - trigger.bottom - gap;
  const spaceUp = trigger.top - clip.top - gap;
  return spaceDown >= popupHeight || spaceDown >= spaceUp ? "down" : "up";
}

/**
 * Controller factory: owns rAF settle → measure → place, resize re-place,
 * bubble-phase outside-click, Escape, and listener cleanup.
 *
 * Style application is one convention: direct `style.*` writes (the StatusBar
 * tests read `pop.style.*`), so the surface keeps its `element.style` as the
 * source of truth.
 */
export function createPopupController(
  getPopup: () => HTMLElement | null,
  getAnchor: () => HTMLElement | null,
  config: PopupControllerConfig = {},
  options: PopupControllerOptions = {},
): PopupController {
  const {
    anchor = "trigger",
    clip = "ancestor",
    align = "right",
    openDirection = "down",
    gap = 4,
    capHeight = true,
    onDismiss,
    focus,
    onResize = "re-place",
    onScroll = "dismiss",
    position = "absolute",
    place: shouldPlace = true,
    minWidth = 120,
  } = config;

  let raf = 0;
  let attached = false;

  function place(): void {
    if (!shouldPlace) return;
    const popup = getPopup();
    const anchorEl = getAnchor();
    if (!popup) return;

    const clipRect =
      clip === "viewport"
        ? {
            left: 0,
            top: 0,
            right: window.innerWidth,
            bottom: window.innerHeight,
          }
        : findClipRect(popup);

    const triggerEl = options.getTrigger ? options.getTrigger() : anchorEl;
    const triggerRect: PopupRect =
      anchor === "cursor" && triggerEl
        ? triggerEl.getBoundingClientRect()
        : (triggerEl?.getBoundingClientRect() ?? {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
          });

    const alignVal = typeof align === "function" ? align() : align;
    const height = capHeight
      ? Math.min(naturalBoxHeight(popup), 400)
      : naturalBoxHeight(popup);

    const direction =
      openDirection === "flip"
        ? clampFlip(triggerRect, clipRect, height, gap)
        : openDirection;

    const rawWidth = popup.getBoundingClientRect().width;
    const popupWidth =
      position === "fixed"
        ? Math.max(rawWidth, triggerRect.right - triggerRect.left, minWidth)
        : rawWidth;

    const placement = computePopupPlacement({
      trigger: triggerRect,
      clip: clipRect,
      popup: { width: popupWidth, height },
      align: alignVal,
      openDirection: direction,
      gap,
    });

    if (position === "fixed") {
      const top =
        direction === "up"
          ? triggerRect.top - gap - placement.maxHeight
          : triggerRect.bottom + gap;
      popup.style.left = `${placement.left}px`;
      popup.style.top = `${top}px`;
      popup.style.minWidth = `${popupWidth}px`;
      popup.style.maxHeight = `${placement.maxHeight}px`;
      if (placement.maxWidth !== undefined) {
        popup.style.maxWidth = `${placement.maxWidth}px`;
      }
      return;
    }

    const wrapper = anchorEl?.getBoundingClientRect() ?? triggerRect;
    const anch = anchorPopup(wrapper, placement, rawWidth, alignVal);

    popup.style.left = anch.left;
    popup.style.right = anch.right;
    if (capHeight) {
      popup.style.maxHeight = `${placement.maxHeight}px`;
    }
    if (placement.maxWidth !== undefined) {
      popup.style.maxWidth = `${placement.maxWidth}px`;
    }
  }

  function onDocClick(e: MouseEvent): void {
    const popup = getPopup();
    const anchorEl = getAnchor();
    const target = e.target as Node;
    if (popup?.contains(target)) return;
    if (anchorEl?.contains(target)) return;
    if (config.getExtraElements?.().some((el) => el?.contains(target))) return;
    onDismiss?.("outside");
  }

  function onDocKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      // Claim the key like the other Escape consumers (focusTrap,
      // SelectField): global handlers such as the find bar's close skip
      // events another handler already prevented, so dismissing this popup
      // must not also dismiss whatever is layered below it.
      e.preventDefault();
      onDismiss?.("escape");
    }
  }

  function handleScroll(): void {
    if (onScroll === "dismiss") onDismiss?.("scroll");
  }

  function handleResize(): void {
    if (onResize === "dismiss") {
      onDismiss?.("resize");
    } else {
      place();
    }
  }

  function open(): void {
    if (attached) return;
    attached = true;
    // Bubble-phase so the StatusBar's stopPropagation dance still runs first.
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onDocKeydown);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);
    raf = requestAnimationFrame(place);
  }

  function close(): void {
    if (!attached) return;
    attached = false;
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("keydown", onDocKeydown);
    window.removeEventListener("scroll", handleScroll, true);
    window.removeEventListener("resize", handleResize);
    cancelAnimationFrame(raf);
  }

  function destroy(): void {
    close();
    focus?.restore?.();
  }

  return { place, open, close, destroy };
}

export interface ListNavOptions {
  /**
   * Which arrow keys step: "vertical" (menu lists — the default),
   * "horizontal" (toolbar rows), or "both" (radio-group convention: the
   * rows step with either pair).
   */
  axis?: "vertical" | "horizontal" | "both";
  /** Home/End jump to the first/last item (default true). */
  homeEnd?: boolean;
  /** Enter/Space clicks the current item (default true — menu lists). */
  enterSpace?: boolean;
  /** A step moves focus AND activates (radio groups). */
  activate?: boolean;
}

/**
 * Shared keyboard navigation for list-like rows: menu popups
 * (DropdownButton, SelectField, TabContextMenu) and toolbar rows
 * (ViewToggle, EditorToolbar). Wrap-around stepping with the same
 * bracketing math everywhere — from an untracked focus (the container
 * itself) a backward step lands on the second-to-last item, the quirk the
 * hand-rolled versions all shared.
 */
export function listNav(
  e: KeyboardEvent,
  items: HTMLElement[],
  currentIndex: number,
  options: ListNavOptions = {},
): boolean {
  const {
    axis = "vertical",
    homeEnd = true,
    enterSpace = true,
    activate = false,
  } = options;
  const step = (next: number) => {
    e.preventDefault();
    items[next]?.focus();
    if (activate) items[next]?.click();
  };
  const nextKeys =
    axis === "both"
      ? ["ArrowDown", "ArrowRight"]
      : axis === "horizontal"
        ? ["ArrowRight"]
        : ["ArrowDown"];
  const prevKeys =
    axis === "both"
      ? ["ArrowUp", "ArrowLeft"]
      : axis === "horizontal"
        ? ["ArrowLeft"]
        : ["ArrowUp"];

  if (nextKeys.includes(e.key)) {
    step((currentIndex + 1) % items.length);
    return true;
  }
  if (prevKeys.includes(e.key)) {
    step((currentIndex - 1 + items.length) % items.length);
    return true;
  }
  if (homeEnd && e.key === "Home") {
    step(0);
    return true;
  }
  if (homeEnd && e.key === "End") {
    step(items.length - 1);
    return true;
  }
  if (enterSpace && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    if (currentIndex >= 0) items[currentIndex]?.click();
    return true;
  }
  return false;
}

/**
 * Mutual-exclusion toggle group (StatusBar's popover trio): opening one
 * closes the others. State lives outside (a `$state` cell in the caller) so it
 * can drive reactive templates — this helper only owns the toggle logic.
 */
export function exclusiveGroup(
  ids: string[],
  state: { get: () => string | null; set: (id: string | null) => void },
): {
  toggle: (id: string) => void;
  close: () => void;
} {
  const known = new Set(ids);
  return {
    toggle(id: string) {
      if (!known.has(id)) return;
      state.set(state.get() === id ? null : id);
    },
    close() {
      state.set(null);
    },
  };
}

/**
 * `use:popup` Svelte action: the one-line contract over
 * {@link createPopupController}. Attach to the popup element; the anchor
 * defaults to the popup itself (dismissal-only) and can be overridden via
 * `getAnchor`/`getTrigger`.
 */
export type PopupActionConfig = PopupControllerConfig & {
  getAnchor?: () => HTMLElement | null;
  getTrigger?: () => HTMLElement | null;
};

export function popup(node: HTMLElement, config: PopupActionConfig = {}) {
  let ctl = make(node, config);
  ctl.open();

  function make(el: HTMLElement, cfg: PopupActionConfig): PopupController {
    const { getAnchor, getTrigger, ...controllerConfig } = cfg;
    return createPopupController(
      () => el,
      getAnchor ?? (() => el),
      controllerConfig,
      { getTrigger },
    );
  }

  return {
    update(newConfig: PopupActionConfig = {}) {
      ctl.destroy();
      ctl = make(node, newConfig);
      ctl.open();
    },
    destroy() {
      ctl.destroy();
    },
  };
}
