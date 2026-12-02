import { describe, expect, it, vi } from "vitest";
import { generateTypst } from "../typst/generate";
import { DEFAULT_CARD_STYLE, renderFrontmatterCard } from "../typst/card";
import MarkdownIt from "markdown-it";

// images.ts reads fileState for relative image paths — neutral here.
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));

const md = new MarkdownIt({ html: true });

describe("renderFrontmatterCard", () => {
  it("renders skill cards with badge, name, and description in the header", () => {
    const out = renderFrontmatterCard({
      name: "My Skill",
      description: 'Does "things"',
      version: 2,
    });
    expect(out).toContain("#box(fill:");
    expect(out).toContain('[#"SKILL"]');
    expect(out).toContain(
      '#text(size: 1.25em, weight: "semibold")[#"My Skill"]',
    );
    expect(out).toContain('#"Does \\"things\\""');
    // name/description live in the header, not the key-value rows.
    expect(out).not.toContain('columns: 2,\n  [#strong[#"name"]]');
    expect(out).toContain('[#strong[#"version"]], [#"2"]');
  });

  it("renders plain frontmatter as key-value rows in source order", () => {
    const out = renderFrontmatterCard({ title: "t", tags: ["a", "b"] });
    expect(out).toContain('[#strong[#"title"]], [#"t"]');
    expect(out).toContain('[#strong[#"tags"]], [#"[\\"a\\",\\"b\\"]"]');
    expect(out).not.toContain("#box(fill:");
  });

  it("omits empty values and returns nothing for empty frontmatter", () => {
    expect(renderFrontmatterCard({ title: "", missing: null })).toBe("");
    expect(renderFrontmatterCard({})).toBe("");
  });

  it("applies the card chrome from the theme sample", () => {
    const out = renderFrontmatterCard(
      { title: "t" },
      {
        fill: "#0d1117",
        stroke: "#30363d",
        badgeFill: "#1f6feb",
        badgeInk: "#ffffff",
      },
    );
    expect(out).toContain(
      '#block(fill: rgb("#0d1117"), stroke: 1pt + rgb("#30363d")',
    );
    // Transparent chrome degrades to plain (DEFAULT_CARD_STYLE's fill).
    const plain = renderFrontmatterCard({ title: "t" }, DEFAULT_CARD_STYLE);
    expect(plain).toContain("#block(stroke: 1pt +");
    expect(plain).not.toContain("#block(fill:");
  });
});

describe("generateTypst card composition", () => {
  it("prepends the card when the toggle is on, omits it when off", async () => {
    const tokens = md.parse("body text", {});
    const withCard = await generateTypst(tokens, {
      frontmatter: { title: "t" },
      includeFrontmatterCard: true,
    });
    expect(withCard.main.indexOf("#block(")).toBe(0);
    expect(withCard.main).toContain('#"body text"');

    const withoutCard = await generateTypst(tokens, {
      frontmatter: { title: "t" },
      includeFrontmatterCard: false,
    });
    expect(withoutCard.main).toBe('#"body text"');
  });
});
