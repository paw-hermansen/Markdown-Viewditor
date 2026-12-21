import { describe, expect, it, vi } from "vitest";
import {
  cellFallbackFromToken,
  resolveFenceTokenLayers,
  resolveFenceTokenOptions,
  type FenceTokenLike,
} from "../fence-resolve";
import type { FenceOptionSchema } from "../types";

const schema: FenceOptionSchema = {
  align: {
    type: "string",
    default: "center",
    values: ["left", "center", "right"],
  },
  maxWidth: { type: "number", default: 800, min: 200, max: 2000 },
  fitToWidth: { type: "boolean", default: true },
  leqno: { type: "boolean", default: false },
};

function envWithDirectives(
  pos: number,
  namespace: string,
  state: Record<string, unknown>,
): Record<string, unknown> {
  return {
    directives: new Map([[pos, new Map([[namespace, state]])]]),
  };
}

function token(info: string, meta?: Record<string, unknown>): FenceTokenLike {
  return { info, meta };
}

describe("resolveFenceTokenLayers", () => {
  it("layers fence attrs above directive state above schema defaults", () => {
    const env = envWithDirectives(0, "diag", { maxWidth: 1000 });
    const { options, fenceOpts, directiveState } = resolveFenceTokenLayers(
      token("diag {maxWidth=400}"),
      env,
      5,
      "diag",
      schema,
    );

    expect(options.maxWidth).toBe(400); // fence attr wins
    expect(options.fitToWidth).toBe(true); // schema default
    expect(fenceOpts).toEqual({ maxWidth: 400 }); // pre-merge layers
    expect(directiveState).toEqual({ maxWidth: 1000 });
  });

  it("falls back to directive state without attrs", () => {
    const env = envWithDirectives(0, "diag", { maxWidth: 1000 });
    const { options } = resolveFenceTokenLayers(
      token("diag"),
      env,
      5,
      "diag",
      schema,
    );
    expect(options.maxWidth).toBe(1000);
  });

  it("ignores directives after the token position", () => {
    const env = envWithDirectives(10, "diag", { maxWidth: 1000 });
    const { options } = resolveFenceTokenLayers(
      token("diag"),
      env,
      5,
      "diag",
      schema,
    );
    expect(options.maxWidth).toBe(800);
  });

  it("applies cell fallbacks below both layers", () => {
    const { options } = resolveFenceTokenLayers(
      token("diag", {
        _cellAlign: "right",
        _cellScale: 2,
        _cellOverflow: "fit",
      }),
      {},
      0,
      "diag",
      schema,
    );
    expect(options.align).toBe("right");
    expect(options.maxWidth).toBe(1600); // 800 × cellScale, within schema max
    expect(options.fitToWidth).toBe(true);
  });

  it("keeps explicit attrs and directive state above cell fallbacks", () => {
    const env = envWithDirectives(0, "diag", { fitToWidth: true });
    const { options } = resolveFenceTokenLayers(
      token("diag {align=left}", {
        _cellAlign: "right",
        _cellOverflow: "scroll",
      }),
      env,
      5,
      "diag",
      schema,
    );
    expect(options.align).toBe("left"); // fence attr beats cell
    expect(options.fitToWidth).toBe(true); // directive beats cell overflow
  });

  it("treats alias keys as explicit alignment (fleqn semantics)", () => {
    const { options } = resolveFenceTokenLayers(
      token("diag {leqno}", { _cellAlign: "right" }),
      {},
      0,
      "diag",
      schema,
      { alignAliasKeys: ["leqno"] },
    );
    // No cell align applied — the alias key set the alignment tier.
    expect(options.align).toBe("center");
    expect(options.leqno).toBe(true);
  });

  it("warns about invalid values only when asked", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    resolveFenceTokenLayers(
      token("diag {maxWidth=wide}"),
      {},
      0,
      "diag",
      schema,
    );
    expect(warn).not.toHaveBeenCalled();

    resolveFenceTokenLayers(
      token("diag {maxWidth=wide}"),
      {},
      0,
      "diag",
      schema,
      { warn: true },
    );
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("resolveFenceTokenOptions", () => {
  it("returns the resolved options", () => {
    const env = envWithDirectives(0, "diag", { maxWidth: 1000 });
    const options = resolveFenceTokenOptions(
      token("diag {maxWidth=400}", { _cellScale: 2 }),
      env,
      5,
      "diag",
      schema,
    );
    // The cell scale multiplies the fence's display size (400 × 2).
    expect(options.maxWidth).toBe(800);
  });
});

describe("cellFallbackFromToken", () => {
  it("reads the layout meta and tolerates missing meta", () => {
    expect(cellFallbackFromToken(token("diag"))).toEqual({
      align: undefined,
      scale: undefined,
      overflow: undefined,
    });
    expect(
      cellFallbackFromToken(
        token("diag", {
          _cellAlign: "left",
          _cellScale: 3,
          _cellOverflow: "scroll",
        }),
      ),
    ).toEqual({ align: "left", scale: 3, overflow: "scroll" });
  });
});
