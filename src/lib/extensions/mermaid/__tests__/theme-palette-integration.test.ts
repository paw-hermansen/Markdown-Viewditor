// @vitest-environment jsdom
/**
 * App palette × REAL Mermaid output — the audit tripwire, in two flavors:
 *
 * 1. `theme: "base"` + the tokens derived from the app theme (theme.ts) must
 *    not leave more unresolved theme tokens (`undefined` in the generated
 *    CSS) than Mermaid's own dark theme, family by family.
 * 2. The A/B palette diff: every family renders under two fully different
 *    palettes (per skin), and every paint value that does NOT respond to the
 *    palette must appear in the documented literal allowlist below — the
 *    "known upstream literals" column of the audit table in
 *    .agents/guides/math-mermaid.md. New hard-coded upstream paint fails
 *    here: either repair it or add it to both the table and the list.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasStub, installSvgLayoutShim } from "./svg-layout-shim";
import { appC4Variables, appThemeVariables } from "../theme";
import { hslToHex } from "$lib/utils/color";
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
  kanban:
    "kanban\n    Todo\n      Task one\n      Task two\n    Done\n      Task three",
  requirement:
    "requirementDiagram\n    requirement test_req {\n      id: 1\n      text: the test text.\n      risk: high\n      verifymethod: test\n    }",
  architecture:
    "architecture-beta\n    group api(cloud)[API]\n    service server(server)[Server] in api",
  packet: 'packet-beta\n    0-15: "Source Port"\n    16-31: "Dest Port"',
  ishikawa: "ishikawa-beta\n    Problem\n      Cause",
  radar: "radar-beta\n    axis A\n    axis B\n    curve c { A: 1, B: 2 }",
  c4:
    'C4Context\n    title Our system\n    Person(user, "User")\n' +
    '    System(sys, "System")\n    Container(con, "Container")\n' +
    '    Component(comp, "Component")\n    System_Ext(ext, "External")\n' +
    '    Rel(user, sys, "Uses")',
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

/**
 * Paint literals that legitimately do not respond to the palette: our own
 * label-ink pair, Mermaid's design constants, and the upstream hard-coded
 * paint listed in the audit table in .agents/guides/math-mermaid.md (some of
 * it repaired downstream in the app pipeline — the raw render still shows
 * it). Everything else must move with the palette.
 */
const KNOWN_LITERALS = new Set([
  // Label ink our own scale labels use (contrastInk).
  "#1a1a1a",
  "#f0f0f0",
  // Upstream constants and hard-coded paint (audit table).
  "#efefef",
  "#f4f4f4",
  "#e0e0e0",
  "#fff8dc",
  "#decc93",
  // Sequence's actor-box default attribute — the themed `.actor` CSS
  // overrides it (CSS beats presentation attributes), so it never paints.
  "#eaeaea",
  // Journey's config-default actor/section attrs (`journey.actorColours` /
  // `sectionFills` defaults). Upstream merges arrays by appending
  // (assignWithDepth), so they can never be replaced through the config —
  // but the themed `.actor-N` / `.task-type-N` / `.section-type-N` CSS
  // overrides each one. Actors beyond the sixth badge are the one gap
  // (no `.actor-N` rule exists past 5) — noted in the audit table.
  "#8fbc8f",
  "#7cfc00",
  "#00ffff",
  "#20b2aa",
  "#b0e0e6",
  "#ffffe0",
  "#191970",
  "#8b008b",
  "#4b0082",
  "#2f4f4f",
  "#800000",
  "#8b4513",
  "#00008b",
  "black",
  "white",
  "red",
  "navy",
  "grey",
  "gray",
  "lightgrey",
  "lightgray",
  "purple",
  "#000",
  "#000000",
  "#fff",
  "#ffffff",
  "#222",
  "#333",
  "#666",
  "#999",
  "#ccc",
  "#eee",
  "#444444", // C4 relationships (repaired by repairC4HardcodedPaint)
  "#087ebf", // architecture icon tiles — upstream's fixed accent
  "#00b9fa", // gantt accents
  "#f95002",
  "#ff8888",
  "#003163",
]);

const PAINT_LITERAL_RE =
  /#[0-9a-f]{3,8}\b|\b(?:black|white|red|navy|grey|gray|lightgrey|lightgray|purple|green|blue|orange|yellow|pink|brown|gold|silver|teal|olive|maroon|lime|aqua|fuchsia|indigo|violet|coral|salmon|khaki|crimson|tomato|orchid|plum|tan|beige|ivory|lavender)\b/gi;

function paintLiterals(svg: string): Set<string> {
  return new Set(
    (svg.match(PAINT_LITERAL_RE) ?? []).map((value) => value.toLowerCase()),
  );
}

/** Fully disjoint token sets per phase — nothing may collide across phases. */
function phaseTokens(hue: number, seed: string): Record<string, string> {
  return {
    "--accent": hslToHex(hue, 70, 50),
    "--bg-primary": `#${seed}0011`,
    "--bg-secondary": `#${seed}0022`,
    "--bg-tertiary": `#${seed}0033`,
    "--text-primary": `#${seed}0044`,
    "--text-secondary": `#${seed}0055`,
    "--border": `#${seed}0066`,
  };
}

/**
 * Both schemes × both skins × two fully disjoint palettes (different accent
 * hues AND different surfaces — derivation chains quantize, near-identical
 * phases collide in hex space).
 */
const PHASES = [
  {
    name: "quiet-darkA",
    dark: true,
    scheme: "quiet",
    tokens: phaseTokens(20, "a4"),
  },
  {
    name: "quiet-darkB",
    dark: true,
    scheme: "quiet",
    tokens: phaseTokens(250, "b6"),
  },
  {
    name: "quiet-lightA",
    dark: false,
    scheme: "quiet",
    tokens: phaseTokens(20, "c8"),
  },
  {
    name: "quiet-lightB",
    dark: false,
    scheme: "quiet",
    tokens: phaseTokens(250, "d0"),
  },
  {
    name: "tinted-darkA",
    dark: true,
    scheme: "tinted",
    tokens: phaseTokens(20, "a4"),
  },
  {
    name: "tinted-darkB",
    dark: true,
    scheme: "tinted",
    tokens: phaseTokens(250, "b6"),
  },
  {
    name: "tinted-lightA",
    dark: false,
    scheme: "tinted",
    tokens: phaseTokens(20, "c8"),
  },
  {
    name: "tinted-lightB",
    dark: false,
    scheme: "tinted",
    tokens: phaseTokens(250, "d0"),
  },
] as const;

const abRendered: Record<string, Record<string, string>> = {};
const abFailures: string[] = [];

function withViewerTokens<T>(tokens: Record<string, string>, run: () => T): T {
  const viewerEl = { id: "viewer-content" };
  vi.stubGlobal("document", {
    documentElement: { getAttribute: () => "light" },
    getElementById: (id: string) => (id === "viewer-content" ? viewerEl : null),
  });
  vi.stubGlobal("getComputedStyle", () => ({
    getPropertyValue: (prop: string) => tokens[prop] ?? "",
  }));
  try {
    return run();
  } finally {
    vi.unstubAllGlobals();
  }
}

describe("theme-blind paint (A/B palette diff)", () => {
  beforeAll(async () => {
    const mermaid = (await import("mermaid")).default;
    for (const phase of PHASES) {
      // Build the palette under the stub, render with real globals — the
      // builders read DOM tokens, mermaid renders against the jsdom DOM.
      const themeVariables = withViewerTokens(phase.tokens, () => ({
        ...appThemeVariables(phase.dark, phase.scheme),
        fontSize: MERMAID_FONT_SIZE,
      }));
      const c4 = withViewerTokens(phase.tokens, () =>
        appC4Variables(phase.dark, phase.scheme),
      );
      mermaid.initialize({
        startOnLoad: false,
        theme: "base",
        themeVariables,
        c4,
      });
      for (const [name, code] of Object.entries(DIAGRAMS)) {
        try {
          const { svg } = await mermaid.render(
            `ab_${phase.name}_${name}`,
            code,
          );
          (abRendered[name] ??= {})[phase.name] = svg;
        } catch (err) {
          abFailures.push(
            `${name} (${phase.name}): ${String((err as Error).message ?? err).slice(0, 80)}`,
          );
        }
      }
    }
  }, 240000);

  it("renders every family under every phase", () => {
    expect(abFailures).toEqual([]);
    for (const name of Object.keys(DIAGRAMS)) {
      expect(Object.keys(abRendered[name] ?? {}).sort()).toEqual(
        PHASES.map((p) => p.name).sort(),
      );
    }
  });

  it("moves every paint value that is not a documented literal", () => {
    const offenders: string[] = [];
    for (const [name, out] of Object.entries(abRendered)) {
      for (const scheme of ["quiet", "tinted"] as const) {
        for (const skin of ["dark", "light"] as const) {
          const a = paintLiterals(out[`${scheme}-${skin}A`]);
          const b = paintLiterals(out[`${scheme}-${skin}B`]);
          const undocumented = [...a]
            .filter(
              (value) =>
                b.has(value) &&
                value !== "none" &&
                value !== "transparent" &&
                value !== "currentcolor",
            )
            .filter((value) => !KNOWN_LITERALS.has(value));
          for (const value of undocumented) {
            offenders.push(`${name} (${scheme}/${skin}): ${value}`);
          }
        }
      }
    }
    expect(
      offenders,
      "paint that does not respond to the palette — derive it from " +
        "themeVariables or the c4 config, or document it in the audit table " +
        "and add it to KNOWN_LITERALS",
    ).toEqual([]);
  });
});
