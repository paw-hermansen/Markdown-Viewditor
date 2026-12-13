<script lang="ts">
  /** The app's one busy-spinner (export overlay, viewer busy overlay). */
  let { size = 20 }: { size?: number } = $props();
</script>

<div
  class="spinner"
  style:width="{size}px"
  style:height="{size}px"
  aria-hidden="true"
></div>

<style>
  .spinner {
    border: 2px solid var(--border);
    border-top-color: var(--accent);
    border-radius: var(--radius-full);
    animation: spin 600ms linear infinite;
    flex-shrink: 0;
  }
</style>
