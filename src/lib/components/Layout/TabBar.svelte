<script lang="ts">
  import { tabsState, tabPath, tabDirty, moveTab } from '$lib/stores/tabs.svelte';
  import { tabLabels } from '$lib/utils/tab-labels';

  interface Props {
    onSelect: (id: number) => void;
    onClose: (id: number) => void;
  }

  let { onSelect, onClose }: Props = $props();

  let strip: HTMLDivElement;
  let canLeft = $state(false);
  let canRight = $state(false);
  let dragId = $state<number | null>(null);
  // Press feedback: the tab is "in hand" (mouse or touch) before it moves.
  let pressedId = $state<number | null>(null);
  // Touch only: the long-press is in progress (drawn as a filling bar).
  let holdingId = $state<number | null>(null);

  // State read directly from stores (StatusBar precedent).
  const labels = $derived(tabLabels(tabsState.tabs.map(tabPath)));

  // ── Drag to reorder ─────────────────────────────────────────────────────
  // Mouse: a press becomes a drag after DRAG_THRESHOLD px of movement.
  // Touch: only a stationary long-press does — a swipe is a strip scroll
  // and cancels the pending hold. Both paths share updateDrag(); move/up
  // listeners live on `document` and are removed on release (AppLayout
  // splitter precedent). Reordering is a live `moveTab` splice — it never
  // activates a tab.
  const DRAG_THRESHOLD = 4;
  const SCROLL_SLOP = 10;
  const LONG_PRESS_MS = 350;
  const EDGE_ZONE = 24;
  const EDGE_SPEED = 8;

  // Bookkeeping for the current press/drag (not rendered).
  let pressId: number | null = null;
  let dragStartX = 0;
  let lastX = 0;
  let autoDir = 0;
  let autoRaf = 0;
  let longPressTimer = 0;
  let justDragged = false;

  function tabEls(): HTMLElement[] {
    if (!strip) return [];
    return [...strip.querySelectorAll<HTMLElement>('.tab')];
  }

  function idOf(el: HTMLElement): number {
    return Number(el.dataset.id);
  }

  /** Insertion index among the OTHER tabs: how many of their centers are left of x. */
  function dropIndexFor(clientX: number): number {
    let to = 0;
    for (const el of tabEls()) {
      if (idOf(el) === dragId) continue;
      const rect = el.getBoundingClientRect();
      if (rect.left + rect.width / 2 < clientX) to++;
    }
    return to;
  }

  function updateAutoScroll(clientX: number) {
    const rect = strip.getBoundingClientRect();
    autoDir =
      clientX < rect.left + EDGE_ZONE
        ? -1
        : clientX > rect.right - EDGE_ZONE
          ? 1
          : 0;
  }

  /** Reorder live while the pointer — or the strip under a still pointer — moves. */
  function updateDrag(clientX: number) {
    if (dragId === null) return;
    lastX = clientX;
    updateAutoScroll(clientX);
    const to = dropIndexFor(clientX);
    if (to !== tabsState.tabs.findIndex((t) => t.id === dragId))
      moveTab(dragId, to);
  }

  // While the pointer sits in an edge zone the strip scrolls under it, so
  // drop positions beyond the visible tabs are reachable.
  function autoScrollStep() {
    if (dragId === null) return;
    if (autoDir !== 0) {
      strip.scrollLeft += autoDir * EDGE_SPEED;
      updateOverflow();
      updateDrag(lastX);
    }
    autoRaf = requestAnimationFrame(autoScrollStep);
  }

  function startDrag(id: number) {
    // The dragging style (lift, shadow) takes over from the pressed one.
    pressedId = null;
    holdingId = null;
    dragId = id;
    lastX = dragStartX;
    autoRaf = requestAnimationFrame(autoScrollStep);
  }

  function endDrag() {
    clearTimeout(longPressTimer);
    pressedId = null;
    holdingId = null;
    if (dragId !== null) {
      // Swallow the click this gesture ends with (it would select the tab),
      // self-clearing so a later activation is never eaten.
      justDragged = true;
      setTimeout(() => {
        justDragged = false;
      }, 400);
    }
    pressId = null;
    dragId = null;
    autoDir = 0;
    cancelAnimationFrame(autoRaf);
    autoRaf = 0;
  }

  function handleSelect(id: number) {
    if (justDragged) {
      justDragged = false;
      return;
    }
    onSelect(id);
  }

  function handleMouseDown(e: MouseEvent, id: number) {
    if (e.button !== 0) return;
    justDragged = false;
    pressId = id;
    pressedId = id;
    dragStartX = e.clientX;

    const move = (e: MouseEvent) => {
      if (dragId === null) {
        if (Math.abs(e.clientX - dragStartX) < DRAG_THRESHOLD) return;
        startDrag(pressId!);
      }
      updateDrag(e.clientX);
    };
    const up = () => {
      endDrag();
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  function handleTouchStart(e: TouchEvent, id: number) {
    if (e.touches.length !== 1) return;
    justDragged = false;
    pressId = id;
    pressedId = id;
    holdingId = id;
    dragStartX = e.touches[0].clientX;
    clearTimeout(longPressTimer);
    longPressTimer = window.setTimeout(() => {
      if (pressId !== null) startDrag(pressId);
    }, LONG_PRESS_MS);

    const move = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      if (dragId === null) {
        // Before the hold completes a movement is a strip scroll (or a
        // jitter): let it scroll and drop the pending hold.
        if (Math.abs(x - dragStartX) > SCROLL_SLOP) {
          clearTimeout(longPressTimer);
          pressedId = null;
          holdingId = null;
        }
        return;
      }
      e.preventDefault(); // non-passive: the drag owns the gesture now
      updateDrag(x);
    };
    const end = (e: TouchEvent) => {
      // Kill the synthetic click a drag ends with (a tap keeps its click).
      if (dragId !== null && e.cancelable) e.preventDefault();
      endDrag();
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
  }

  function updateOverflow() {
    canLeft = strip.scrollLeft > 0;
    canRight = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
  }

  function handleWheel(e: WheelEvent) {
    // Ctrl/Cmd+wheel is the app zoom (handleZoomWheel on window).
    if (e.ctrlKey || e.metaKey) return;
    strip.scrollLeft += e.deltaY || e.deltaX;
  }

  // Re-measure when the strip resizes or the tab set/labels change.
  $effect(() => {
    void labels;
    updateOverflow();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(strip);
    return () => observer.disconnect();
  });

  // Keep the active tab in view.
  $effect(() => {
    void tabsState.activeId;
    strip.querySelector('.tab.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });

  // ── FLIP: tabs slide into their new slots on any reorder ────────────────
  // Positions are captured before the DOM patch ($effect.pre) and compared
  // after ($effect); the delta animates away over 150ms. Covers drag
  // reorders, the move-tab commands and insert/remove shifts alike. Uses
  // WAAPI rather than CSS transitions, so the app.css reduced-motion
  // override doesn't reach it — the check is explicit here. `el.animate` is
  // absent in jsdom and on old engines: skipped (reorders just snap).
  const FLIP_MS = 150;
  let flipFrom = new Map<number, number>();

  $effect.pre(() => {
    void tabsState.tabs.map((t) => t.id);
    flipFrom = new Map();
    for (const el of tabEls()) flipFrom.set(idOf(el), el.getBoundingClientRect().left);
  });

  $effect(() => {
    void tabsState.tabs.map((t) => t.id);
    // (typeof guard: jsdom has no matchMedia.)
    if (
      typeof matchMedia === 'function' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    for (const el of tabEls()) {
      const from = flipFrom.get(idOf(el));
      if (from === undefined) continue;
      const dx = from - el.getBoundingClientRect().left;
      if (dx === 0) continue;
      el.animate?.([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], {
        duration: FLIP_MS,
        easing: 'ease-in-out',
      });
    }
  });
</script>

<div class="tab-bar" class:can-left={canLeft} class:can-right={canRight}>
  <div class="tab-strip" role="tablist" bind:this={strip} onwheel={handleWheel} onscroll={updateOverflow}>
    {#each tabsState.tabs as tab, i (tab.id)}
      <div
        class="tab"
        class:active={tab.id === tabsState.activeId}
        class:pressed={tab.id === pressedId}
        class:holding={tab.id === holdingId}
        class:dragging={tab.id === dragId}
        role="presentation"
        data-id={tab.id}
        onmousedown={(e) => handleMouseDown(e, tab.id)}
        ontouchstart={(e) => handleTouchStart(e, tab.id)}
      >
        <button
          class="tab-label"
          role="tab"
          aria-selected={tab.id === tabsState.activeId}
          title={labels[i]}
          onclick={() => handleSelect(tab.id)}
        >{labels[i]}{#if tabDirty(tab)}<span class="dirty"> ●</span>{/if}</button>
        <button
          class="tab-close"
          title="Close"
          aria-label="Close {labels[i]}"
          onmousedown={(e) => e.stopPropagation()}
          ontouchstart={(e) => e.stopPropagation()}
          onclick={() => onClose(tab.id)}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </button>
      </div>
    {/each}
  </div>
</div>

<style>
  .tab-bar {
    position: relative;
    display: flex;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border);
    user-select: none;
    -webkit-user-select: none;
  }

  .tab-strip {
    display: flex;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tab-strip::-webkit-scrollbar {
    display: none;
  }

  /* Scroll indicators: a fade with a chevron on each side that has more tabs. */
  .tab-bar::before,
  .tab-bar::after {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 24px;
    display: none;
    align-items: center;
    color: var(--text-secondary);
    pointer-events: none;
    z-index: 1;
  }

  .tab-bar.can-left::before {
    content: '‹';
    display: flex;
    left: 0;
    padding-left: 4px;
    background: linear-gradient(to right, var(--bg-secondary) 50%, transparent);
  }

  .tab-bar.can-right::after {
    content: '›';
    display: flex;
    right: 0;
    justify-content: flex-end;
    padding-right: 4px;
    background: linear-gradient(to left, var(--bg-secondary) 50%, transparent);
  }

  /* Shrinks from the full label down to just the close button, then the
     strip scrolls. The explicit min-width overrides the min-content size. */
  .tab {
    display: flex;
    align-items: center;
    flex: 0 1 auto;
    min-width: 28px;
    border-right: 1px solid var(--border);
    color: var(--text-secondary);
    position: relative;
    cursor: grab;
    transition:
      background 150ms ease-in-out,
      translate 150ms ease-in-out,
      scale 150ms ease-in-out,
      box-shadow 150ms ease-in-out;
  }

  .tab:hover {
    background: var(--bg-hover);
  }

  .tab.active {
    background: var(--bg-primary);
    color: var(--text-primary);
    box-shadow: inset 0 -2px 0 var(--accent);
  }

  /* Pressed: the tab is in hand — the pick-up affordance that says "this
     can be moved" before the drag itself starts. */
  .tab.pressed {
    background: var(--bg-tertiary);
    translate: 0 1px;
    cursor: grabbing;
  }

  /* Touch long-press progress: the bar fills exactly when the drag
     engages. Keep the duration in sync with LONG_PRESS_MS. */
  .tab.holding::after {
    content: '';
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    background: var(--accent);
    animation: hold-progress 350ms linear forwards;
  }

  @keyframes hold-progress {
    from {
      width: 0;
    }
    to {
      width: 100%;
    }
  }

  /* While reordering, the tab is lifted out of the strip as a raised card
     that trails the pointer. The lift uses the independent translate/scale
     properties so FLIP transform animations can compose with it. */
  .tab.dragging {
    background: var(--bg-primary);
    color: var(--text-primary);
    border-radius: 6px;
    box-shadow: var(--shadow-md);
    translate: 0 -2px;
    scale: 1.02;
    z-index: 2;
    cursor: grabbing;
  }

  .tab-label {
    flex: 0 1 auto;
    min-width: 0;
    padding: 8px 4px 8px 12px;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: inherit;
  }

  .dirty {
    color: var(--accent);
  }

  .tab-close {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    width: 20px;
    height: 20px;
    margin-right: 4px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .tab-close:hover {
    background: var(--bg-tertiary);
    color: var(--text-primary);
  }

  .tab-label:focus-visible,
  .tab-close:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
</style>
