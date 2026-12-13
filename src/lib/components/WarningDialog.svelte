<script lang="ts">
  import {
    warningDialogState,
    dismissWarningDialog,
  } from '$lib/stores/warning-dialog.svelte';
  import { focusTrap } from '$lib/utils/focus-trap';
  import Icon from '$lib/components/Icon.svelte';

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) dismissWarningDialog();
  }

  function formatTime(at: number): string {
    return new Date(at).toLocaleString();
  }
</script>

{#if warningDialogState.current}
  {@const req = warningDialogState.current}
  <div class="backdrop" role="presentation" onclick={handleBackdropClick}>
    <div
      class="dialog"
      role="alertdialog"
      aria-modal="true"
      aria-label="Warnings"
      aria-describedby="warning-dialog-message"
      tabindex="-1"
      use:focusTrap={{ onEscape: () => dismissWarningDialog() }}
    >
      <div class="icon-row">
        <span class="icon" aria-hidden="true"><Icon name="alert-triangle" size={20} /></span>
        <h2 class="title">Warnings</h2>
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
        {req.warnings.length} warning{req.warnings.length !== 1 ? 's' : ''} occurred.
      </p>
      <ul class="warning-list">
        {#each req.warnings as warning}
          <li class="warning-item">{warning}</li>
        {/each}
      </ul>
      <div class="actions">
        <button class="btn primary" onclick={dismissWarningDialog}>OK</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: var(--z-modal);
    animation: fade-in 120ms ease-out;
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .dialog {
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    max-width: 500px;
    width: 90vw;
    padding: 20px;
    animation: slide-up 120ms ease-out;
  }

  @keyframes slide-up {
    from {
      transform: translateY(12px);
      opacity: 0;
    }
    to {
      transform: translateY(0);
      opacity: 1;
    }
  }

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

  .title {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    border: 0;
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

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .btn {
    padding: 7px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: 13px;
    cursor: pointer;
    transition: all 150ms ease-in-out;
    min-width: 72px;
  }

  .btn:hover:not(:disabled) {
    background: var(--bg-hover);
  }

  .btn.primary {
    background: var(--accent);
    color: #fff;
    border-color: var(--accent);
  }

  .btn.primary:hover:not(:disabled) {
    background: var(--accent);
    border-color: var(--accent);
    opacity: 0.85;
  }
</style>
