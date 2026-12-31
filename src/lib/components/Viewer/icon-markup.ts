import type { IconName } from "$lib/components/Icon.svelte";
import { iconPaths } from "$lib/components/Icon.svelte";

/** Serialized 14px Feather icon markup for runtime-created Viewer buttons. */
export function iconSvgMarkup(name: IconName): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" ` +
    `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true" focusable="false">${iconPaths(name)}</svg>`
  );
}
