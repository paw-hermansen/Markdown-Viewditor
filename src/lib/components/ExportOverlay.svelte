<script lang="ts">
  import { exportingState } from '$lib/stores/exporting.svelte';
  import Dialog from '$lib/components/Dialog.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
</script>

<Dialog
  open={exportingState.active}
  role="alert"
  ariaLive="assertive"
  ariaLabel="Exporting document"
  zIndex="var(--z-overlay)"
  dim={0.4}
  width="auto"
  maxWidth="none"
  maxHeight="none"
  padding="16px 24px"
>
  <div class="row">
    <Spinner />
    <span class="label">Exporting…</span>
  </div>
</Dialog>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .label {
    font-size: 14px;
    color: var(--text-primary);
    user-select: none;
  }
</style>
