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
import {
  appC4Variables,
  appThemeCss,
  appThemeVariables,
  schemePalette,
} from "../theme";
import { remapSankeyPalette } from "../renderer";
import { materializeSvgPaint } from "../svg-paint";
import { contrastColor } from "../../vega-lite/theme-config";
import { contrastRatio, hslToHex } from "$lib/utils/color";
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
  sankey:
    "sankey-beta\n    alpha,beta,20\n    beta,gamma,15\n    alpha,gamma,5",
  block: 'block-beta\n    columns 2\n    A["A"]\n    B["B"]\n    A --> B',
  treemap: 'treemap-beta\n    "Root"\n      "B": 10\n      "C": 20',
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

/**
 * Fully disjoint token sets per phase — nothing may collide across phases.
 * Two rules learned the hard way: surfaces must sit at REAL contrast steps
 * off the page (1.12:1 / 1.25:1) or every surface looks "page-colored" to
 * the polarity measurement, and the A/B pages must differ in LIGHTNESS as
 * well as hue — two pages of equal luminance make same-hue palette entries
 * solve to identical hexes and the A/B diff goes silently blind.
 */
function phaseTokens(
  hue: number,
  dark: boolean,
  variant: 0 | 1,
): Record<string, string> {
  const page = hslToHex(
    hue + 180,
    8,
    dark ? 7 + variant * 6 : 95 - variant * 6,
  );
  const at = (contrast: number, saturation = 10): string =>
    contrastColor(hue, saturation, page, contrast);
  return {
    "--accent": hslToHex(hue, 70, 50),
    "--bg-primary": page,
    "--bg-secondary": at(1.12),
    "--bg-tertiary": at(1.25),
    "--text-primary": at(7),
    "--text-secondary": at(4.5),
    "--border": at(1.8),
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
    tokens: phaseTokens(20, true, 0),
  },
  {
    name: "quiet-darkB",
    dark: true,
    scheme: "quiet",
    tokens: phaseTokens(250, true, 1),
  },
  {
    name: "quiet-lightA",
    dark: false,
    scheme: "quiet",
    tokens: phaseTokens(20, false, 0),
  },
  {
    name: "quiet-lightB",
    dark: false,
    scheme: "quiet",
    tokens: phaseTokens(250, false, 1),
  },
  {
    name: "tinted-darkA",
    dark: true,
    scheme: "tinted",
    tokens: phaseTokens(20, true, 0),
  },
  {
    name: "tinted-darkB",
    dark: true,
    scheme: "tinted",
    tokens: phaseTokens(250, true, 1),
  },
  {
    name: "tinted-lightA",
    dark: false,
    scheme: "tinted",
    tokens: phaseTokens(20, false, 0),
  },
  {
    name: "tinted-lightB",
    dark: false,
    scheme: "tinted",
    tokens: phaseTokens(250, false, 1),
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
      const themeCSS = withViewerTokens(phase.tokens, () =>
        appThemeCss(phase.dark, phase.scheme),
      );
      mermaid.initialize({
        startOnLoad: false,
        theme: "base",
        themeVariables,
        c4,
        themeCSS,
      });
      for (const [name, code] of Object.entries(DIAGRAMS)) {
        try {
          const rendered = await mermaid.render(
            `ab_${phase.name}_${name}`,
            code,
          );
          // Mirror the shipped pipeline: sankey's renderer hard-codes d3's
          // Tableau10 and the app remaps it in postProcessSvg — without the
          // remap here the tripwire would test raw upstream, not our look.
          const svg = /^\s*sankey\b/m.test(code)
            ? remapSankeyPalette(
                rendered.svg,
                withViewerTokens(phase.tokens, () =>
                  schemePalette(phase.dark, phase.scheme),
                ),
              )
            : rendered.svg;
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

/* ─────────────── fill polarity: area-weighted, per family ─────────────── */

/**
 * The user-facing concept behind "inverted" diagrams: how much light/dark
 * area a family paints. Fill-dominant families (large areas, especially
 * with text on them) must stay in the FILL band — page polarity, so the
 * theme's label ink reads on them; mark-dominant families (bars/lines with
 * no text on them) take the middle MARK band. Measured here from real
 * renders: every painted shape's fill is flattened from the CSS cascade
 * (materializeSvgPaint), its area estimated from the geometry, and the
 * area-weighted mean contrast against the page computed.
 */
const FILL_FAMILIES = [
  "flowchart",
  "class",
  "state",
  "er",
  "sequence",
  "journey",
  "mindmap",
  "gitGraph",
  "pie",
  "timeline",
  "c4",
  "sankey",
  "kanban",
  "quadrant",
  "requirement",
  "block",
  "treemap",
  "ishikawa",
  "packet",
];
const MARK_FAMILIES = ["xychart"];
/**
 * Line-art families: translucent curve areas, thin strokes and small
 * glyphs (radar's curves, architecture's stroked groups + fixed icon
 * tiles). They have no dominant slabs to invert, so the contract for them
 * is only the negative half: whatever themed area they do paint stays
 * page-polarity. The classification itself comes from this measurement —
 * architecture measured "no themed fills at all", so it lives here.
 */
const LINE_ART_FAMILIES = ["radar", "architecture"];

function svgTagShapes(svg: string): string[] {
  return svg.match(/<(?:rect|circle|ellipse|path|polygon)\b[^>]*>/gi) ?? [];
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag);
  return match ? match[1] : null;
}

/**
 * Class → fill map from the diagram's `<style>` block (ishikawa & friends
 * paint their boxes through class rules the SVG-paint flattener's dialect
 * does not cover).
 */
function cssClassFills(svg: string): Map<string, string> {
  const fills = new Map<string, string>();
  const css = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(svg)?.[1] ?? "";
  for (const rule of css.match(/[^{}]+\{[^{}]*\}/g) ?? []) {
    const brace = rule.indexOf("{");
    const selectors = rule.slice(0, brace);
    const fill = /(?:^|[;{])\s*fill\s*:\s*([^;"]+)/i.exec(
      rule.slice(brace),
    )?.[1];
    if (!fill) continue;
    for (const cls of selectors.match(/\.([A-Za-z_][\w-]*)/g) ?? []) {
      fills.set(cls.slice(1), fill.trim());
    }
  }
  return fills;
}

/**
 * The painted fill: `fill="…"`, the inline-style form `style="fill: …"`
 * (C4 pushes its shape fills through a style attribute), or the class's
 * CSS rule. The inline style wins, like in the CSS cascade.
 */
function fillOf(tag: string, classFills: Map<string, string>): string | null {
  const inline = /\sstyle="[^"]*fill:\s*([^;"]+)/i.exec(tag);
  if (inline) return inline[1];
  const attribute = attr(tag, "fill");
  if (attribute) return attribute;
  for (const cls of (attr(tag, "class") ?? "").split(/\s+/)) {
    const fill = classFills.get(cls);
    if (fill) return fill;
  }
  return null;
}

/** Area estimate: exact for rect/circle/ellipse/polygon, bbox for paths. */
function shapeArea(tag: string): number {
  const num = (name: string): number => parseFloat(attr(tag, name) ?? "");
  if (/^<rect/i.test(tag)) {
    const w = num("width");
    const h = num("height");
    return w > 0 && h > 0 ? w * h : 0;
  }
  if (/^<circle/i.test(tag)) {
    const r = num("r");
    return r > 0 ? Math.PI * r * r : 0;
  }
  if (/^<ellipse/i.test(tag)) {
    const rx = num("rx");
    const ry = num("ry");
    return rx > 0 && ry > 0 ? Math.PI * rx * ry : 0;
  }
  const points = attr(tag, "points");
  if (points) {
    const nums = points.match(/-?[\d.]+/g)?.map(Number) ?? [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      minX = Math.min(minX, nums[i]);
      maxX = Math.max(maxX, nums[i]);
      minY = Math.min(minY, nums[i + 1]);
      maxY = Math.max(maxY, nums[i + 1]);
    }
    return Math.max(0, maxX - minX) * Math.max(0, maxY - minY);
  }
  const d = attr(tag, "d");
  if (d) {
    const box = pathBBox(d);
    return box ? Math.max(0, box.w) * Math.max(0, box.h) : 0;
  }
  return 0;
}

/**
 * Approximate path area: walks the path data tracking absolute positions
 * and integrates the polygon area (shoelace) of the outline. A bbox would
 * count a thin diagonal arrow as its full bounding rectangle — and block
 * diagrams are mostly thin filled arrows.
 */
function pathBBox(d: string): { w: number; h: number } | null {
  const tokens = d.match(/[a-zA-Z]|-?[\d.]+(?:e-?\d+)?/g);
  if (!tokens) return null;
  const points: Array<[number, number]> = [];
  let x = 0;
  let y = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let command = "M";
  let index = 0;
  const mark = (px: number, py: number): void => {
    points.push([px, py]);
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
  };
  const read = (): number => parseFloat(tokens[index++]);
  while (index < tokens.length) {
    const token = tokens[index];
    if (/[a-zA-Z]/.test(token)) {
      command = token;
      index += 1;
    }
    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();
    if (upper === "Z") {
      continue;
    }
    if (upper === "H") {
      const value = read();
      x = relative ? x + value : value;
      mark(x, y);
    } else if (upper === "V") {
      const value = read();
      y = relative ? y + value : value;
      mark(x, y);
    } else if (upper === "A") {
      // rx ry rotation large sweep x y — only the endpoint matters here.
      index += 5;
      const ex = read();
      const ey = read();
      x = relative ? x + ex : ex;
      y = relative ? y + ey : ey;
      mark(x, y);
    } else {
      // M/L/T (1 pair), Q/S (2 pairs), C (3 pairs) — consume pairs and take
      // every on-curve/off-curve point into the box (slight overcount is
      // fine for a polarity statistic).
      const pairs = upper === "C" ? 3 : upper === "Q" || upper === "S" ? 2 : 1;
      for (let pair = 0; pair < pairs; pair++) {
        const px = read();
        const py = read();
        x = relative ? x + px : px;
        y = relative ? y + py : py;
        mark(x, y);
      }
    }
    if (Number.isNaN(x) || Number.isNaN(y)) return null;
  }
  if (minX === Infinity) return null;
  // Shoelace over the walked outline; fall back to the bbox for degenerate
  // outlines (open strokes close artificially).
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    area += ax * by - bx * ay;
  }
  const shoelace = Math.abs(area) / 2;
  return { w: shoelace, h: shoelace > 0 ? 1 : 0 };
}

/** Resolve a fill to a concrete color — including url(#gradient) stops. */
function resolveFill(svg: string, fill: string): string | null {
  // C4's shape styles end in `!important` — strip it before parsing.
  const value = fill
    .trim()
    .replace(/\s*!important\s*$/i, "")
    .trim();
  if (
    !value ||
    value === "none" ||
    value === "transparent" ||
    value.toLowerCase() === "currentcolor"
  ) {
    return null;
  }
  const url = /^url\(#([^)]+)\)$/i.exec(value);
  if (!url) return value.toLowerCase();
  const gradient = new RegExp(
    `<(?:linear|radial)Gradient[^>]*id="${url[1]}"[^>]*>([\\s\\S]*?)</(?:linear|radial)Gradient>`,
    "i",
  ).exec(svg)?.[1];
  if (!gradient) return null;
  const stops = [...gradient.matchAll(/stop-color="([^"]+)"/gi)].map((m) =>
    m[1].toLowerCase(),
  );
  return stops.length > 0 ? stops[Math.floor(stops.length / 2)] : null;
}

/** Area-weighted mean contrast of the painted fills against the page. */
function fillPolarity(
  svg: string,
  page: string,
): { weighted: number; area: number } | null {
  // Flatten the CSS cascade to presentation attributes first — most
  // Mermaid families paint through class rules, not attributes.
  const flattened = materializeSvgPaint(svg);
  const classFills = cssClassFills(flattened);
  // Geometry containers paint nothing: rects inside clipPath/mask/marker
  // are measurement-only (treemap clips every leaf with one — counting
  // them doubled its measured area in the inherited root ink).
  const painted = flattened.replace(
    /<(defs|clipPath|mask|marker)\b[\s\S]*?<\/\1>/gi,
    "",
  );
  let weighted = 0;
  let area = 0;
  for (const tag of svgTagShapes(painted)) {
    const shapeFill = resolveFill(flattened, fillOf(tag, classFills) ?? "");
    if (!shapeFill) continue;
    // Documented fixed literals (the A/B test owns those) are not
    // theme-driven area: skip them so the polarity metric speaks only for
    // the palette's own fills.
    if (KNOWN_LITERALS.has(shapeFill.toLowerCase())) continue;
    const contrast = contrastRatio(shapeFill, page);
    if (contrast === null || contrast < 1.02) continue; // page-colored bg
    const shape = shapeArea(tag);
    if (shape <= 0) continue;
    weighted += shape * contrast;
    area += shape;
  }
  return area > 0 ? { weighted: weighted / area, area } : null;
}

describe("fill polarity (area-weighted, per family)", () => {
  const measuredPhases = [
    "quiet-darkA",
    "quiet-lightA",
    "tinted-darkA",
    "tinted-lightA",
  ];

  for (const phase of measuredPhases) {
    const meta = PHASES.find((candidate) => candidate.name === phase)!;
    const page = meta.tokens["--bg-primary"];

    it(`${phase}: fill-dominant families stay in the fill band`, () => {
      for (const family of FILL_FAMILIES) {
        const result = fillPolarity(abRendered[family][phase], page);
        expect(result, `${family}: nothing measurable`).not.toBeNull();
        expect(
          result!.weighted,
          `${family} paints areas ${result!.weighted.toFixed(2)}:1 off the ` +
            "page — page polarity means fills read light-on-light and " +
            "dark-on-dark (band 1.15–2.6:1)",
        ).toBeLessThanOrEqual(2.8);
      }
    });

    it(`${phase}: line-art families never paint dominant opposite-polarity areas`, () => {
      for (const family of LINE_ART_FAMILIES) {
        const result = fillPolarity(abRendered[family][phase], page);
        if (result) {
          expect(result.weighted, family).toBeLessThanOrEqual(2.8);
        }
      }
    });

    it(`${phase}: mark-dominant families take the middle band`, () => {
      for (const family of MARK_FAMILIES) {
        const result = fillPolarity(abRendered[family][phase], page);
        expect(result, `${family}: nothing measurable`).not.toBeNull();
        expect(result!.weighted, family).toBeGreaterThanOrEqual(2.8);
        // The mark band is skin-dependent (3.3/5.2 on light pages, 6.5/9 on
        // dark ones) — "middle" means between the fill band and the ink.
        expect(result!.weighted, family).toBeLessThanOrEqual(
          meta.dark ? 9.5 : 5.8,
        );
      }
    });
  }
});

describe("TEMP ISHI2", () => {
  it("probe", () => {
    const meta = PHASES.find((c) => c.name === "quiet-lightA")!;
    const raw = abRendered.ishikawa[meta.name];
    const css = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(raw)?.[1] ?? "";
    const rules = css.split(/(?<=\})/).filter((r) => /ishikawa/i.test(r));
    console.log(
      "ISHI2 rules:",
      rules.map((r) => r.trim().slice(0, 160)),
    );
    console.log(
      "ISHI2 classFills:",
      [...cssClassFills(raw).entries()].slice(0, 8),
    );
  });
});
