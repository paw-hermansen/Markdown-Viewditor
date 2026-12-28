<script lang="ts">
  /**
   * The floating tooltip bubble — one per window (rendered by AppLayout),
   * positioned from the anchor's rect in stores/tooltip.svelte.ts.
   * DOM-rendered so it scales with the app's webview page zoom (native
   * `title` tooltips never do). `pointer-events: none` throughout.
   */
  import { tooltipState } from '$lib/stores/tooltip.svelte';

  let el: HTMLDivElement | undefined = $state();

  /** "Label (Ctrl+K)" → label + key groups; chips split on '+'. */
  let parsed = $derived(parseText(tooltipState.text));

  function parseText(text: string): {
    main: string;
    groups: string[][] | null;
  } {
    const m = text.match(/^(.*?)[\s]*\(([^()]+)\)\s*$/);
    if (!m) return { main: text, groups: null };
    const groups = m[2]
      .split(/\s*(?:,\s*or\s*|,\s*|\/)\s*/)
      .filter(Boolean);
    // Only a parenthetical made purely of key tokens is a shortcut block;
    // prose like "(last 24 hours)" stays part of the text.
    if (groups.some((g) => /\s/.test(g))) return { main: text, groups: null };
    // A path (e.g. a tab's full-path hint) is never a shortcut, even when its
    // filename ends in a bare parenthetical like "/docs/notes (1)".
    if (/[\\/]/.test(m[1])) return { main: text, groups: null };
    return {
      main: m[1].trim(),
      groups: groups.map((group) => {
        const keys = group.split('+').filter(Boolean);
        if (group.endsWith('+')) keys.push('+');
        return keys;
      }),
    };
  }

  $effect(() => {
    if (!tooltipState.visible || !el) return;
    // Measure after render, then settle with transform — a left/top change
    // would alter the shrink-to-fit width (viewport minus left) and squeeze
    // the text vertical near the window's right edge. Center on the anchor,
    // clamp into the window, flip above when there is no room below. Reads
    // no reactive state after the guard, so the style writes cannot loop.
    const { anchor } = tooltipState;
    const margin = 8;
    const rect = el.getBoundingClientRect();
    const left = Math.min(
      Math.max(anchor.x + anchor.w / 2 - rect.width / 2, margin),
      window.innerWidth - margin - rect.width,
    );
    let top = anchor.y + anchor.h + margin;
    if (top + rect.height > window.innerHeight - margin) {
      top = anchor.y - margin - rect.height;
    }
    el.style.transform = `translate(${Math.max(margin, left)}px, ${Math.max(margin, top)}px)`;
  });
</script>

{#if tooltipState.visible && tooltipState.text}
  <div class="tooltip" bind:this={el} role="tooltip">
    {#if tooltipState.sub}<span class="sub">{tooltipState.sub}</span>{/if}
    <div class="row">
      <span class="main">{parsed.main}</span>
      {#if parsed.groups}
        {#each parsed.groups as group, i}
          {#if i > 0}<span class="alt">or</span>{/if}
          {#each group as key}<kbd>{key}</kbd>{/each}
        {/each}
      {/if}
    </div>
  </div>
{/if}

<style>
  .tooltip {
    position: fixed;
    left: 0;
    top: 0;
    z-index: var(--z-tooltip);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    /* max-content: the width must never depend on the left offset (the
       placement runs on transform), or edge tooltips squeeze vertical. */
    width: max-content;
    max-width: 320px;
    padding: 5px 9px;
    background: var(--bg-tertiary);
    color: var(--text-primary);
    border: 1px solid var(--border);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-sm);
    font-size: 12px;
    line-height: 1.5;
    white-space: normal;
    overflow-wrap: anywhere;
    pointer-events: none;
    animation: fade-in 100ms ease-out;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .sub {
    color: var(--text-muted);
    font-size: 11px;
  }

  .main {
    min-width: 0;
  }

  .alt {
    color: var(--text-muted);
    font-size: 11px;
  }

  kbd {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 0 5px;
    border: 1px solid var(--border);
    border-radius: var(--radius-2xs);
    box-shadow: 0 1px 0 var(--border);
    background: var(--bg-secondary);
    color: var(--text-secondary);
    white-space: nowrap;
  }
</style>
