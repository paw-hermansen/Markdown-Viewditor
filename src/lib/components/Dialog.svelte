<script lang="ts">
  /**
   * Shared modal chrome: dimmed backdrop, elevated panel, entry motion,
   * escape/focus handling, and (optionally) a top-right close button.
   * Content stays in the caller; this shell owns the chrome.
   *
   * The button-row contract (`.actions` / `.btn` / `.btn.primary` /
   * `.btn.danger`) is defined here as anchored :global styles so every
   * dialog's action buttons share one look without wrapper components.
   * Colored variants fill with the --accent-strong* tokens (white text
   * clears 4.5:1 on them in both skins) and own their hover backgrounds.
   */
  import type { Snippet } from 'svelte';
  import { focusTrap } from '$lib/utils/focus-trap';
  import Icon from './Icon.svelte';

  let {
    open,
    role = 'alertdialog',
    ariaLabel,
    ariaDescribedby,
    ariaLive,
    dismissible = false,
    onDismiss,
    initialFocus,
    width = '90vw',
    maxWidth = '480px',
    maxHeight = 'calc(100vh - 32px)',
    padding = '20px',
    zIndex = 'var(--z-modal)',
    dim = 0.5,
    onClose,
    children,
  }: {
    open: boolean;
    role?: 'dialog' | 'alertdialog' | 'alert';
    ariaLabel: string;
    ariaDescribedby?: string;
    ariaLive?: 'polite' | 'assertive';
    /** Backdrop click and Escape call onDismiss. */
    dismissible?: boolean;
    onDismiss?: () => void;
    initialFocus?: HTMLElement | null;
    width?: string;
    maxWidth?: string;
    maxHeight?: string;
    padding?: string;
    zIndex?: string;
    dim?: number;
    /** Renders the top-right close button. */
    onClose?: () => void;
    children: Snippet;
  } = $props();
</script>

{#if open}
  <div
    class="backdrop"
    role="presentation"
    style:z-index={zIndex}
    style:background={`rgba(0, 0, 0, ${dim})`}
    onclick={(e) => {
      if (dismissible && e.target === e.currentTarget) onDismiss?.();
    }}
  >
    <div
      class="dialog"
      {role}
      aria-modal="true"
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedby}
      aria-live={ariaLive}
      tabindex="-1"
      use:focusTrap={dismissible
        ? { onEscape: () => onDismiss?.(), initialFocus: initialFocus ?? undefined }
        : { initialFocus: initialFocus ?? undefined }}
      style:width
      style:max-width={maxWidth}
      style:max-height={maxHeight}
      style:padding
    >
      {#if onClose}
        <button class="close-btn" onclick={onClose} aria-label="Close">
          <Icon name="x" size={18} />
        </button>
      {/if}
      {@render children()}
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    animation: fade-in 120ms ease-out;
  }

  .dialog {
    position: relative;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    /* max-height keeps the panel off the window edge at high zoom — see
       "App Zoom" in .agents/guides/zoom-theme-ui.md. */
    overflow-y: auto;
    animation: slide-up 120ms ease-out;
  }

  .close-btn {
    position: absolute;
    top: 12px;
    right: 12px;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
    z-index: 1;
  }

  .close-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  /* Button-row contract for dialog content (snippets render in the
     caller's scope, so these must be global — anchored on .dialog).
     Colored variants (primary, danger) paint FILLED accents, so they carry
     their own hover backgrounds: the neutral hover must not touch them, or
     white text lands on a near-white surface in the light skin. New
     variants must declare their own fill + hover the same way. */
  .dialog :global(.actions) {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }

  .dialog :global(.btn) {
    padding: 7px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: 13px;
    cursor: pointer;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
    min-width: 72px;
  }

  .dialog :global(.btn:not(.primary):not(.danger):hover:not(:disabled)) {
    background: var(--bg-hover);
  }

  .dialog :global(.btn:disabled) {
    opacity: 0.6;
    cursor: default;
  }

  .dialog :global(.btn.primary) {
    background: var(--accent-strong);
    color: #fff;
    border-color: var(--accent-strong);
  }

  .dialog :global(.btn.primary:hover:not(:disabled)) {
    background: var(--accent-strong-hover);
    border-color: var(--accent-strong-hover);
  }

  .dialog :global(.btn.danger) {
    background: var(--accent-danger-strong);
    color: #fff;
    border-color: var(--accent-danger-strong);
  }

  .dialog :global(.btn.danger:hover:not(:disabled)) {
    background: var(--accent-danger-strong-hover);
    border-color: var(--accent-danger-strong-hover);
  }
</style>
