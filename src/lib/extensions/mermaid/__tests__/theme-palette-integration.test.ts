// @vitest-environment jsdom
/**
 * App palette × REAL Mermaid output: `theme: "base"` + the tokens derived
 * from the app theme (theme.ts) must not leave more unresolved theme tokens
 * (`undefined` in the generated CSS) than Mermaid's own dark theme, family by
 * family — `base` derives a smaller token surface than `dark`, and diagram
 * styles read some family-specific tokens directly. If this fails after a
 * Mermaid upgrade, a family started consuming a token the dark theme defines
 * and base does not: extend the dark shim in `appThemeVariables`.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasStub, installSvgLayoutShim } from "./svg-layout-shim";
import { appThemeVariables } from "../theme";
import { MERMAID_FONT_SIZE } from "../styles";

const DIAGRAMS: Record<string, string> = {
  flowchart: "flowchart LR\n    A[Start] --> B{Choice}\n    B -->|yes| C[OK]",
  sequence: "sequenceDiagram\n    Alice->>Bob: Hello\n    Bob-->>Alice: Hi",
  class:
    "classDiagram\n    class Animal {\n      +String name\n      +makeSound()\n    }\n    Animal <|-- Dog",
  state:
    "stateDiagram-v2\n    [*] --> Idle\n    Idle --> Busy: start\n    Busy --> [*]: done",
  er: "erDiagram\n    CUSTOMER ||--o{ ORDER : places\n    CUSTOMER {\n      string name\n    }",
  journey: "journey\n    title A day\n    section Work\n      Code: 5: Me",
  mindmap: "mindmap\n    root((mindmap))\n        Origins\n        Research",
  pie: 'pie title Pets\n    "Dogs" : 40\n    "Cats" : 60',
  gitGraph:
    "gitGraph\n    commit\n    branch develop\n    checkout develop\n    commit",
  gantt:
    "gantt\n    title Plan\n    section A\n    Task one :a1, 2024-01-01, 30d",
  timeline:
    "timeline\n    title History\n    2020 : Founded\n    2022 : Launched",
  xychart:
    'xychart-beta\n    title "Sales"\n    x-axis [Q1, Q2]\n    y-axis "Revenue" 0 --> 100\n    bar [20, 55]',
  quadrant:
    "quadrantChart\n    title Analysis\n    x-axis Low --> High\n    y-axis Bad --> Good\n    quadrant-1 Focus\n    Point A: [0.3, 0.6]",
};

/** Built-in dark skin fallbacks (theme.ts FALLBACK_TOKENS.dark). */
const DARK_MAIN_BKG = "#1c1f26";
const DARK_TEXT = "#eaeaea";

const rendered: Record<string, { app: string; stock: string }> = {};

function unresolvedTokens(svg: string): string[] {
  return svg.match(/(?:fill|stroke|color|background):\s*undefined/g) ?? [];
}

beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  installSvgLayoutShim();
  installCanvasStub();
  const mermaid = (await import("mermaid")).default;

  mermaid.initialize({
    startOnLoad: false,
    theme: "base",
    themeVariables: {
      ...appThemeVariables(true),
      fontSize: MERMAID_FONT_SIZE,
    },
    deterministicIds: true,
    deterministicIDSeed: "markdown-viewditor",
    handDrawnSeed: 42,
  });
  for (const [name, code] of Object.entries(DIAGRAMS)) {
    const { svg } = await mermaid.render(`palette_${name}`, code);
    rendered[name] = { app: svg, stock: "" };
  }

  mermaid.initialize({ startOnLoad: false, theme: "dark" });
  for (const [name, code] of Object.entries(DIAGRAMS)) {
    const { svg } = await mermaid.render(`stock_${name}`, code);
    rendered[name].stock = svg;
  }
}, 120000);

describe("app palette (real Mermaid output)", () => {
  it("renders every family with the derived palette", () => {
    expect(Object.keys(rendered).sort()).toEqual(Object.keys(DIAGRAMS).sort());
  });

  it("resolves every paint token it reads — no worse than Mermaid's dark theme", () => {
    for (const [name, out] of Object.entries(rendered)) {
      expect(
        unresolvedTokens(out.app).length,
        `${name}: app palette left unresolved paint tokens ` +
          `(${unresolvedTokens(out.app).join(", ")}); stock dark has ` +
          `${unresolvedTokens(out.stock).length} — extend the dark shim in ` +
          "appThemeVariables (theme.ts)",
      ).toBeLessThanOrEqual(unresolvedTokens(out.stock).length);
    }
  });

  it("paints flowchart node fills and labels from the app palette", () => {
    const svg = rendered.flowchart.app;
    expect(svg).toContain(DARK_MAIN_BKG);
    expect(svg).toContain(DARK_TEXT);
  });
});
