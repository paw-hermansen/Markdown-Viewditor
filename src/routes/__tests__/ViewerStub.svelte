<script lang="ts" module>
  import type { ViewportAnchor } from "$lib/utils/zoom-scroll-anchor";

  /**
   * Call log shared with the page tests: the imperative `bind:this` API of
   * the real Viewer (see components/Viewer/Viewer.svelte), recorded instead
   * of implemented. The container handed to `onViewerReady` carries
   * `data-line` children so viewport-anchor capture has something to find.
   */
  export const viewerStub = {
    calls: [] as Array<{ name: string; args: unknown[] }>,
    element: undefined as HTMLDivElement | undefined,
  };

  export function resetViewerStub(): void {
    viewerStub.calls.length = 0;
    viewerStub.element = undefined;
  }
</script>

<script lang="ts">
  import { onMount } from "svelte";

  interface Props {
    content?: string;
    loading?: boolean;
    hidden?: boolean;
    onViewerReady?: (element: HTMLDivElement) => void;
    onLocalMarkdownOpen?: (path: string) => void;
    onRendered?: () => void;
  }

  let { onViewerReady, onRendered }: Props = $props();

  let container: HTMLDivElement | undefined = $state();

  onMount(() => {
    viewerStub.element = container;
    if (container && onViewerReady) onViewerReady(container);
  });

  export function scrollToTop(): void {
    viewerStub.calls.push({ name: "scrollToTop", args: [] });
    if (container) container.scrollTop = 0;
  }

  export function resetRenderState(): void {
    viewerStub.calls.push({ name: "resetRenderState", args: [] });
  }

  export function getViewerContentElement(): HTMLDivElement | undefined {
    return container;
  }

  /** Simulate a render commit (the real Viewer fires onRendered per render). */
  export function fireRendered(): void {
    viewerStub.calls.push({ name: "onRendered", args: [] });
    onRendered?.();
  }

  export function waitForRender(): Promise<void> {
    viewerStub.calls.push({ name: "waitForRender", args: [] });
    return Promise.resolve();
  }

  export function forceRender(): Promise<void> {
    viewerStub.calls.push({ name: "forceRender", args: [] });
    return Promise.resolve();
  }

  export function ensureRendered(): Promise<void> {
    viewerStub.calls.push({ name: "ensureRendered", args: [] });
    return Promise.resolve();
  }

  export function restoreViewportAnchor(
    anchor: ViewportAnchor | null,
  ): Promise<void> {
    viewerStub.calls.push({ name: "restoreViewportAnchor", args: [anchor] });
    return Promise.resolve();
  }
</script>

<div class="viewer-stub">
  <div class="viewer-container" bind:this={container}>
    <div data-line="1"></div>
    <div data-line="2"></div>
  </div>
</div>
