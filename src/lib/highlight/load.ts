/**
 * Registers every grammar in `./registry` on the shared highlight.js core.
 *
 * Kept in one place (rather than inside the markdown-it setup) so tests and
 * future callers load exactly the same language set the renderer uses.
 * Idempotent and concurrent-safe: repeated calls share one load.
 */
import hljs from "highlight.js/lib/core";
import type { LanguageFn } from "highlight.js";

import { HLJS_ALIASES, HLJS_LANGUAGES } from "./registry";

let loaded = false;
let loading: Promise<void> | null = null;

export function loadHljsLanguages(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (!loading) loading = doLoad();
  return loading;
}

async function doLoad(): Promise<void> {
  const imported = new Map<string, LanguageFn>();
  await Promise.all(
    Object.entries(HLJS_LANGUAGES).map(async ([name, importFn]) => {
      const mod = await importFn();
      imported.set(name, mod.default as LanguageFn);
    }),
  );
  for (const [name, lang] of imported) {
    hljs.registerLanguage(name, lang);
  }
  // Explicit aliases last so the pins in the registry win over the grammars'
  // own built-in aliases (which collide for `js` and `ml`).
  for (const [alias, base] of Object.entries(HLJS_ALIASES)) {
    const lang = imported.get(base);
    if (!lang) {
      throw new Error(
        `highlight.js alias "${alias}" points at unregistered language "${base}"`,
      );
    }
    hljs.registerAliases([alias], { languageName: base });
  }
  loaded = true;
}
