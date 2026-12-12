import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Tripwire for the D-Bus stack dedupe (bundle-size plan W4): ashpd must
 * stay on the zbus 5 line that `tauri-plugin-opener` and
 * `tauri-plugin-single-instance` already link. ashpd 0.14+ moved to zbus 6
 * and dragged a second, complete D-Bus stack (zbus 6 + zbus_macros +
 * zbus_utils + its own zcheapstr/zruntime runtime) into every binary while
 * the plugins stayed on zbus 5 — pure duplication. The Cargo.toml pin
 * `ashpd = "=0.13.13"` keeps one stack; this asserts the lockfile still
 * honours it, so an "innocent" `cargo update` cannot silently re-double
 * the binary.
 */
const lock = readFileSync(
  fileURLToPath(new URL("../../../src-tauri/Cargo.lock", import.meta.url)),
  "utf8",
);

/** All locked versions of a crate (one entry per duplicated version line). */
function versions(name: string): string[] {
  const pattern = new RegExp(`name = "${name}"\\nversion = "([^"]+)"`, "g");
  return [...lock.matchAll(pattern)].map((match) => match[1]);
}

describe("src-tauri/Cargo.lock dependency dedupe", () => {
  it("links exactly one zbus", () => {
    expect(versions("zbus")).toHaveLength(1);
  });

  it("links exactly one zbus_macros", () => {
    expect(versions("zbus_macros")).toHaveLength(1);
  });

  it("has no zbus-6-only runtime crates (zbus_utils/zcheapstr/zruntime)", () => {
    for (const name of ["zbus_utils", "zcheapstr", "zruntime"]) {
      expect(versions(name), name).toHaveLength(0);
    }
  });

  it("links exactly one usvg/resvg/fontdb (svg.rs shares typst's line)", () => {
    for (const name of ["usvg", "resvg", "fontdb"]) {
      expect(versions(name), name).toHaveLength(1);
    }
  });
});
