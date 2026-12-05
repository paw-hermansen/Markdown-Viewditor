<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    children?: Snippet;
    tabBar?: Snippet;
  }

  // Test double for AppLayout: renders the tab bar snippet so tests can
  // interact with the tab strip, and the content snippets (the editor and
  // viewer panes) so tests can observe the imperative `bind:this` API that
  // +page.svelte calls on them (recorded by EditorStub/ViewerStub).
  let { children, tabBar }: Props = $props();
</script>

{@render tabBar?.()}
{@render children?.()}
