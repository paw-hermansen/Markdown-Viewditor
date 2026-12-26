/**
 * Non-reactive mirror of the pretty-symbols setting.
 *
 * The export pipelines (Typst PDF, DOCX, ODT) must follow the viewer's
 * display setting, but they run in module graphs that do not compile Svelte
 * runes — the headless review harness evaluates them as plain JS, where a
 * `$state` store would throw. This mirror is plain TypeScript on purpose:
 * the settings store pushes changes here (`setPrettyMode`), and every
 * surface that renders code reads it (`getPrettyMode`).
 */
import type { PrettyMode } from "$lib/types";

let current: PrettyMode = "off";

export function setPrettyMode(mode: PrettyMode): void {
  current = mode;
}

export function getPrettyMode(): PrettyMode {
  return current;
}
