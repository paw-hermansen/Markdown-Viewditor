import type { FenceOptionSchema } from "../types";
import { SOURCE_OPTION } from "../fence-options";

/**
 * KaTeX fence options schema. Defines the per-block attributes settable
 * via fence syntax (```math {key=val}) and HTML comment directives
 * (<!-- math: key=val -->).
 */
export const KATEX_OPTIONS_SCHEMA: FenceOptionSchema = {
  source: SOURCE_OPTION,
  align: {
    type: "string",
    default: "center",
    values: ["left", "center", "right"],
    description: "Display math alignment (same semantics as mermaid's align)",
  },
  leqno: {
    type: "boolean",
    default: false,
    description: "Left-side equation numbers",
  },
  fleqn: {
    type: "boolean",
    default: false,
    description: "Flush-left display math (alias for align=left)",
  },
  fontsize: {
    type: "number",
    default: 1.0,
    min: 0.3,
    max: 5.0,
    description: "Font size scaling factor (multiplies base KaTeX 1.21em)",
  },
};

/** Resolved display-math alignment. */
export type MathAlign = "left" | "center" | "right";

/**
 * Resolve the effective display-math alignment from merged options.
 * `fleqn` is an alias for `align=left`; an explicit non-center `align`
 * wins over it (`align=right` + `fleqn` right-aligns). When both are
 * effectively "center", `fleqn` is honored. Inline math ignores this.
 */
export function resolveMathAlign(options: Record<string, unknown>): MathAlign {
  if (options.align === "right") return "right";
  if (options.align === "left") return "left";
  if (options.fleqn === true) return "left";
  return "center";
}
