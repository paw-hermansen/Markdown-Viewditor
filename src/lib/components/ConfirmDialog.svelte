<script lang="ts">
  import {
    confirmState,
    resolveConfirm,
    type ConfirmButton,
  } from '$lib/stores/confirm.svelte';
  import Icon from '$lib/components/Icon.svelte';
  import Dialog from '$lib/components/Dialog.svelte';

  function pick(btn: ConfirmButton) {
    resolveConfirm(btn.value);
  }
</script>

{#if confirmState.current}
  {@const req = confirmState.current}
  <Dialog
    open
    role="alertdialog"
    ariaLabel={req.title}
    ariaDescribedby="confirm-message"
    dismissible
    onDismiss={() => resolveConfirm(null)}
    maxWidth="420px"
  >
    <div class="icon-row {req.kind}">
      <span class="icon" aria-hidden="true">
        {#if req.kind === 'error'}<Icon name="alert-octagon" size={20} />{:else}<Icon name="alert-triangle" size={20} />{/if}
      </span>
      <h2 class="title">{req.title}</h2>
    </div>
    <p id="confirm-message" class="message">{req.message}</p>
    <div class="actions">
      {#each req.buttons as btn}
        <button
          class="btn {btn.variant ?? 'default'}"
          onclick={() => pick(btn)}
        >
          {btn.label}
        </button>
      {/each}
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

  .icon-row.error .icon {
    color: var(--accent-danger);
  }

  .title {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
  }

  .message {
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-primary);
    margin: 0 0 20px 28px;
    white-space: pre-wrap;
  }
</style>
