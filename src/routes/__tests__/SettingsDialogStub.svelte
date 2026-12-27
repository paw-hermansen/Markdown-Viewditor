<script lang="ts">
  interface Props {
    open: boolean;
    onClose: () => void;
  }

  // Test double for SettingsDialog: renders a marker only while open and a
  // button that calls the page's onClose handler, so tests can drive the
  // open/closed state and assert modal gating around it.
  let { open, onClose }: Props = $props();
</script>

{#if open}
  <div data-testid="settings-dialog">
    <button type="button" onclick={onClose}>Close settings</button>
  </div>
{/if}
