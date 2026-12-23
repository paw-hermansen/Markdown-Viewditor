import { describe, expect, it } from "vitest";
import { RESET } from "../../fence-options";
import {
  LAYOUT_CELL_SCHEMA,
  LAYOUT_COLUMN_SCHEMA,
  LAYOUT_CONTAINER_SCHEMA,
} from "../schema";
import { explicitLayer, isConfigured, parseLayer } from "../layers";

/**
 * The inherit contract of the one layer merge (layers.ts) and its schema
 * marker (schema.ts): the shared `mergeOptions` "missing keys fill with
 * defaults" rule must never reach these tiers — absent means inherit.
 */
describe("explicitLayer — inherit semantics", () => {
  it("keeps absent keys absent (no default fill destroys inheritance)", () => {
    const layer = explicitLayer(LAYOUT_COLUMN_SCHEMA, "align=right");
    expect(layer).toEqual({ align: "right" });
  });

  it("clears !key resets back to inherit, overlay wins per key", () => {
    // Directive base + container overlay (plan §3.2).
    const layer = explicitLayer(
      LAYOUT_COLUMN_SCHEMA,
      "width=40 align=right",
      "align=center !width",
    );
    expect(layer).toEqual({ align: "center" });
  });

  it("keeps an explicit empty string (schema-coerced invalid degrade)", () => {
    // `align=up` fails `values` and degrades to the sentinel default ""
    // *explicitly* — that is not inheritance, so the key survives.
    const layer = explicitLayer(LAYOUT_CELL_SCHEMA, "align=up");
    expect(layer).toEqual({ align: "" });
  });

  it("projects only schema keys", () => {
    const layer = explicitLayer<Record<string, unknown>>(
      LAYOUT_CELL_SCHEMA,
      "span=2 #not-a-key",
    );
    expect(layer).toEqual({ span: 2 });
  });
});

describe("inherit marker (schema.ts)", () => {
  it("marks every Tier 2/3 key and nothing on Tier 1", () => {
    for (const schema of [LAYOUT_COLUMN_SCHEMA, LAYOUT_CELL_SCHEMA]) {
      for (const def of Object.values(schema)) {
        expect(def.inherit).toBe(true);
      }
    }
    for (const def of Object.values(LAYOUT_CONTAINER_SCHEMA)) {
      expect("inherit" in def).toBe(false);
    }
  });

  it("parseLayer never fills defaults (explicit keys only)", () => {
    expect(parseLayer("gap=20", LAYOUT_CONTAINER_SCHEMA)).toEqual({
      gap: 20,
    });
    expect(parseLayer("!border", LAYOUT_CONTAINER_SCHEMA)).toEqual({
      border: false,
    });
  });
});

describe("isConfigured — ignored-colN warnings", () => {
  it("counts explicit, non-empty slots only", () => {
    expect(isConfigured({ col3: "width=40" }, "col3")).toBe(true);
    expect(isConfigured({ col3: RESET }, "col3")).toBe(false);
    expect(isConfigured({ col3: "" }, "col3")).toBe(false);
    expect(isConfigured({}, "col3")).toBe(false);
  });
});
