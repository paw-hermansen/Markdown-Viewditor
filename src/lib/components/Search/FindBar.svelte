<script lang="ts">
  import {
    closeFind,
    findNext,
    findPrev,
    findState,
    replaceActive,
    replaceAll,
    setOption,
  } from "$lib/stores/find.svelte";
  import { editorState } from "$lib/stores/editor.svelte";
  import { tooltip } from '$lib/utils/tooltip';
  import Icon from '$lib/components/Icon.svelte';

  let queryInput = $state<HTMLInputElement | undefined>();
  let replaceInput = $state<HTMLInputElement | undefined>();

  const counter = $derived(
    !findState.query
      ? ""
      : findState.invalidRegex
        ? "Invalid pattern"
        : findState.matches.length === 0
          ? findState.searching
            ? "Searching\u2026"
            : "No results"
          : `${findState.activeIndex + 1} of ${findState.matches.length}`,
  );

  /**
   * The chip, the marks in both panes and Replace all describe the same
   * region: the match as written in the source (the replace span). It shows
   * whenever that region is not just the query text — matches only the
   * source shows (syntax, link destinations) and matches that cut markup.
   */
  const chip = $derived.by(() => {
    const match = findState.matches[findState.activeIndex];
    if (!match) return null;
    const plainText =
      match.kind === "text" &&
      match.expandFrom === match.from &&
      match.expandTo === match.to;
    if (plainText) return null;
    return {
      label: "matched in source",
      code: editorState.content.slice(match.expandFrom, match.expandTo),
    };
  });

  $effect(() => {
    void findState.focusToken;
    const target =
      findState.focusField === "replace" ? replaceInput : queryInput;
    target?.focus();
    target?.select();
  });

  function handleQueryKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) findPrev();
      else findNext();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeFind();
    }
  }

  function handleReplaceKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      replaceActive();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeFind();
    }
  }
</script>

<div class="find-bar" role="search" aria-label="Find and replace">
  <div class="find-row">
    <input
      class="find-input"
      type="text"
      bind:value={findState.query}
      bind:this={queryInput}
      placeholder="Find"
      aria-label="Find in document"
      spellcheck="false"
      onkeydown={handleQueryKeydown}
    />
    <div class="find-controls">
    <span class="find-count" aria-live="polite">{counter}</span>
    <button
      class="find-btn nav"
      type="button"
      use:tooltip
      title="Previous match (Shift+Enter)"
      aria-label="Previous match"
      disabled={findState.matches.length === 0}
      onclick={() => findPrev()}><Icon name="chevron-left" size={14} /></button
    >
    <button
      class="find-btn nav"
      type="button"
      use:tooltip
      title="Next match (Enter)"
      aria-label="Next match"
      disabled={findState.matches.length === 0}
      onclick={() => findNext()}><Icon name="chevron-right" size={14} /></button
    >
    <button
      class="find-btn toggle"
      class:active={findState.caseSensitive}
      type="button"
      use:tooltip
      title="Match case"
      aria-label="Match case"
      aria-pressed={findState.caseSensitive}
      onclick={() => setOption("caseSensitive", !findState.caseSensitive)}
      >Aa</button
    >
    <button
      class="find-btn toggle"
      class:active={findState.wholeWord}
      type="button"
      use:tooltip
      title="Whole word"
      aria-label="Whole word"
      aria-pressed={findState.wholeWord}
      onclick={() => setOption("wholeWord", !findState.wholeWord)}>W|</button
    >
    <button
      class="find-btn toggle"
      class:active={findState.regexp}
      type="button"
      use:tooltip
      title="Regular expression"
      aria-label="Regular expression"
      aria-pressed={findState.regexp}
      onclick={() => setOption("regexp", !findState.regexp)}>.*</button
    >
    <button
      class="find-btn"
      type="button"
      use:tooltip
      title="Close (Esc)"
      aria-label="Close find"
      onclick={() => closeFind()}><Icon name="x" size={14} /></button
    >
    </div>
  </div>

  {#if findState.showReplace}
    <div class="find-row">
      <input
        class="find-input"
        type="text"
        bind:value={findState.replaceQuery}
        bind:this={replaceInput}
        placeholder="Replace"
        aria-label="Replace with"
        spellcheck="false"
        onkeydown={handleReplaceKeydown}
      />
      <div class="find-controls">
      <button
        class="find-btn wide"
        type="button"
        use:tooltip
        title="Replace (Enter)"
        disabled={findState.activeIndex < 0}
        onclick={() => replaceActive()}>Replace</button
      >
      <button
        class="find-btn wide"
        type="button"
        use:tooltip
        title="Replace all"
        disabled={findState.matches.length === 0}
        onclick={() => replaceAll()}>Replace All</button
      >
      </div>
    </div>
  {/if}

  {#if chip}
    <div class="find-chip">
      <span class="chip-label">{chip.label}</span>
      <code class="chip-code">{chip.code}</code>
    </div>
  {/if}
</div>

<style>
  .find-bar {
    display: flex;
    flex-direction: column;
    max-width: 100%;
    gap: 8px;
    padding: 10px 12px;
    /* Same convention as the app's dialogs: cap the height and scroll
       inside it instead of growing past the window at high zoom. The slot
       is bounded top-to-bottom in the pane area, so the cap is exact. */
    max-height: 100%;
    overflow-y: auto;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-md);
    color: var(--text-primary);
  }

  .find-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  /* Controls wrap to their own line as a unit when space is tight —
     at high app zoom the viewport holds fewer CSS pixels, and squeezing
     the fields (or dropping buttons) is worse than a second line. */
  .find-controls {
    display: flex;
    align-items: center;
    flex: 0 0 auto;
    flex-wrap: wrap;
    max-width: 100%;
    gap: 6px;
  }

  .find-input {
    /* Fixed, identical width for Find and Replace at every zoom level.
       The rows wrap around it, so shrinking can only engage when the field
       is alone on its line — where both rows shrink identically. */
    flex: 0 1 210px;
    width: 210px;
    max-width: 100%;
    min-width: 0;
    height: 32px;
    padding: 0 10px;
    font-size: 13px;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--bg-primary);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .find-input:focus {
    border-color: var(--accent);
  }

  .find-input:focus-visible {
    outline: 2px solid var(--accent-tint);
  }

  .find-count {
    min-width: 72px;
    font-size: 12px;
    color: var(--text-secondary);
    text-align: right;
    white-space: nowrap;
  }

  .find-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    height: 32px;
    padding: 0 11px;
    font-size: 13px;
    font-family: var(--font-sans);
    line-height: 1;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .find-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .find-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .find-btn.nav {
    min-width: 34px;
    font-size: 17px;
  }

  .find-btn.toggle {
    min-width: 38px;
    font-weight: 600;
  }

  .find-btn.wide {
    padding: 0 16px;
    border-color: var(--border);
  }

  .find-btn.toggle.active {
    color: var(--text-primary);
    background: var(--accent-tint);
    border-color: var(--accent);
  }

  .find-chip {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .chip-label {
    flex: none;
  }

  .chip-code {
    overflow: hidden;
    font-family: var(--font-mono);
    color: var(--text-primary);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
