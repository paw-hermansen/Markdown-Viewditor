/**
 * Stub for `$lib/stores/viewer.svelte.ts` in the docs-export harness —
 * only `getThemeType()`, which the HTML and Bundle exporters read to emit
 * `data-theme`. `window.exportDoc` arms it from its payload (the theme the
 * runner applies), mirroring the selected app theme.
 */

let themeType: "light" | "dark" = "dark";

export function getThemeType(): "light" | "dark" {
  return themeType;
}

export function setHarnessThemeType(type: "light" | "dark"): void {
  themeType = type;
}
