<script lang="ts">
  import { tabsState, tabPath, tabDirty, moveTab, moveTabBy } from '$lib/stores/tabs.svelte';
  import { tabLabels } from '$lib/utils/tab-labels';
  import { shortcutLabelFor } from '$lib/commands/registry.svelte';
  import { toast } from '$lib/stores/toast.svelte';
  import { isMacPlatform } from '$lib/utils/keyboard';
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { Spring } from 'svelte/motion';
  import { untrack } from 'svelte';
  import { tooltip } from '$lib/utils/tooltip';
  import Icon from '../Icon.svelte';
  import { writeText } from '@tauri-apps/plugin-clipboard-manager';
  import { revealItemInDir } from '@tauri-apps/plugin-opener';
  import TabContextMenu, { type TabMenuEntry } from './TabContextMenu.svelte';

  interface Props {
    onSelect: (id: number) => void;
    onClose: (id: number) => void;
    /** Close every tab except `id` (unsaved prompts; Cancel aborts the batch). */
    onCloseOthers: (id: number) => void;
    /** Close the tabs right of `id` in visible order (same prompt rules). */
    onCloseToRight: (id: number) => void;
    /** Move tab `id` to window `target` (null = a fresh "New Window"). */
    onMoveToWindow: (id: number, target: string | null) => void;
    /** Copy tab `id` to window `target` (null = a fresh "New Window"). */
    onCopyToWindow: (id: number, target: string | null) => void;
  }

  let {
    onSelect,
    onClose,
    onCloseOthers,
    onCloseToRight,
    onMoveToWindow,
    onCopyToWindow,
  }: Props = $props();

  let strip: HTMLDivElement;
  let canLeft = $state(false);
  let canRight = $state(false);
  let dragId = $state<number | null>(null);
  // Press feedback: the tab is "in hand" (mouse or touch) before it moves.
  let pressedId = $state<number | null>(null);
  // Touch only: the long-press is in progress (drawn as a filling bar).
  let holdingId = $state<number | null>(null);
  // The open context menu (right-click, Shift+F10, or the touch hold).
  let menu = $state<{ id: number; x: number; y: number } | null>(null);

  // State read directly from stores (StatusBar precedent).
  const labels = $derived(tabLabels(tabsState.tabs.map(tabPath)));

  // ── Drag to reorder ─────────────────────────────────────────────────────
  // Mouse: a press becomes a drag after DRAG_THRESHOLD px of movement.
  // Touch: only a stationary long-press does — a swipe is a strip scroll
  // and cancels the pending hold. Holding still past HOLD_MENU_MS opens the
  // context menu instead (the drag is dropped). Both drag paths share
  // updateDrag(); move/up listeners live on `document` and are removed on
  // release (AppLayout splitter precedent). Reordering is a live `moveTab`
  // splice — it never activates a tab.
  const DRAG_THRESHOLD = 4;
  const SCROLL_SLOP = 10;
  const LONG_PRESS_MS = 350;
  const HOLD_MENU_MS = 800;
  const EDGE_ZONE = 24;
  const EDGE_SPEED = 8;

  // Bookkeeping for the current press/drag (not rendered).
  let pressId: number | null = null;
  let dragStartX = 0;
  let lastX = 0;
  let dragVx = 0;
  let lastMoveT = 0;
  let autoDir = 0;
  let autoRaf = 0;
  let longPressTimer = 0;
  let menuTimer = 0;
  let openedMenu = false;
  let justDragged = false;
  // Tabs flanking the dragged one — drawn slightly squeezed while dragging.
  let squeezeIds = $state<number[]>([]);

  function tabEls(): HTMLElement[] {
    if (!strip) return [];
    return [...strip.querySelectorAll<HTMLElement>('.tab')];
  }

  function idOf(el: HTMLElement): number {
    return Number(el.dataset.id);
  }

  // Swap thresholds, measured from the edge the neighbor shares with the
  // dragged tab's slot: it yields the first time once the pointer is a
  // third of its width past that edge (early — the drag must feel light).
  // Every return across the same boundary needs a sixth of the width more
  // travel than the crossing before it, so the pair of thresholds brackets
  // a hysteresis band where the claim is held — the tab cannot flutter at
  // the boundary. The last crossing's threshold is remembered per tab.
  const YIELD = 1 / 3;
  const STEP = 1 / 6;
  let crossed = new Map<number, { line: number; dir: 'left' | 'right' }>();

  /** Insertion index among the OTHER tabs: how many the pointer has claimed. */
  function dropIndexFor(clientX: number): number {
    const others = tabEls()
      .filter((el) => idOf(el) !== dragId)
      .sort(
        (a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left,
      );
    let to = tabsState.tabs.findIndex((t) => t.id === dragId);
    // Claim tabs to the right — or re-cross them on the way back.
    while (to < others.length) {
      const el = others[to];
      const r = el.getBoundingClientRect();
      const prev = crossed.get(idOf(el));
      const line = prev
        ? prev.line + r.width * STEP // returning across: w/6 past the last line
        : r.left + r.width * YIELD; // first crossing: a third in
      if (clientX <= line) break;
      crossed.set(idOf(el), { line, dir: 'right' });
      to++;
    }
    // ... and to the left.
    while (to > 0) {
      const el = others[to - 1];
      const r = el.getBoundingClientRect();
      const prev = crossed.get(idOf(el));
      const line = prev
        ? prev.line - r.width * STEP // returning across: w/6 past the last line
        : r.right - r.width * YIELD; // first crossing: a third in
      if (clientX >= line) break;
      crossed.set(idOf(el), { line, dir: 'left' });
      to--;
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

  /** Tilt on the lifted tab + squeeze of the tabs it is wedged between. */
  function applyDragDecorations() {
    if (dragId === null) return;
    const dragEl = tabEls().find((el) => idOf(el) === dragId);
    if (dragEl && !prefersReducedMotion()) {
      dragEl.style.rotate = `${Math.max(-4, Math.min(4, dragVx * 2))}deg`;
    }
    const ids = tabsState.tabs.map((t) => t.id);
    const i = ids.indexOf(dragId);
    squeezeIds =
      prefersReducedMotion() || i === -1
        ? []
        : [ids[i - 1], ids[i + 1]].filter((n): n is number => n !== undefined);
  }

  /** Reorder live while the pointer — or the strip under a still pointer — moves. */
  function updateDrag(clientX: number) {
    if (dragId === null || !strip) return;
    // Smoothed pointer velocity feeds the tilt on the lifted tab.
    const now = performance.now();
    const dt = now - lastMoveT;
    if (dt > 0) dragVx += ((clientX - lastX) / dt - dragVx) * 0.3;
    lastMoveT = now;
    lastX = clientX;
    updateAutoScroll(clientX);
    const to = dropIndexFor(clientX);
    if (to !== tabsState.tabs.findIndex((t) => t.id === dragId))
      moveTab(dragId, to);
    applyDragDecorations();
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
    // The dragging style (lift, shadow) takes over from the pressed one;
    // the hold bar keeps filling (it marks the whole hold-to-menu span).
    pressedId = null;
    dragId = id;
    crossed = new Map();
    lastX = dragStartX;
    lastMoveT = performance.now();
    dragVx = 0;
    applyDragDecorations();
    autoRaf = requestAnimationFrame(autoScrollStep);
  }

  function endDrag() {
    clearTimeout(longPressTimer);
    clearTimeout(menuTimer);
    pressedId = null;
    holdingId = null;
    if (dragId !== null) {
      // Ease the tilt back out; the squeeze releases with the drag.
      tabEls()
        .find((el) => idOf(el) === dragId)
        ?.style.removeProperty('rotate');
      squeezeIds = [];
      // Swallow the click this gesture ends with (it would select the tab),
      // self-clearing so a later activation is never eaten.
      justDragged = true;
      setTimeout(() => {
        justDragged = false;
      }, 400);
    }
    pressId = null;
    dragId = null;
    crossed = new Map();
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
    openedMenu = false;
    pressId = id;
    pressedId = id;
    holdingId = id;
    dragStartX = e.touches[0].clientX;
    clearTimeout(longPressTimer);
    clearTimeout(menuTimer);
    longPressTimer = window.setTimeout(() => {
      if (pressId !== null) startDrag(pressId);
    }, LONG_PRESS_MS);
    // Holding still past the pickup opens the context menu (the drag is
    // dropped): one finger gets scroll, drag and menu without conflicts.
    menuTimer = window.setTimeout(() => {
      const held = pressId;
      if (held === null) return;
      openedMenu = true;
      endDrag();
      const rect = tabEls()
        .find((el) => idOf(el) === held)
        ?.getBoundingClientRect();
      openMenuFor(held, (rect?.left ?? 0) + 8, (rect?.bottom ?? 0));
    }, HOLD_MENU_MS);

    const move = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      if (Math.abs(x - dragStartX) > SCROLL_SLOP) {
        // Any real movement is a strip scroll or a drag — never the menu.
        clearTimeout(longPressTimer);
        clearTimeout(menuTimer);
        holdingId = null;
        if (dragId === null) {
          pressedId = null;
          return;
        }
      } else if (dragId === null) {
        return; // jitter before the hold completes
      }
      e.preventDefault(); // non-passive: the drag owns the gesture now
      updateDrag(x);
    };
    const end = (e: TouchEvent) => {
      // Kill the synthetic click a drag — or a menu — ends with (a plain tap
      // keeps its click).
      if ((dragId !== null || openedMenu) && e.cancelable) e.preventDefault();
      endDrag();
      openedMenu = false;
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
  }

  // ── Context menu ────────────────────────────────────────────────────────
  // Right-click (mouse), Shift+F10 / the ContextMenu key, or the touch hold.
  // Acts on the *pressed* tab and never activates it.

  function openMenuFor(id: number, x: number, y: number) {
    menu = { id, x, y };
  }

  // Named (stable) callbacks: inline arrows would re-create the menu's
  // popup controller on every TabBar re-render while it is open.
  function closeMenu() {
    menu = null;
  }

  function restoreMenuFocus() {
    if (!menu) return;
    strip
      .querySelector<HTMLButtonElement>(`.tab[data-id="${menu.id}"] .tab-label`)
      ?.focus();
  }

  function handleContextMenu(e: MouseEvent, id: number) {
    e.preventDefault();
    // stopPropagation: the app's global context-menu suppression (+layout)
    // never sees this, and the menu is ours alone.
    e.stopPropagation();
    // A touch gesture in progress owns the menu timing (its hold timer).
    if (pressId !== null) return;
    openMenuFor(id, e.clientX, e.clientY);
  }

  function handleLabelKeydown(e: KeyboardEvent, id: number) {
    if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
    e.preventDefault();
    const rect = tabEls()
      .find((el) => idOf(el) === id)
      ?.getBoundingClientRect();
    openMenuFor(id, (rect?.left ?? 0) + 8, (rect?.bottom ?? 0));
  }

  // Windows names its file manager, macOS its Finder; elsewhere the honest
  // description of what happens (Linux has no reveal-with-selection).
  const revealLabel = /Windows/i.test(navigator?.userAgent ?? '')
    ? 'Reveal in File Explorer'
    : isMacPlatform()
      ? 'Reveal in Finder'
      : 'Open Containing Folder';

  /** Leaf file actions: no page state, so the menu runs them directly. */
  async function copyPath(path: string) {
    try {
      await writeText(path);
      toast.info('Path copied');
    } catch (e) {
      toast.error('Failed to copy the path', String(e));
    }
  }

  async function reveal(path: string) {
    try {
      await revealItemInDir(path);
    } catch (e) {
      toast.error('Failed to open the containing folder', String(e));
    }
  }

  // Other windows for the Move/Copy submenus, refreshed whenever the menu
  // opens — windows come and go between openings. Titles are the windows'
  // active tab names (reported via the window registry).
  let windowChoices = $state<{ label: string; title: string }[]>([]);

  function ownLabel(): string {
    try {
      return getCurrentWindow().label || 'main';
    } catch {
      return 'main'; // outside Tauri (tests, plain-browser dev)
    }
  }

  $effect(() => {
    if (!menu) return;
    const me = ownLabel();
    void invoke<{ label: string; title: string }[]>('list_windows')
      .then((wins) => {
        windowChoices = wins.filter((w) => w.label !== me);
      })
      .catch(() => {
        // The submenu degrades to its "New Window" entry.
      });
  });

  /** Window rows + "New Window" for one of the transfer submenus. */
  function windowSubmenu(
    id: number,
    run: (target: string | null) => void,
  ): TabMenuEntry[] {
    return [
      ...windowChoices.map((w) => ({
        id: `win-${w.label}`,
        label: w.title,
        run: () => run(w.label),
      })),
      ...(windowChoices.length > 0
        ? ([{ separator: true }] as TabMenuEntry[])
        : []),
      { id: 'new-window', label: 'New Window', run: () => run(null) },
    ];
  }

  const menuItems = $derived.by((): TabMenuEntry[] => {
    const m = menu;
    if (!m) return [];
    const { id } = m;
    const { tabs } = tabsState;
    const at = tabs.findIndex((t) => t.id === id);
    const path = at < 0 ? null : tabPath(tabs[at]);
    return [
      {
        id: 'close',
        label: 'Close Tab',
        hint: shortcutLabelFor('tab.close'),
        run: () => onClose(id),
      },
      {
        id: 'close-others',
        label: 'Close Other Tabs',
        disabled: tabs.length < 2,
        run: () => onCloseOthers(id),
      },
      {
        id: 'close-right',
        label: 'Close Tabs to the Right',
        disabled: at < 0 || at >= tabs.length - 1,
        run: () => onCloseToRight(id),
      },
      { separator: true },
      {
        id: 'move-left',
        label: 'Move Left',
        hint: shortcutLabelFor('tab.moveLeft'),
        disabled: at <= 0,
        run: () => moveTabBy(id, -1),
      },
      {
        id: 'move-right',
        label: 'Move Right',
        hint: shortcutLabelFor('tab.moveRight'),
        disabled: at >= tabs.length - 1,
        run: () => moveTabBy(id, 1),
      },
      { separator: true },
      {
        id: 'move-to-window',
        label: 'Move to Window',
        items: windowSubmenu(id, (target) => onMoveToWindow(id, target)),
      },
      {
        id: 'copy-to-window',
        label: 'Copy to Window',
        items: windowSubmenu(id, (target) => onCopyToWindow(id, target)),
      },
      { separator: true },
      {
        id: 'copy-path',
        label: 'Copy Path',
        disabled: !path,
        run: () => {
          if (path) void copyPath(path);
        },
      },
      {
        id: 'reveal',
        label: revealLabel,
        disabled: !path,
        run: () => {
          if (path) void reveal(path);
        },
      },
    ];
  });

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
  // after ($effect). Each tab's delta becomes a spring that flies its offset
  // back to zero with momentum; the instantaneous jump a reorder needs (the
  // tab must visually continue from where it was) is kept OUTSIDE the spring
  // in `jumps`, so an interrupted spring keeps its velocity — whiplashing a
  // tab between slots chains the motion instead of restarting it. Covers
  // drag reorders, the move-tab commands and insert/remove shifts alike.
  // Springs are JS-driven, so the app.css reduced-motion override doesn't
  // reach them — the check is explicit here.
  const springs = new Map<number, Spring<number>>();
  const jumps = new Map<number, number>();
  let flipFrom = new Map<number, number>();
  // Bumped when a spring is created so the repaint effect picks it up.
  let springVersion = $state(0);

  function prefersReducedMotion(): boolean {
    // (typeof guard: jsdom has no matchMedia.)
    return (
      typeof matchMedia === 'function' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function springFor(id: number): Spring<number> {
    let s = springs.get(id);
    if (!s) {
      s = new Spring(0, { stiffness: 0.2, damping: 0.72 });
      springs.set(id, s);
      springVersion++;
    }
    return s;
  }

  function paintFlip() {
    for (const el of tabEls()) {
      const id = idOf(el);
      const x = (springs.get(id)?.current ?? 0) + (jumps.get(id) ?? 0);
      el.style.transform = x > 0.05 || x < -0.05 ? `translateX(${x}px)` : '';
    }
  }

  $effect.pre(() => {
    void tabsState.tabs.map((t) => t.id);
    flipFrom = new Map();
    for (const el of tabEls()) flipFrom.set(idOf(el), el.getBoundingClientRect().left);
  });

  // One-shot per reorder: fold each layout delta into the tab's jump and
  // re-target its spring (the repaint effect handles the frames after).
  $effect(() => {
    const ids = tabsState.tabs.map((t) => t.id);
    for (const id of [...springs.keys()]) {
      if (!ids.includes(id)) {
        springs.delete(id);
        jumps.delete(id);
      }
    }
    if (prefersReducedMotion()) return;
    for (const el of tabEls()) {
      const from = flipFrom.get(idOf(el));
      if (from === undefined) continue;
      const dx = from - el.getBoundingClientRect().left;
      if (dx === 0) continue;
      const id = idOf(el);
      const jump = (jumps.get(id) ?? 0) + dx;
      jumps.set(id, jump);
      springFor(id).target = -jump;
    }
    // Each capture folds exactly once: consuming the map makes any
    // re-run of this effect a no-op instead of double-counting deltas.
    flipFrom = new Map();
    // untracked: painting must not subscribe this effect to the springs'
    // ticks — it would re-fold the same delta on every frame.
    untrack(paintFlip);
  });

  // Per-frame repaint while any spring flies (reads the springs' reactive
  // `current`, so this re-runs on every tick).
  $effect(() => {
    void springVersion;
    for (const s of springs.values()) void s.current;
    paintFlip();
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
        class:squeezed={squeezeIds.includes(tab.id)}
        role="presentation"
        data-id={tab.id}
        onmousedown={(e) => handleMouseDown(e, tab.id)}
        ontouchstart={(e) => handleTouchStart(e, tab.id)}
        oncontextmenu={(e) => handleContextMenu(e, tab.id)}
      >
        <button
          class="tab-label"
          role="tab"
          aria-selected={tab.id === tabsState.activeId}
          use:tooltip
          title={labels[i]}
          onclick={() => handleSelect(tab.id)}
          onkeydown={(e) => handleLabelKeydown(e, tab.id)}
        >{labels[i]}{#if tabDirty(tab)}<span class="dirty"> ●</span>{/if}</button>
        <button
          class="tab-close"
          use:tooltip
          title="Close"
          aria-label="Close {labels[i]}"
          onmousedown={(e) => e.stopPropagation()}
          ontouchstart={(e) => e.stopPropagation()}
          onclick={() => onClose(tab.id)}
        >
          <Icon name="x" size={10} strokeWidth={2.5} />
        </button>
      </div>
    {/each}
  </div>
  {#if menu}
    <TabContextMenu
      x={menu.x}
      y={menu.y}
      items={menuItems}
      onClose={closeMenu}
      restoreFocus={restoreMenuFocus}
    />
  {/if}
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
      rotate 150ms ease-out,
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

  /* Touch hold progress: the tab lifts into the drag at LONG_PRESS_MS and
     the bar completes at HOLD_MENU_MS (menu). Keep the duration in sync
     with HOLD_MENU_MS. */
  .tab.holding::after {
    content: '';
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    background: var(--accent);
    animation: hold-progress 800ms linear forwards;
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
     that trails the pointer, tilting with drag velocity (set inline) and
     ramping to its lifted scale/shadow. The lift uses the independent
     translate/scale/rotate properties so FLIP transform animations can
     compose with it. */
  .tab.dragging {
    background: var(--bg-primary);
    color: var(--text-primary);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-lg);
    translate: 0 -4px;
    scale: 1.05;
    z-index: 2;
    cursor: grabbing;
  }

  /* The two tabs the dragged one is wedged between give a little room. */
  .tab.squeezed {
    scale: 0.96;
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
    border-radius: var(--radius-xs);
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
