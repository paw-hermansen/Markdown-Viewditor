// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { normalizeSvgForUsvg } from "../typst/svg-normalize";

describe("normalizeSvgForUsvg", () => {
  it("resolves em/ex font sizes to absolute px (C4 sublabels, journey titles)", () => {
    const out = normalizeSvgForUsvg(
      '<svg font-size="16px"><g><text><tspan font-size="0.75em">x</tspan></text></g></svg>',
      "#fff",
    );
    expect(out).toContain('font-size="12px"');

    const journey = normalizeSvgForUsvg(
      '<svg><text font-size="4ex">My day</text></svg>',
      "#fff",
    );
    expect(journey).toContain('font-size="32px"');
  });

  it("resolves nested em against the nearest ancestor size", () => {
    const out = normalizeSvgForUsvg(
      '<svg font-size="16px"><text font-size="2em"><tspan font-size="0.5em">x</tspan></text></svg>',
      "#fff",
    );
    expect(out).toContain('font-size="32px"');
    expect(out).toContain('font-size="16px"');
  });

  it("keeps px and unitless font sizes untouched", () => {
    const out = normalizeSvgForUsvg(
      '<svg><text font-size="12px">a</text><text font-size="12">b</text></svg>',
      "#fff",
    );
    expect(out).toContain('font-size="12px"');
    expect(out).toContain('font-size="12"');
  });

  it("substitutes broken paints with the diagram ink", () => {
    const out = normalizeSvgForUsvg(
      "<svg>" +
        '<text fill="">empty</text>' +
        '<circle fill="hsl(180, 1.5873%, NaN%)" stroke="hsl(1, 2%, NaN%)"/>' +
        '<text fill="currentColor">inherit</text>' +
        "</svg>",
      "#ffffff",
    );
    expect(out.match(/fill="#ffffff"/g)).toHaveLength(3);
    expect(out).toContain('stroke="#ffffff"');
  });

  it("keeps valid paints, url() refs and none", () => {
    const out = normalizeSvgForUsvg(
      "<svg>" +
        '<rect fill="#ccc" stroke="none"/>' +
        '<rect fill="url(#grad)"/>' +
        '<rect fill="rgb(1, 2, 3)"/>' +
        "</svg>",
      "#fff",
    );
    expect(out).toContain('fill="#ccc"');
    expect(out).toContain('stroke="none"');
    expect(out).toContain('fill="url(#grad)"');
    expect(out).toContain('fill="rgb(1, 2, 3)"');
    expect(out).not.toContain("#fff");
  });

  it("passes non-SVG input through unchanged", () => {
    expect(normalizeSvgForUsvg("not svg at all", "#fff")).toBe(
      "not svg at all",
    );
  });
});
