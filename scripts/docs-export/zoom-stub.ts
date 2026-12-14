/**
 * Zoom stub for the docs-export harness.
 *
 * The mermaid renderer measures labels at the interactive zoom level
 * (`currentZoom()` from stores/zoom.svelte.ts). Exports always run at
 * nominal zoom 1.0 — `withNominalZoom` in +page.svelte resets it around
 * every exporter — so the harness pins the same constant instead of
 * pulling the Svelte-runes store (and the svelte plugin) into a plain
 * Vite build.
 */
export const ZOOM_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

export function currentZoom(): number {
  return 1;
}
