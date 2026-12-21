<script lang="ts">
  /**
   * The "latest warnings" indicator: a ⚠ button in the main toolbar (left
   * of the update-ready / About icons) that appears while the log holds
   * entries of the last 24 hours. Clicking opens the entry list; a row
   * opens the shared warning dialog with the entry's context; the × on a
   * row dismisses just that entry and "Clear" empties the log. The log is
   * app-wide (owned by Rust) — dismiss and Clear take effect in every
   * window at once, and this view is always the current shared state.
   *
   * Placement + dismissal follow the StatusBar popover contract
   * (`createPopupController`): right-anchored under the button, outside
   * click / Escape close it, the trigger's own click does not.
   */
  import { onDestroy } from 'svelte';
  import {
    warningsLogState,
    clearWarningsLog,
    removeWarningEntry,
    type WarningLogEntry,
  } from '$lib/stores/warnings-log.svelte';
  import { showWarningDialog } from '$lib/stores/warning-dialog.svelte';
  import { createPopupController } from '$lib/utils/popup';
  import { tooltip } from '$lib/utils/tooltip';
  import Icon from '$lib/components/Icon.svelte';

  let popRef = $state<HTMLDivElement | undefined>(undefined);
  let buttonRef = $state<HTMLButtonElement | undefined>(undefined);

  let entries = $derived(warningsLogState.entries);
  let open = $derived(warningsLogState.panelOpen && entries.length > 0);

  const controller = createPopupController(
    () => popRef ?? null,
    () => popRef?.parentElement ?? null,
    {
      align: 'right',
      openDirection: 'down',
      gap: 4,
      onScroll: 'ignore',
      onResize: 're-place',
      onDismiss: () => (warningsLogState.panelOpen = false),
    },
    {
      getTrigger: () => buttonRef ?? null,
    },
  );

  // Open the popover's controller while the shared open flag is set.
  $effect(() => {
    if (open) controller.open();
    else controller.close();
  });

  onDestroy(() => controller.destroy());

  function toggle(e: MouseEvent) {
    e.stopPropagation();
    warningsLogState.panelOpen = !warningsLogState.panelOpen;
  }

  function openEntry(entry: WarningLogEntry) {
    warningsLogState.panelOpen = false;
    void showWarningDialog(entry.warnings, entry.savedPath ?? '', {
      at: entry.at,
      fileName: entry.fileName,
      action: entry.action,
      kind: entry.kind,
    });
  }

  function formatTime(at: number): string {
    return new Date(at).toLocaleString();
  }

  function summary(entry: WarningLogEntry): string {
    const n = entry.warnings.length;
    return `${n} ${entry.kind === 'error' ? (n === 1 ? 'error' : 'errors') : n === 1 ? 'warning' : 'warnings'}`;
  }
</script>

{#if entries.length > 0}
  <div class="warnings-area">
    <button
      bind:this={buttonRef}
      class="toolbar-btn warnings-btn"
      onclick={toggle}
      use:tooltip
      title="Latest warnings (last 24 hours)"
      aria-label="Latest warnings"
      aria-expanded={open}
    >
      <Icon name="alert-triangle" size={16} />
      <span class="count-badge">{entries.length}</span>
    </button>
    {#if open}
      <div
        bind:this={popRef}
        class="warnings-popover"
        role="dialog"
        aria-label="Latest warnings"
        tabindex="0"
      >
        <h2 class="popover-title">Latest warnings</h2>
        <ul class="entry-list">
          {#each entries as entry (entry.id)}
            <li class="entry-item">
              <button class="entry-row" onclick={() => openEntry(entry)}>
                <span class="entry-icon {entry.kind}" aria-hidden="true"><Icon name="alert-triangle" size={12} /></span>
                <span class="entry-text">
                  <span class="entry-main">
                    {entry.action}{#if entry.fileName}&nbsp;·&nbsp;{entry.fileName}{/if}
                  </span>
                  <span class="entry-meta">{formatTime(entry.at)} · {summary(entry)}</span>
                  <span class="entry-preview">{entry.warnings[0]}</span>
                </span>
              </button>
              <button
                class="dismiss-btn"
                onclick={() => void removeWarningEntry(entry.id)}
                use:tooltip
                title="Dismiss this entry"
                aria-label={`Dismiss ${entry.action}${entry.fileName ? ` · ${entry.fileName}` : ''}`}
              >
                <Icon name="x" size={12} />
              </button>
            </li>
          {/each}
        </ul>
        <div class="popover-actions">
          <button class="clear-btn" onclick={clearWarningsLog}>Clear</button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .warnings-area {
    position: relative;
    display: flex;
    align-items: center;
  }

  /* The .toolbar-btn look (AppLayout's scoped styles don't reach here). */
  .toolbar-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    min-height: 32px;
    border: none;
    background: transparent;
    color: var(--accent-warning);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
    position: relative;
  }

  .toolbar-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .count-badge {
    position: absolute;
    top: 2px;
    right: 0;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: var(--radius-full);
    background: var(--accent-warning);
    color: #fff;
    font-size: 9px;
    line-height: 14px;
    text-align: center;
  }

  .warnings-popover {
    animation: fade-in 100ms ease-out;
    position: absolute;
    top: 100%;
    right: 0;
    margin-top: 4px;
    width: 340px;
    max-width: 80vw;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-md);
    z-index: var(--z-dropdown);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .popover-title {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-secondary);
    margin: 0;
    padding: 10px 12px 6px;
  }

  .entry-list {
    list-style: none;
    margin: 0;
    padding: 0 6px;
    max-height: 320px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .entry-item {
    display: flex;
    align-items: flex-start;
    gap: 2px;
  }

  .entry-row {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    text-align: left;
    border: none;
    background: transparent;
    color: var(--text-primary);
    padding: 6px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-size: 12px;
  }

  .dismiss-btn {
    flex-shrink: 0;
    align-self: center;
    width: 22px;
    height: 22px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-size: 15px;
    line-height: 1;
  }

  .dismiss-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .entry-row:hover {
    background: var(--bg-hover);
  }

  .entry-icon {
    flex-shrink: 0;
    line-height: 1.4;
    color: var(--accent-warning);
  }

  .entry-icon.error {
    color: var(--accent-danger);
  }

  .entry-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .entry-main {
    font-weight: 500;
  }

  .entry-meta {
    color: var(--text-muted);
    font-size: 11px;
  }

  .entry-preview {
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .popover-actions {
    display: flex;
    justify-content: flex-end;
    padding: 6px 10px 8px;
  }

  .clear-btn {
    border: 1px solid var(--border);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    border-radius: var(--radius-sm);
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
  }

  .clear-btn:hover {
    background: var(--bg-hover);
  }
</style>
