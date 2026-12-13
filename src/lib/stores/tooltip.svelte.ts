/**
 * Singleton tooltip state: one floating tooltip per window, driven by the
 * `use:tooltip` action (src/lib/utils/tooltip.ts) and rendered by
 * `components/Tooltip.svelte`. DOM-rendered on purpose — native `title`
 * tooltips are drawn by the OS at OS text size and never follow the app's
 * webview page zoom (see "App Zoom" in .agents/guides/zoom-theme-ui.md).
 */

export interface AnchorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const tooltipState = $state({
  visible: false,
  text: "",
  /** The hovered/focused element's viewport rect (CSS px). */
  anchor: { x: 0, y: 0, w: 0, h: 0 } as AnchorRect,
});

/** Hover-intent delay, matching native tooltip behavior. */
const SHOW_DELAY_MS = 500;

let showTimer: ReturnType<typeof setTimeout> | null = null;

function rectOf(el: HTMLElement): AnchorRect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** Show after a hover-intent delay (pointer interaction). */
export function scheduleTooltip(el: HTMLElement, text: string): void {
  cancelTooltip();
  if (!text) return;
  showTimer = setTimeout(() => {
    showTimer = null;
    tooltipState.text = text;
    tooltipState.anchor = rectOf(el);
    tooltipState.visible = true;
  }, SHOW_DELAY_MS);
}

/** Show immediately (keyboard focus). */
export function showTooltip(el: HTMLElement, text: string): void {
  cancelTooltip();
  if (!text) return;
  tooltipState.text = text;
  tooltipState.anchor = rectOf(el);
  tooltipState.visible = true;
}

/** Abort a pending show without touching visibility. */
export function cancelTooltip(): void {
  if (showTimer) {
    clearTimeout(showTimer);
    showTimer = null;
  }
}

export function hideTooltip(): void {
  cancelTooltip();
  tooltipState.visible = false;
}
