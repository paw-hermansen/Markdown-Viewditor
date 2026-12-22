<script lang="ts">
  import { MAX_DISPLAY_LINES, type UsedFeature } from '$lib/utils/markdown-levels';

  interface Props {
    /** The popover element (the popup controller places and measures it). */
    pop?: HTMLElement | undefined;
    violations: UsedFeature[];
    messageFor: (v: UsedFeature) => string;
    onScroll: (e: Event) => void;
  }

  let {
    pop = $bindable(undefined),
    violations,
    messageFor,
    onScroll,
  }: Props = $props();
</script>

<div
  bind:this={pop}
  class="popover violations-popover"
  role="dialog"
  aria-label="Feature violations"
  tabindex="0"
  onscroll={onScroll}
>
  {#each violations as v}
    <div class="violation-row">
      <div class="violation-msg">{messageFor(v)}</div>
      {#if v.lines.length > 0}
        <div class="violation-lines">line{v.lines.length === 1 ? '' : 's'}: {v.lines.slice(0, MAX_DISPLAY_LINES).join(', ')}{v.lines.length > MAX_DISPLAY_LINES ? '\u2026' : ''}</div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .violations-popover {
    min-width: 280px;
    max-width: 360px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .violation-row {
    padding: 4px 0;
    border-bottom: 1px solid var(--border);
  }

  .violation-row:last-child {
    border-bottom: none;
  }

  .violation-msg {
    color: var(--text-primary);
  }

  .violation-lines {
    color: var(--text-muted);
    font-size: 11px;
    margin-top: 2px;
  }
</style>
