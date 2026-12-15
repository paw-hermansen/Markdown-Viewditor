import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * CSS contracts for filled accent surfaces: the app.css tokens and the
 * shared dialog button row (Dialog.svelte) that draws from them.
 *
 * Regression pin for the hover-contrast bug: the neutral `.btn:hover`
 * background used to out-specify the variant fills while their white text
 * stayed, landing white on a near-white surface in the light skin (~1.1:1).
 */
const appCss = readFileSync(
  fileURLToPath(new URL("../../../app.css", import.meta.url)),
  "utf8",
);
const dialogCss = readFileSync(
  fileURLToPath(new URL("../Dialog.svelte", import.meta.url)),
  "utf8",
);

/** The declarations between the braces right after `selector`. */
function styleBlock(css: string, selector: string): string {
  const at = css.indexOf(selector);
  expect(at, `selector ${selector}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", at);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

function luminance(hex: string): number {
  const m = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  const lin = (c: number) =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastWithWhite(hex: string): number {
  const l = luminance(hex);
  return 1.05 / (l + 0.05);
}

function tokenHex(name: string): string {
  const m = appCss.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  expect(m, `token ${name}`).not.toBeNull();
  return m![1];
}

describe("filled accent tokens (app.css)", () => {
  it("defines rest and hover shades for filled accents", () => {
    for (const name of [
      "--accent-strong",
      "--accent-strong-hover",
      "--accent-danger-strong",
      "--accent-danger-strong-hover",
    ]) {
      expect(appCss, name).toContain(`${name}:`);
    }
  });

  it("keeps white text above 4.5:1 on every filled accent", () => {
    for (const name of [
      "--accent-strong",
      "--accent-strong-hover",
      "--accent-danger-strong",
      "--accent-danger-strong-hover",
    ]) {
      expect(contrastWithWhite(tokenHex(name)), name).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it("maps the filled accent back to the themeable accent in the viewer", () => {
    // Viewer themes override --accent on #viewer-content; the mapping keeps
    // ::selection tracking the theme instead of the chrome fill.
    expect(appCss).toMatch(
      /#viewer-content\s*\{[^}]*--accent-strong: var\(--accent\)/,
    );
  });

  it("paints text selection with the filled accent", () => {
    expect(styleBlock(appCss, "::selection")).toContain(
      "background: var(--accent-strong)",
    );
  });
});

describe("dialog button contract (Dialog.svelte)", () => {
  it("fills the colored variants with the strong tokens", () => {
    expect(styleBlock(dialogCss, ".dialog :global(.btn.primary)")).toContain(
      "background: var(--accent-strong)",
    );
    expect(styleBlock(dialogCss, ".dialog :global(.btn.danger)")).toContain(
      "background: var(--accent-danger-strong)",
    );
  });

  it("gives each colored variant its own hover background", () => {
    expect(
      styleBlock(dialogCss, ".dialog :global(.btn.primary:hover"),
    ).toContain("background: var(--accent-strong-hover)");
    expect(
      styleBlock(dialogCss, ".dialog :global(.btn.danger:hover"),
    ).toContain("background: var(--accent-danger-strong-hover)");
  });

  it("keeps the neutral hover away from the colored variants", () => {
    expect(dialogCss).toContain(".btn:not(.primary):not(.danger):hover");
  });
});
