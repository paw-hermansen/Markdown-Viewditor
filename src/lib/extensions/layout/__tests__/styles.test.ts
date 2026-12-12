// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { LAYOUT_STYLES } from "../styles";

/**
 * CSS contract for the border/valign geometry (see styles.ts and
 * .opencode/plans/layout-extension.md §6.2): grid rows are uniform so
 * borders form the array/table grid, and `valign` positions content inside
 * stretched cells (auto margins — never `justify-content: center`, which
 * clips the top of overflowing content). Mirrors the smiles/mermaid
 * styles-test convention: these pin the rules the border contract depends
 * on, so an innocent restyle fails here first.
 */
describe("LAYOUT_STYLES grid geometry", () => {
  it("stretches grid cells to uniform row heights", () => {
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-grid\s*>\s*\.md-layout-cell\s*{[^}]*align-self:\s*stretch/,
    );
  });

  it("keeps align-self positioning in cols=auto only", () => {
    // Grid cells must never hug their content (each border would wrap its
    // own box height instead of the row rectangle).
    expect(LAYOUT_STYLES).not.toMatch(/align-self:\s*start\b/);
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-auto\s*>\s*\.md-layout-cell\[data-valign="center"\]\s*{[^}]*align-self:\s*center/,
    );
  });

  it("aligns content in stretched grid cells via auto margins", () => {
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-cell\[data-valign="center"\]\s*>\s*:first-child\s*{[^}]*margin-top:\s*auto/,
    );
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-cell\[data-valign="center"\]\s*>\s*:last-child\s*{[^}]*margin-bottom:\s*auto/,
    );
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-cell\[data-valign="bottom"\]\s*>\s*:first-child\s*{[^}]*margin-top:\s*auto/,
    );
  });

  it("collapses shared borders in the border regime", () => {
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout\[data-border="true"\]\s*{[^}]*gap:\s*0/,
    );
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout\[data-border="true"\]\s*>\s*\.md-layout-cell\s*{[^}]*margin:\s*0\s+-1px\s+-1px\s+0/,
    );
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-cell\[data-border="true"\]\s*{[^}]*border:\s*1px\s+solid/,
    );
  });

  it("sizes container valign in cols=auto from data-valign", () => {
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-auto\[data-valign="center"\]\s*{[^}]*align-items:\s*center/,
    );
    expect(LAYOUT_STYLES).toMatch(
      /\.md-layout-auto\[data-valign="bottom"\]\s*{[^}]*align-items:\s*flex-end/,
    );
  });
});
