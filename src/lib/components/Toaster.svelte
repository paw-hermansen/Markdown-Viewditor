<script lang="ts">
  import { toastState, dismiss } from '$lib/stores/toast.svelte';
  import { fade } from 'svelte/transition';
  import Icon, { type IconName } from './Icon.svelte';

  // JS-driven transitions don't reach the app.css reduced-motion override.
  const outDuration =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : 120;

  function iconFor(kind: string): IconName {
    if (kind === 'error') return 'x-circle';
    if (kind === 'warning') return 'alert-triangle';
    return 'info';
  }
</script>

{#if toastState.items.length > 0}
  <div class="toaster" role="region" aria-label="Notifications">
    {#each toastState.items as item (item.id)}
      <div class="toast {item.kind}" role="alert" out:fade={{ duration: outDuration }}>
        <span class="icon" aria-hidden="true"><Icon name={iconFor(item.kind)} size={16} /></span>
        <div class="content">
          <div class="message">{item.message}</div>
          {#if item.detail}
            <div class="detail">{item.detail}</div>
          {/if}
        </div>
        <button class="close" aria-label="Dismiss" onclick={() => dismiss(item.id)}>
          <Icon name="x" size={14} />
        </button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toaster {
    position: fixed;
    top: 56px;
    right: 16px;
    z-index: var(--z-toast);
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 360px;
    pointer-events: none;
  }

  .toast {
    pointer-events: auto;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-md);
    font-size: 13px;
    color: var(--text-primary);
    animation: slide-in 150ms ease-out;
  }

  @keyframes slide-in {
    from {
      transform: translateX(16px);
      opacity: 0;
    }
    to {
      transform: translateX(0);
      opacity: 1;
    }
  }

  .toast.error {
    border-left: 3px solid var(--accent-danger);
  }

  .toast.warning {
    border-left: 3px solid var(--accent-warning);
  }

  .toast.info {
    border-left: 3px solid var(--accent);
  }

  .icon {
    font-size: 16px;
    line-height: 1.4;
    flex-shrink: 0;
  }

  .toast.error .icon {
    color: var(--accent-danger);
  }

  .toast.warning .icon {
    color: var(--accent-warning);
  }

  .toast.info .icon {
    color: var(--accent);
  }

  .content {
    flex: 1;
    min-width: 0;
  }

  .message {
    font-weight: 500;
    line-height: 1.4;
  }

  .detail {
    margin-top: 2px;
    font-size: 12px;
    color: var(--text-muted);
    word-break: break-word;
    /* Multi-line details (e.g. a list of missing files) keep their breaks. */
    white-space: pre-line;
  }

  .close {
    flex-shrink: 0;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    padding: 0 2px;
    border-radius: var(--radius-xs);
  }

  .close:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }
</style>