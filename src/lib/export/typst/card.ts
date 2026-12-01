/**
 * Frontmatter/skill card → Typst block.
 *
 * Mirrors the viewer's card (markdown.css `.frontmatter-card` /
 * `.skill-badge` / `.skill-name` / `.skill-meta`): a rounded bordered
 * block, and for skill files (frontmatter with `name` + `description`) a
 * badge pill, prominent name, and description before the key–value rows.
 * Chrome colors come from the theme sample (probe `.frontmatter-card` +
 * `.skill-badge`); rows reuse the shared `formatValue`.
 */
import type { Frontmatter } from "$lib/types";
import { formatValue, isSkill } from "../frontmatter-card";
import { cssColorToTypst, isTransparent } from "./inline";
import { textLiteral } from "./esc";

export interface CardStyle {
  /** Card background (CSS color; transparent omits the fill). */
  fill: string;
  /** Card border color. */
  stroke: string;
  /** Skill badge pill background + ink. */
  badgeFill: string;
  badgeInk: string;
}

export const DEFAULT_CARD_STYLE: CardStyle = {
  fill: "rgba(0, 0, 0, 0)",
  stroke: "#808080",
  badgeFill: "#000000",
  badgeInk: "#ffffff",
};

function keyRow(key: string, value: unknown): string | null {
  const text = formatValue(value);
  if (!text) return null;
  return `[#strong[${textLiteral(key)}]], [${textLiteral(text)}]`;
}

/**
 * The card markup for a frontmatter object, or "" when there is nothing
 * to show. Keys appear in source order; skill `name`/`description` live in
 * the card header instead of the rows.
 */
export function renderFrontmatterCard(
  frontmatter: Frontmatter,
  style: CardStyle = DEFAULT_CARD_STYLE,
): string {
  const skill = isSkill(frontmatter);
  const rows: string[] = [];
  for (const [key, value] of Object.entries(frontmatter)) {
    if (skill && (key === "name" || key === "description")) continue;
    const row = keyRow(key, value);
    if (row) rows.push(row);
  }

  const badgeFill = isTransparent(style.badgeFill)
    ? null
    : cssColorToTypst(style.badgeFill);
  const badgeInk = cssColorToTypst(style.badgeInk);
  const header: string[] = [];
  if (skill && badgeFill) {
    header.push(
      `#box(fill: ${badgeFill}, radius: 3pt, inset: (x: 4pt, y: 1pt))[` +
        `#text(size: 0.7em, weight: "bold"${badgeInk ? `, fill: ${badgeInk}` : ""})[${textLiteral("SKILL")}]]`,
    );
  }
  if (skill && frontmatter.name) {
    header.push(
      `#text(size: 1.25em, weight: "semibold")[${textLiteral(String(frontmatter.name))}]`,
    );
  }
  if (skill && frontmatter.description) {
    header.push(textLiteral(String(frontmatter.description)));
  }
  if (header.length === 0 && rows.length === 0) return "";

  const fill = isTransparent(style.fill) ? null : cssColorToTypst(style.fill);
  const stroke = isTransparent(style.stroke)
    ? null
    : cssColorToTypst(style.stroke);
  const chrome =
    `#block(${fill ? `fill: ${fill}, ` : ""}` +
    `${stroke ? `stroke: 1pt + ${stroke}, ` : ""}` +
    `radius: 6pt, inset: (x: 12pt, y: 8pt), width: 100%)`;

  const parts = [...header];
  if (rows.length > 0) {
    parts.push(
      `#table(\n  columns: 2,\n  stroke: none,\n  ${rows.join(",\n  ")},\n)`,
    );
  }
  return `${chrome}[\n  ${parts.join("\n  ")}\n]`;
}
