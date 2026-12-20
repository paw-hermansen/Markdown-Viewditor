/**
 * Zoom stub for the docs-export harness.
 *
 * The mermaid renderer measures labels at the interactive zoom level
 * (`currentZoom()` from stores/zoom.svelte.ts). Exports always run at
 * nominal zoom 1.0 — `withNominalZoom` in +page.svelte resets it around
 * every exporter — so the harness pins the same constant instead of
 * pulling the Svelte-runes store (and the svelte plugin) into a plain
 * Vite build.
 *
 * `setHarnessZoom` lets the review runner's zoom-leak gate run the whole
 * render + export pipeline at an "on-screen" zoom other than 1 and assert
 * the artifacts are byte-identical (TEST-PLAN 7.2: on-screen zoom must not
 * leak into exports).
 */
export const ZOOM_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

let harnessZoom = 1;

export function currentZoom(): number {
  return harnessZoom;
}

/**
 * Mirror of `withNominalZoom` (stores/zoom.svelte.ts): run `fn` at zoom
 * 1.0 and restore afterwards. The real one also applies the webview zoom
 * level — the harness has no webview, so only the measured value moves.
 */
export async function withNominalZoom<T>(fn: () => Promise<T>): Promise<T> {
  const guarded = harnessZoom;
  harnessZoom = 1;
  try {
    return await fn();
  } finally {
    harnessZoom = guarded;
  }
}

/** Set the harness's "on-screen" zoom (review-runner zoom-leak gate). */
export function setHarnessZoom(zoom: number): void {
  harnessZoom = zoom;
}
