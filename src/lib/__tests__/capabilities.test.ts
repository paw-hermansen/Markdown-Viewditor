import { describe, it, expect } from "vitest";
import capabilities from "../../../src-tauri/capabilities/default.json";

/**
 * Tripwire for the app's plugin surface: every capability the frontend
 * relies on must be explicitly granted. Tauri validates only that
 * permission *identifiers exist* — not that a plugin's `default` set
 * covers the commands the app calls, and some defaults are deliberately
 * empty (tauri-plugin-clipboard-manager's is: "clipboard interaction
 * needs to be explicitly enabled", which made Copy Path fail at runtime
 * with "clipboard-manager.write_text not allowed"). Unit tests mock the
 * plugin modules, so a missing grant never surfaces there — this pins
 * it instead.
 *
 * Grow this list with every new plugin call.
 */
const REQUIRED = [
  // TabBar menu: Copy Path
  "clipboard-manager:allow-write-text",
  // TabBar menu: Reveal in folder
  "opener:allow-reveal-item-in-dir",
  // Link opening: viewer links (openPath) and About links (openUrl)
  "opener:allow-open-path",
  "opener:allow-open-url",
  // stores/zoom.svelte: webview page zoom
  "core:webview:allow-set-webview-zoom",
  // core:path: path APIs
  "core:path:default",
] as const;

describe("capability surface", () => {
  const granted = new Set(
    capabilities.permissions.map((p) =>
      typeof p === "string" ? p : p.identifier,
    ),
  );

  it.each(REQUIRED)("grants %s", (id) => {
    expect(granted.has(id)).toBe(true);
  });
});
