import type { MarkdownExtension } from "../types";
import { LAYOUT_PATTERNS } from "../pre-scan";
import { layoutPlugin } from "./plugin";
import { injectLayoutStyles } from "./styles";
import { LAYOUT_CONTAINER_SCHEMA } from "./schema";

// Side-effect: register feature detectors on import.
import "./detectors";

/**
 * Layout blocks (`:::` containers with `|||` cell dividers) — plan:
 * .opencode/plans/layout-extension.md. A parser extension: no fence
 * languages of its own, but the container schema doubles as the
 * `<!-- layout: ... -->` directive schema. The plugin (block rule, resolve
 * core rule, renderers) loads lazily like every other extension's.
 */
export const layoutExtension: MarkdownExtension = {
  id: "layout",
  label: "Layout Blocks",
  fenceOptionsSchema: LAYOUT_CONTAINER_SCHEMA,

  detect(content: string): boolean {
    return LAYOUT_PATTERNS.some((p) => p.test(content));
  },

  async loadPlugin() {
    return { plugin: layoutPlugin };
  },

  async loadStyles() {
    injectLayoutStyles();
  },

  featureDetectors() {
    return [];
  },
};

export {
  LAYOUT_CONTAINER_SCHEMA,
  LAYOUT_COLUMN_SCHEMA,
  LAYOUT_CELL_SCHEMA,
} from "./schema";
export { resolveLayoutGrid, parseColumnSpecs, effectiveScale } from "./resolve";
export type {
  LayoutOpenMeta,
  LayoutCellMeta,
  LayoutFenceFallbackMeta,
} from "./plugin";
export type {
  ResolvedLayoutGrid,
  ResolvedLayoutCell,
  ResolvedLayoutColumn,
} from "./schema";
