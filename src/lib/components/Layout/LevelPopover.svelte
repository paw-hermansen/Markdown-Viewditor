<script lang="ts">
  import FeatureChecklist from './FeatureChecklist.svelte';
  import type { FeatureToggle, MarkdownLevel } from '$lib/utils/markdown-levels';

  interface Props {
    /** The popover element (the popup controller places and measures it). */
    pop?: HTMLElement | undefined;
    /** The level rows, labels prebuilt by the status bar. */
    options: { value: MarkdownLevel; label: string }[];
    activeLevel: MarkdownLevel;
    toggles: FeatureToggle[];
    enabledIds: string[];
    onSelectLevel: (level: MarkdownLevel) => void;
    onToggleFeature: (id: string, on: boolean) => void;
    onScroll: (e: Event) => void;
  }

  let {
    pop = $bindable(undefined),
    options,
    activeLevel,
    toggles,
    enabledIds,
    onSelectLevel,
    onToggleFeature,
    onScroll,
  }: Props = $props();
</script>

<div
  bind:this={pop}
  class="popover level-popover"
  role="dialog"
  aria-label="Markdown level and feature toggles"
  tabindex="0"
  onscroll={onScroll}
>
  <div class="level-options">
    {#each options as opt}
      <button
        class="level-option"
        class:active={activeLevel === opt.value}
        onclick={(e) => { e.stopPropagation(); onSelectLevel(opt.value); }}
      >
        {opt.label}
      </button>
    {/each}
  </div>
  <div class="popover-divider"></div>
  <FeatureChecklist {toggles} {enabledIds} onToggle={onToggleFeature} />
</div>

<style>
  .level-options {
    /* 2x2 grid: the four level choices in two rows instead of four, so the
       feature checklist below starts higher and scrolls less. */
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px;
  }

  .level-option {
    text-align: left;
    background: transparent;
    border: none;
    color: var(--text-primary);
    cursor: pointer;
    padding: 4px 6px;
    border-radius: var(--radius-sm);
    font: inherit;
  }

  .level-option:hover {
    background: var(--bg-hover);
  }

  .level-option.active {
    background: var(--accent-tint);
    color: var(--accent);
  }

  .popover-divider {
    height: 1px;
    background: var(--border);
    margin: 6px 0;
  }
</style>
