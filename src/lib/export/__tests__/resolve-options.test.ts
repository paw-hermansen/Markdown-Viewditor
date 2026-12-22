import { describe, expect, it } from "vitest";
import { resolveFenceTokenOptions } from "$lib/extensions/fence-resolve";
import { KATEX_OPTIONS_SCHEMA } from "$lib/extensions/katex/renderer";
import { MERMAID_OPTIONS_SCHEMA } from "$lib/extensions/mermaid/schema";
import { fenceAttrs } from "../diagram-fence";
import { resolveFenceOptions } from "../resolve-options";

type Entries = Array<[number, Record<string, unknown>]>;

function streamEnv(
  namespace: string,
  entries: Entries,
): Record<string, unknown> {
  return {
    directives: new Map(
      entries.map(([pos, state]) => [pos, new Map([[namespace, state]])]),
    ),
  };
}

/**
 * The viewer (fence-resolve.ts) and every export engine
 * (resolve-options.ts) must resolve a fence to the same options — any
 * divergence renders the export differently from the screen.
 */
describe("viewer/export fence-option equivalence", () => {
  it("mermaid: attrs + directive state + cell fallbacks agree", () => {
    const entries: Entries = [[0, { maxWidth: 1000, theme: "dark" }]];
    const info = "mermaid {align=left}";
    const cell = { align: "right", scale: 2, overflow: "scroll" };

    const viewer = resolveFenceTokenOptions(
      {
        info,
        meta: {
          _cellAlign: cell.align,
          _cellScale: cell.scale,
          _cellOverflow: cell.overflow,
        },
      },
      streamEnv("mermaid", entries),
      5,
      "mermaid",
      MERMAID_OPTIONS_SCHEMA,
    );
    const exported = resolveFenceOptions(
      {
        directiveStateMap: entries,
        cell: {
          align: cell.align,
          scale: cell.scale,
          overflow: cell.overflow,
        },
      },
      MERMAID_OPTIONS_SCHEMA,
      5,
      fenceAttrs(info, MERMAID_OPTIONS_SCHEMA),
    );

    expect(exported).toEqual(viewer);
    expect(viewer.maxWidth).toBe(1000 * cell.scale); // fence 1000 × cell 2
    expect(viewer.fitToWidth).toBe(false); // cell overflow=scroll
    expect(viewer.align).toBe("left"); // fence attr above the cell
  });

  it("math: fleqn stays above the cell align on both sides", () => {
    const info = "math {fleqn}";
    const cell = { align: "right" };

    const viewer = resolveFenceTokenOptions(
      { info, meta: { _cellAlign: cell.align } },
      streamEnv("math", []),
      0,
      "math",
      KATEX_OPTIONS_SCHEMA,
      // math-anchors passes the same alias when it resolves.
      { alignAliasKeys: ["fleqn"] },
    );
    const exported = resolveFenceOptions(
      { directiveStateMap: [], cell: { align: cell.align } },
      KATEX_OPTIONS_SCHEMA,
      0,
      fenceAttrs(info, KATEX_OPTIONS_SCHEMA),
      { alignAliasKeys: ["fleqn"] },
    );

    expect(exported).toEqual(viewer);
    expect(viewer.fleqn).toBe(true);
    // The alias suppressed the cell fallback — align stays the schema
    // default; buildMathRenderOpts maps fleqn to left at the reader.
    expect(viewer.align).toBe("center");
  });

  it("reset-only states resolve to defaults on both sides", () => {
    const entries: Entries = [[0, { maxWidth: 400 }]];
    const info = "mermaid { !maxWidth }";

    const viewer = resolveFenceTokenOptions(
      { info },
      streamEnv("mermaid", entries),
      5,
      "mermaid",
      MERMAID_OPTIONS_SCHEMA,
    );
    const exported = resolveFenceOptions(
      { directiveStateMap: entries },
      MERMAID_OPTIONS_SCHEMA,
      5,
      fenceAttrs(info, MERMAID_OPTIONS_SCHEMA),
    );

    expect(exported).toEqual(viewer);
    expect(viewer.maxWidth).toBe(800); // RESET wins over the directive
  });

  it("keeps the legacy scalar spelling resolving identically", () => {
    // export/typst/math.ts still passes cellAlign/cellScale/cellOverflow
    // (outside this phase's file set). The deprecated spelling must stay
    // byte-equivalent to `cell` until that call site migrates and the
    // shims in resolve-options.ts/typst/context.ts are deleted.
    const cell = { align: "right", scale: 2, overflow: "scroll" };
    const info = "mermaid {align=left}";

    const legacy = resolveFenceOptions(
      {
        directiveStateMap: [],
        cellAlign: cell.align,
        cellScale: cell.scale,
        cellOverflow: cell.overflow,
      },
      MERMAID_OPTIONS_SCHEMA,
      0,
      fenceAttrs(info, MERMAID_OPTIONS_SCHEMA),
    );
    const viaCell = resolveFenceOptions(
      {
        directiveStateMap: [],
        cell: {
          align: cell.align,
          scale: cell.scale,
          overflow: cell.overflow,
        },
      },
      MERMAID_OPTIONS_SCHEMA,
      0,
      fenceAttrs(info, MERMAID_OPTIONS_SCHEMA),
    );

    expect(legacy).toEqual(viaCell);
  });
});
