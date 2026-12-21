<script lang="ts">
  import {
    warningDialogState,
    dismissWarningDialog,
  } from '$lib/stores/warning-dialog.svelte';
  import Icon from '$lib/components/Icon.svelte';
  import Dialog from '$lib/components/Dialog.svelte';

  function formatTime(at: number): string {
    return new Date(at).toLocaleString();
  }
</script>

{#if warningDialogState.current}
  {@const req = warningDialogState.current}
  {@const isError = req.kind === 'error'}
  <Dialog
    open
    role="alertdialog"
    ariaLabel={isError ? 'Error' : 'Warnings'}
    ariaDescribedby="warning-dialog-message"
    dismissible
    onDismiss={dismissWarningDialog}
    maxWidth="500px"
  >
    <div class="icon-row">
      <span class="icon" class:error={isError} aria-hidden="true"><Icon name="alert-triangle" size={20} /></span>
      <h2 class="title">{isError ? 'Error' : 'Warnings'}</h2>
    </div>
    {#if req.context}
      <p class="context-line">
        {req.context.action} · {req.context.fileName ?? 'Untitled'} · {formatTime(req.context.at)}
      </p>
    {/if}
    {#if req.savedPath}
      <p class="saved-path">Exported to: {req.savedPath}</p>
    {/if}
    <p id="warning-dialog-message" class="sr-only">
      {req.warnings.length} {isError ? 'error' : 'warning'}{req.warnings.length !== 1 ? 's' : ''} occurred.
    </p>
    <ul class="warning-list" class:error={isError}>
      {#each req.warnings as warning}
        <li class="warning-item">{warning}</li>
      {/each}
    </ul>
    <div class="actions">
      <button class="btn primary" onclick={dismissWarningDialog}>OK</button>
    </div>
  </Dialog>
{/if}

<style>
  .icon-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }

  .icon {
    font-size: 20px;
    line-height: 1;
    color: var(--accent-warning);
  }

  .icon.error {
    color: var(--accent-danger);
  }

  .title {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
  }

  .context-line {
    font-size: 12px;
    color: var(--text-secondary);
    margin: 0 0 12px 28px;
    word-break: break-word;
  }

  .saved-path {
    font-size: 12px;
    color: var(--text-secondary);
    margin: 0 0 12px 28px;
    word-break: break-all;
  }

  .warning-list {
    list-style: none;
    padding: 0;
    margin: 0 0 20px 28px;
    max-height: 60vh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .warning-item {
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-primary);
    padding: 6px 10px;
    background: var(--bg-tertiary);
    border-radius: var(--radius-sm);
    word-break: break-all;
  }

  .warning-item::before {
    content: '\2022 ';
    color: var(--accent-warning);
  }

  .warning-list.error .warning-item::before {
    color: var(--accent-danger);
  }
</style>
