import type { MarkdownExtension } from "../types";
import { LAYOUT_PATTERNS } from "../pre-scan";
import { LAYOUT_CONTAINER_SCHEMA } from "./schema";

// Side-effect: register feature detectors on import.
import "./detectors";

/**
 * Layout blocks (`:::` containers with `|||` cell dividers) — plan:
 * .opencode/plans/layout-extension.md. A parser extension: no fence
 * languages of its own, but the container schema doubles as the
 * `<!-- layout: ... -->` directive schema.
 *
 * The plugin (block rule, resolve core rule, renderers) and the CSS load
 * lazily like every other extension's — dynamic `import()` on first use,
 * keeping plugin.ts/styles.ts out of the startup module graph. The schema
 * stays a static import on purpose: the registry (`builtins.ts`) registers
 * `fenceOptionsSchema` eagerly and directive/fence attribute parsing needs
 * it before the plugin ever loads.
 */
export const layoutExtension: MarkdownExtension = {
  id: "layout",
  label: "Layout Blocks",
  fenceOptionsSchema: LAYOUT_CONTAINER_SCHEMA,

  detect(content: string): boolean {
    return LAYOUT_PATTERNS.some((p) => p.test(content));
  },

  async loadPlugin() {
    const { layoutPlugin } = await import("./plugin");
    return { plugin: layoutPlugin };
  },

  async loadStyles() {
    const { injectLayoutStyles } = await import("./styles");
    injectLayoutStyles();
  },
};

export { LAYOUT_CONTAINER_SCHEMA } from "./schema";
export { resolveLayoutGrid } from "./resolve";
export type { LayoutOpenMeta, LayoutCellMeta } from "./plugin";
export type {
  ResolvedLayoutGrid,
  ResolvedLayoutCell,
  ResolvedLayoutColumn,
} from "./schema";
