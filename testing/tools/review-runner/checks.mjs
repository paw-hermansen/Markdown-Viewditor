/**
 * Deterministic checks for the parts of TEST-PLAN.md S1/S2/S2b that look
 * like eyeball jobs but are actually assertions: document structure,
 * theme/color contracts and layout geometry.
 *
 * Each family receives a `ctx` from run.mjs:
 *
 * - `render(fixtureKey, themeId)` → `{ html, warnings }` (the harness's
 *   `window.renderDoc` — the app's real pipeline)
 * - `probe(html, fn, arg?)` → runs `fn` in a Playwright page with the
 *   rendered document and returns its JSON-serializable result
 * - `screenshot(html, name)` → saves a full-page PNG for the review sheet
 *
 * Checks return `{ gates, notes }` shaped like gates.mjs's results. What
 * stays human: whether the rendering *looks* right — the screenshots are
 * the human's pass, these checks are the machine's.
 */

/* ─────────────────────── structural probe (in page) ───────────────────── */

/**
 * Counts the load-bearing pieces of a rendered document. Runs in the
 * browser; returns plain numbers.
 */
export function structureProbe() {
  const q = (s) => document.querySelectorAll(s).length;
  // Error blocks: count only outermost elements whose class names a
  // renderer marks as errors (nested pre/p elements re-use the words).
  const errorRoots = [...document.querySelectorAll("[class*='error']")].filter(
    (el) => !el.parentElement?.closest("[class*='error']"),
  );
  const imgs = [...document.images];
  return {
    errorBlocks: errorRoots.length,
    mermaidErrors: q(".mermaid-error-block"),
    vegaErrors: q(".vega-lite-error-block"),
    h1: q("h1"),
    h2: q("h2"),
    table: q("table"),
    codeBlocks: q("pre"),
    hljs: q("pre code.hljs, pre code[class*='language-']"),
    footnotes: q(".footnotes, .footnote-list"),
    tasks: q("input[type='checkbox']"),
    kbd: q("kbd"),
    mark: q("mark"),
    sub: q("sub"),
    sup: q("sup"),
    details: q("details"),
    katex: q(".katex"),
    katexWithDollar: [...document.querySelectorAll(".katex")].filter((el) =>
      el.textContent.includes("$"),
    ).length,
    mermaidSvg: q(".mermaid-block svg"),
    vegaSvg: q(".vega-lite-block svg"),
    smilesSvg: q(".smiles-block svg"),
    images: imgs.length,
    imagesBroken: imgs.filter((i) => !i.complete || i.naturalWidth === 0).length,
    frontmatterCard: q(".frontmatter-card"),
    skillCard: q(".skill-badge"),
    layoutGrids: q(".md-layout-grid"),
    layoutCells: q(".md-layout-cell"),
  };
}

/**
 * Expected structure per fixture. `min` are floors (fixtures grow), the
 * error counts are exact (fixture text names each intentional error).
 */
const STRUCTURE_EXPECT = {
  rendering: {
    min: {
      h1: 1,
      h2: 6,
      table: 2,
      codeBlocks: 7,
      hljs: 7,
      footnotes: 1,
      tasks: 1,
      kbd: 1,
      mark: 1,
      sub: 1,
      sup: 1,
      details: 1,
      images: 5,
    },
    errorBlocks: 0,
    imagesBroken: 1, // the intentional missing-image placeholder
    frontmatterCard: 1,
  },
  mathchem: {
    min: { h1: 1, katex: 20, mermaidSvg: 8, smilesSvg: 4 },
    // 2 Mermaid error blocks (invalid syntax, TeX typo) + the SMILES error
    // block. The compact inline LaTeX error carries no error class.
    errorBlocks: 3,
    katexWithDollar: 0,
    imagesBroken: 0,
  },
  vega: {
    min: { h1: 1, vegaSvg: 6 },
    errorBlocks: 2, // both intentional error cases
    katexWithDollar: 0,
    imagesBroken: 0,
  },
  layout: {
    min: { h1: 1, layoutGrids: 3, layoutCells: 10 },
    errorBlocks: 0,
    imagesBroken: 0,
  },
  mathlayout: {
    // Example 1 is a cols=auto flex row; Examples 2, 4 and 5 are grids.
    min: { h2: 6, katex: 15, smilesSvg: 5, layoutGrids: 3, layoutCells: 16 },
    errorBlocks: 0,
    imagesBroken: 0,
    katexWithDollar: 0,
  },
  skill: {
    min: { skillCard: 1 },
    errorBlocks: 0,
    imagesBroken: 0,
  },
  smiles: {
    min: { smilesSvg: 3 },
    errorBlocks: 0,
    imagesBroken: 0,
  },
  languages: {
    // One block per registered language (grows with the registry).
    min: { h2: 5, codeBlocks: 107, hljs: 107 },
    errorBlocks: 0,
    imagesBroken: 0,
    // Nothing renders here: the corpus is source display. The mermaid block
    // carries `{source}`, so it must NOT become a diagram.
    katex: 0,
    katexWithDollar: 0,
    mermaidSvg: 0,
    vegaSvg: 0,
    smilesSvg: 0,
  },
};

/* ─────────────────────── color probe (in page) ────────────────────────── */

/**
 * Extracts the painted color vocabulary of every diagram block in a
 * rendered document. Runs in the browser over computed styles, so the
 * values are normalized `rgb(…)` strings regardless of how each engine
 * spells its colors.
 */
export function paletteProbe() {
  const read = (el, prop) => {
    const v = getComputedStyle(el)[prop];
    return v && v !== "none" && v !== "rgba(0, 0, 0, 0)" ? v : null;
  };
  const blocks = [
    ...document.querySelectorAll(
      ".mermaid-block, .vega-lite-block, .smiles-block",
    ),
  ];
  return blocks.map((block) => {
    const fills = new Set();
    const strokes = new Set();
    const textFills = new Set();
    for (const el of block.querySelectorAll("svg *")) {
      const fill = read(el, "fill");
      const stroke = read(el, "stroke");
      if (fill) fills.add(fill);
      if (stroke && stroke !== "none") strokes.add(stroke);
      if (el.tagName.toLowerCase() === "text" && fill) textFills.add(fill);
    }
    return {
      kind: block.classList.contains("mermaid-block")
        ? "mermaid"
        : block.classList.contains("vega-lite-block")
          ? "vega-lite"
          : "smiles",
      error: /error/.test(block.className),
      // Fixed themes paint their own page (paintBackground) — the root
      // rect is that page; the label ink is what must clear 4.5:1 on it.
      pageFill: (() => {
        const svg = block.querySelector("svg");
        const rect = block.querySelector("svg rect");
        return (rect && read(rect, "fill")) || (svg && read(svg, "backgroundColor"));
      })(),
      slices: [...block.querySelectorAll("path.slice")].map((p) =>
        read(p, "fill"),
      ),
      fills: [...fills].sort(),
      strokes: [...strokes].sort(),
      textFills: [...textFills].sort(),
    };
  });
}

/* ──────────────────────────── color math ──────────────────────────────── */

function parseColor(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 };
  }
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value);
  if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3] };
  return null;
}

/** Saturation 0 (gray) … 1 (vivid), HSV-style. */
function saturation(value) {
  const c = parseColor(value);
  if (!c) return 0;
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  return max === 0 ? 0 : (max - min) / max;
}

const sameSet = (a, b) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

function gate(name, pass, detail) {
  return { name, pass: Boolean(pass), detail: detail ?? "" };
}

/* ───────────────────────── scratch documents ──────────────────────────── */

const fence = (lang, body) => "```" + lang + "\n" + body + "\n```\n";

const GRAPH = (a, b) => `graph LR\n  ${a} --> ${b}`;

const DOC_PINNED = `
<!-- mermaid: theme=forest -->
${fence("mermaid", GRAPH("F1", "F2"))}
${fence("mermaid {theme=neo-dark}", GRAPH("N1", "N2"))}
<!-- mermaid: !theme -->
${fence("mermaid", GRAPH("A1", "A2"))}
`;

// Per-diagram Mermaid YAML frontmatter: the `config.theme` pin (nested
// YAML — docs/Mermaid.md "Per-Diagram Frontmatter") must win over the
// directive chain (TEST-PLAN 2.11).
const DOC_NATIVE_PINS = `
<!-- mermaid: theme=forest -->
${fence("mermaid", "---\nconfig:\n  theme: tinted\n---\n" + GRAPH("T1", "T2"))}
${fence("mermaid", "---\nconfig:\n  theme: quiet\n---\n" + GRAPH("Q1", "Q2"))}
${fence("mermaid", "---\nconfig:\n  theme: forest\n---\n" + GRAPH("S1", "S2"))}
`;

const DOC_SCHEME_REFS = `
<!-- mermaid: theme=tinted -->
${fence("mermaid", GRAPH("T1", "T2"))}
<!-- mermaid: theme=quiet -->
${fence("mermaid", GRAPH("Q1", "Q2"))}
<!-- mermaid: theme=forest -->
${fence("mermaid", GRAPH("S1", "S2"))}
`;

const PIE = (name) =>
  `pie title ${name}\n  "A" : 3\n  "B" : 2\n  "C" : 1`;

const C4 = `C4Context
    title Demo
    Person(user, "User")
    System(sys, "System")
    System_Ext(ext, "External")
    Rel(user, sys, "uses")
    Rel(sys, ext, "calls")`;

const DOC_QUIET = `
<!-- mermaid: theme=quiet -->
${fence("mermaid", GRAPH("Q1", "Q2"))}
${fence("mermaid", PIE("quiet"))}
${fence("mermaid", C4)}
`;

const DOC_TINTED = `
<!-- mermaid: theme=tinted -->
${fence("mermaid", GRAPH("M1", "M2"))}
${fence("mermaid", PIE("tinted"))}
${fence("mermaid", C4)}
`;

// Three series in both libraries, on the shared `categoryFill` band
// (Mermaid pie slices vs Vega-Lite `arc` — the diagram-colors guide's band
// table), so the palettes are comparable role-for-role (TEST-PLAN 2.12
// "the SAME fixed look in both libraries").
const PIE3 = `pie title s\n  "A" : 3\n  "B" : 2\n  "C" : 1`;

const VEGA_ARC = JSON.stringify(
  {
    data: {
      values: [
        { cat: "A", v: 3 },
        { cat: "B", v: 2 },
        { cat: "C", v: 1 },
      ],
    },
    mark: "arc",
    encoding: {
      theta: { field: "v", type: "quantitative" },
      color: { field: "cat", type: "nominal" },
    },
    width: 220,
    height: 140,
  },
  null,
  2,
);

const docFixedTheme = (theme) => `
${fence("mermaid {" + `theme=${theme}` + "}", PIE3)}
${fence("vega-lite {" + `theme=${theme}` + "}", VEGA_ARC)}
`;

/** WCAG contrast ratio between two `rgb(…)` colors. */
function contrast(a, b) {
  const lum = (value) => {
    const c = parseColor(value);
    if (!c) return 1;
    const chan = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  };
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/* ──────────────────────────── structure ───────────────────────────────── */

export async function structureChecks(ctx) {
  const gates = [];
  const notes = [];
  for (const [fixture, expect] of Object.entries(STRUCTURE_EXPECT)) {
    for (const themeId of ctx.themesFor(fixture)) {
      const { html } = await ctx.render(fixture, themeId);
      const probe = await ctx.probe(html, structureProbe);
      const label = `${fixture} @ ${themeId}`;
      for (const [key, min] of Object.entries(expect.min ?? {})) {
        gates.push(
          gate(
            `${label}: ${key} ≥ ${min} (walkthrough)`,
            (probe[key] ?? 0) >= min,
            `got ${probe[key] ?? 0}`,
          ),
        );
      }
      if (expect.errorBlocks !== undefined) {
        gates.push(
          gate(
            `${label}: exactly ${expect.errorBlocks} error block(s)`,
            probe.errorBlocks === expect.errorBlocks,
            `got ${probe.errorBlocks} (mermaid ${probe.mermaidErrors}, vega ${probe.vegaErrors})`,
          ),
        );
      }
      if (expect.imagesBroken !== undefined) {
        gates.push(
          gate(
            `${label}: broken images = ${expect.imagesBroken}`,
            probe.imagesBroken === expect.imagesBroken,
            `got ${probe.imagesBroken} of ${probe.images}`,
          ),
        );
      }
      if (expect.katexWithDollar !== undefined) {
        gates.push(
          gate(
            `${label}: no literal $ inside KaTeX (2.3)`,
            probe.katexWithDollar === 0,
            `${probe.katexWithDollar} formulas show a dollar sign`,
          ),
        );
      }
      if (expect.frontmatterCard !== undefined) {
        gates.push(
          gate(
            `${label}: frontmatter card`,
            probe.frontmatterCard === expect.frontmatterCard,
            `got ${probe.frontmatterCard}`,
          ),
        );
      }
      if (expect.skillCard !== undefined) {
        gates.push(
          gate(`${label}: skill card`, probe.skillCard >= 1, `got ${probe.skillCard}`),
        );
      }
      notes.push(`${label}: ${JSON.stringify(probe)}`);
      await ctx.screenshot(html, `renders/${fixture}-${themeId}`);
    }
  }
  return { gates, notes };
}

/* ─────────────────────────── theme contracts ──────────────────────────── */

export async function themeChecks(ctx) {
  const gates = [];
  const notes = [];
  const light = "atom-one-light";
  const dark = "atom-one-dark";

  // ── 2.8 / 2.12: pinned themes survive the app-theme switch ────────────
  {
    const pLight = await ctx.probe(
      (await ctx.renderScratch(DOC_PINNED, light)).html,
      paletteProbe,
    );
    const pDark = await ctx.probe(
      (await ctx.renderScratch(DOC_PINNED, dark)).html,
      paletteProbe,
    );
    for (const [i, name] of ["forest pin", "neo-dark pin"].entries()) {
      gates.push(
        gate(
          `2.8: ${name} unchanged across app theme`,
          sameSet(pLight[i].fills, pDark[i].fills),
          `light ${pLight[i].fills.length} colors / dark ${pDark[i].fills.length}`,
        ),
      );
    }
    gates.push(
      gate(
        "2.8: unpinned diagram follows the app theme",
        !sameSet(pLight[2].fills, pDark[2].fills),
        "auto diagram colors differ light vs dark",
      ),
    );
  }

  // ── 2.11: native config.theme pin wins and keeps the add-on scheme ───
  {
    const pinsL = await ctx.probe(
      (await ctx.renderScratch(DOC_NATIVE_PINS, light)).html,
      paletteProbe,
    );
    const pinsD = await ctx.probe(
      (await ctx.renderScratch(DOC_NATIVE_PINS, dark)).html,
      paletteProbe,
    );
    const refsL = await ctx.probe(
      (await ctx.renderScratch(DOC_SCHEME_REFS, light)).html,
      paletteProbe,
    );
    const refsD = await ctx.probe(
      (await ctx.renderScratch(DOC_SCHEME_REFS, dark)).html,
      paletteProbe,
    );
    gates.push(
      gate(
        "2.11: config.theme=tinted renders the tinted scheme",
        sameSet(pinsL[0].fills, refsL[0].fills) && sameSet(pinsD[0].fills, refsD[0].fills),
        "",
      ),
    );
    gates.push(
      gate(
        "2.11: config.theme=quiet renders the quiet scheme",
        sameSet(pinsL[1].fills, refsL[1].fills) && sameSet(pinsD[1].fills, refsD[1].fills),
        "",
      ),
    );
    gates.push(
      gate(
        "2.11: config.theme=forest stays stock forest",
        sameSet(pinsL[2].fills, refsL[2].fills) && sameSet(pinsL[2].fills, pinsD[2].fills),
        "",
      ),
    );
    gates.push(
      gate(
        "2.11: pinned add-on schemes follow light/dark",
        !sameSet(pinsL[0].fills, pinsD[0].fills) &&
          !sameSet(pinsL[1].fills, pinsD[1].fills),
        "",
      ),
    );
  }

  // ── 2.9: quiet is the theme-tinted gray family, tinted the muted accent
  // wheel. The measurable contract: quiet is strictly less colorful than
  // tinted in the same app theme, and the "muted" wheel never goes garish.
  {
    for (const theme of [light, dark]) {
      const quietPal = await ctx.probe(
        (await ctx.renderScratch(DOC_QUIET, theme)).html,
        paletteProbe,
      );
      const tintedPal = await ctx.probe(
        (await ctx.renderScratch(DOC_TINTED, theme)).html,
        paletteProbe,
      );
      const sat = (pal) =>
        Math.max(0, ...pal.flatMap((p) => p.fills.map(saturation)));
      const quietSat = sat(quietPal);
      const tintedSat = sat(tintedPal);
      gates.push(
        gate(
          `2.9: quiet grays less colorful than tinted wheel @ ${theme}`,
          quietSat < tintedSat,
          `quiet ${quietSat.toFixed(2)} / tinted ${tintedSat.toFixed(2)}`,
        ),
      );
      gates.push(
        gate(
          `2.9: tinted muted, not garish @ ${theme}`,
          tintedSat < 0.6,
          `max saturation ${tintedSat.toFixed(2)}`,
        ),
      );
      for (const [scheme, pal] of [
        ["quiet", quietPal],
        ["tinted", tintedPal],
      ]) {
        gates.push(
          gate(
            `2.9: ${scheme} flowchart + pie + C4 all render @ ${theme}`,
            pal.length >= 3 && pal.every((p) => p.fills.length > 0),
            `${pal.length} blocks`,
          ),
        );
        notes.push(
          `2.9 ${scheme} @ ${theme}: ${JSON.stringify(pal.map((p) => p.fills))}`,
        );
      }
    }
  }

  // ── 2.10: custom theme ink must not leak into pinned forest labels ───
  {
    const underFall = await ctx.probe(
      (await ctx.renderScratch(DOC_SCHEME_REFS, "fall")).html,
      paletteProbe,
    );
    const underBuiltin = await ctx.probe(
      (await ctx.renderScratch(DOC_SCHEME_REFS, dark)).html,
      paletteProbe,
    );
    gates.push(
      gate(
        "2.10: forest label ink floor (custom theme)",
        sameSet(underFall[2].textFills, underBuiltin[2].textFills),
        `fall ${underFall[2].textFills} vs builtin ${underBuiltin[2].textFills}`,
      ),
    );
    notes.push(
      `2.10: forest text fills — fall ${JSON.stringify(underFall[2].textFills)}, builtin ${JSON.stringify(underBuiltin[2].textFills)}`,
    );
  }

  // ── 2.12: fixed themes are identical in both libraries, invariant ────
  const FIXED = ["ocean", "mono", "nord", "paper", "charcoal", "light"];
  const fixedPalettes = new Map();
  for (const theme of FIXED) {
    const doc = docFixedTheme(theme);
    const palLight = await ctx.probe((await ctx.renderScratch(doc, light)).html, paletteProbe);
    const palDark = await ctx.probe((await ctx.renderScratch(doc, dark)).html, paletteProbe);
    fixedPalettes.set(theme, { light: palLight, dark: palDark });
    const colorsOf = (p) => [...new Set([...p.fills, ...p.strokes])];
    const mermaid = palLight.find((p) => p.kind === "mermaid");
    const vega = palLight.find((p) => p.kind === "vega-lite");
    if (!mermaid || !vega) {
      gates.push(gate(`2.12: ${theme} renders in both libraries`, false, "missing block"));
      continue;
    }
    const mermaidDark = palDark.find((p) => p.kind === "mermaid");
    const vegaDark = palDark.find((p) => p.kind === "vega-lite");
    gates.push(
      gate(
        `2.12: ${theme} unchanged across app theme (mermaid + vega)`,
        sameSet(colorsOf(mermaid).sort(), colorsOf(mermaidDark).sort()) &&
          sameSet(colorsOf(vega).sort(), colorsOf(vegaDark).sort()),
        "",
      ),
    );
    // "The SAME fixed look in both libraries" — the shared categoryFill
    // palette (pie slices ↔ arc marks). Everything but the painted page
    // and the label ink is series color.
    const seriesOf = (p) =>
      colorsOf(p).filter((c) => c !== p.pageFill && !p.textFills.includes(c));
    const mermaidSeries = seriesOf(mermaid).sort();
    const vegaSeries = seriesOf(vega).sort();
    if (theme === "mono") {
      // Monochrome: no series hues — both libraries stay on the gray ramp
      // (the theme ink is a near-black with a hint of tint; the ramp is
      // what "monochrome" constrains).
      const rampSat = (p) => Math.max(0, ...seriesOf(p).map(saturation));
      gates.push(
        gate(
          "2.12: mono stays monochrome in both libraries",
          rampSat(mermaid) < 0.15 && rampSat(vega) < 0.15,
          `mermaid ramp sat ${rampSat(mermaid).toFixed(2)} / vega ${rampSat(vega).toFixed(2)}`,
        ),
      );
    } else {
      const overlap = mermaidSeries.filter((c) => vegaSeries.includes(c));
      gates.push(
        gate(
          `2.12: ${theme} series palette shared across libraries`,
          mermaidSeries.length >= 2 &&
            vegaSeries.length >= 2 &&
            overlap.length >= 2,
          `mermaid ${JSON.stringify(mermaidSeries)} / vega ${JSON.stringify(vegaSeries)}`,
        ),
      );
    }
    // "every line and label readable" — label ink clears 4.5:1 on the
    // theme's painted page in both libraries (whatever the polarity).
    for (const [lib, pal] of [
      ["mermaid", mermaid],
      ["vega-lite", vega],
    ]) {
      const ink = pal.textFills[0];
      const ok =
        pal.pageFill &&
        ink &&
        contrast(pal.pageFill, ink) >= 4.5;
      gates.push(
        gate(
          `2.12: ${theme} labels readable in ${lib}`,
          Boolean(ok),
          `page ${pal.pageFill} / ink ${ink}`,
        ),
      );
    }
    notes.push(
      `2.12 ${theme}: mermaid ${JSON.stringify(colorsOf(mermaid))} slices ${JSON.stringify(mermaid.slices)} err ${mermaid.error}` +
        ` / vega ${JSON.stringify(colorsOf(vega))} err ${vega.error}`,
    );
  }
  // theme=light must behave exactly like theme=paper (both libraries).
  {
    const lightPal = fixedPalettes.get("light");
    const paperPal = fixedPalettes.get("paper");
    gates.push(
      gate(
        "2.12: theme=light ≡ theme=paper (mermaid)",
        sameSet(
          lightPal.light.find((p) => p.kind === "mermaid").fills,
          paperPal.light.find((p) => p.kind === "mermaid").fills,
        ),
        "",
      ),
    );
    gates.push(
      gate(
        "2.12: theme=light ≡ theme=paper (vega-lite)",
        sameSet(
          lightPal.light.find((p) => p.kind === "vega-lite").fills,
          paperPal.light.find((p) => p.kind === "vega-lite").fills,
        ),
        "",
      ),
    );
  }

  return { gates, notes };
}

/* ────────────────────────── layout geometry ──────────────────────────── */

/** Grid-tiling probe — runs in the browser against the rendered doc. */
export function layoutProbe() {
  const tol = 1.5;
  const out = [];
  for (const grid of document.querySelectorAll(".md-layout-grid")) {
    const cells = [...grid.querySelectorAll(":scope > .md-layout-cell")].map(
      (el) => ({
        rect: el.getBoundingClientRect(),
        borderTop: parseFloat(getComputedStyle(el).borderTopWidth) || 0,
        borderBottom: parseFloat(getComputedStyle(el).borderBottomWidth) || 0,
        borderLeft: parseFloat(getComputedStyle(el).borderLeftWidth) || 0,
        borderRight: parseFloat(getComputedStyle(el).borderRightWidth) || 0,
      }),
    );
    if (cells.length < 2) continue;
    // Group into rows by top edge.
    const rows = [];
    for (const cell of cells) {
      const row = rows.find(
        (r) => Math.abs(r.top - cell.rect.top) < tol,
      );
      if (row) row.cells.push(cell);
      else rows.push({ top: cell.rect.top, cells: [cell] });
    }
    const rowUniform = rows.every((row) =>
      row.cells.every(
        (c) =>
          Math.abs(c.rect.top - row.top) < tol &&
          Math.abs(c.rect.height - row.cells[0].rect.height) < tol,
      ),
    );
    // Shared vertical edges must coincide and never double up.
    let edgesCoincide = true;
    let bordersDoubled = false;
    for (const row of rows) {
      const sorted = [...row.cells].sort((a, b) => a.rect.left - b.rect.left);
      for (let i = 0; i + 1 < sorted.length; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (Math.abs(a.rect.right - b.rect.left) > tol) edgesCoincide = false;
        const single = Math.max(a.borderRight, b.borderLeft, 1);
        if (a.borderRight + b.borderLeft > single * 1.5 + 0.5) {
          bordersDoubled = true;
        }
      }
    }
    out.push({
      cells: cells.length,
      rows: rows.length,
      rowUniform,
      edgesCoincide,
      bordersDoubled,
    });
  }
  return out;
}

/** Math overflow probe — the phantom-scrollbar class, measured in-browser. */
export function mathOverflowProbe() {
  const originals = [...document.querySelectorAll(".viewer-content .katex-block")];
  // Also measure every block right-flushed: edge overhangs (the MathML
  // static-position box, vlist corrections) only become phantom scroll when
  // the formula hugs the right edge — the historically broken case.
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-9999px;top:0;width:800px;";
  document.body.appendChild(host);
  const measured = [];
  for (const b of originals) {
    measured.push({ el: b, label: "doc" });
    const clone = b.cloneNode(true);
    clone.setAttribute("data-align", "right");
    host.appendChild(clone);
    measured.push({ el: clone, label: "right-clone" });
  }
  const out = measured.map(({ el, label }) => {
    const overflow = el.scrollWidth - el.clientWidth;
    // A block either fits (no scroll) or is genuinely over-wide (a wide
    // equation scrolls by a real margin). A 1–2px wiggle is the
    // false-overflow class and must never appear.
    return {
      label,
      align: el.getAttribute("data-align") ?? "center",
      overflow,
      phantom: overflow > 0 && overflow <= 2,
    };
  });
  host.remove();
  return out;
}

export async function layoutChecks(ctx) {
  const gates = [];
  const { html } = await ctx.render("layout", "atom-one-light");
  const grids = await ctx.probe(html, layoutProbe);
  const math = await ctx.probe(html, mathOverflowProbe);
  const phantom = math.filter((m) => m.phantom);
  gates.push(
    gate(
      "2b.3: no phantom math scrollbars (formula that fits never scrolls)",
      phantom.length === 0,
      `${phantom.length} phantom / ${math.length} measured`,
    ),
  );
  gates.push(
    gate("2b.2: bordered grids found", grids.length >= 1, `${grids.length} grid(s)`),
  );
  for (const [i, g] of grids.entries()) {
    gates.push(
      gate(`2b.2: grid ${i + 1} uniform row heights`, g.rowUniform, `${g.rows} rows / ${g.cells} cells`),
    );
    gates.push(gate(`2b.2: grid ${i + 1} edges coincide`, g.edgesCoincide, ""));
    gates.push(
      gate(`2b.2: grid ${i + 1} borders never doubled`, !g.bordersDoubled, ""),
    );
  }
  await ctx.screenshot(html, "renders/layout-geometry");
  return {
    gates,
    notes: [
      `grids: ${JSON.stringify(grids)}`,
      `math-overflow: ${JSON.stringify(math)}`,
    ],
  };
}

/* ────────────────────── cross-engine comparison ───────────────────────── */

/**
 * Recorded engine differences — the calibration list. Keys are
 * `<engine>|<scope> :: <gate>` for gates and
 * `<engine>|probe|<label>.<field>` for structural probe counts. A listed
 * key is reported as an informational delta instead of failing the
 * agreement gate. Only add entries after triaging a divergence as a
 * genuine engine behavior difference — never to silence a real bug, and
 * never silently: the reason text is part of the entry.
 */
export const ENGINE_KNOWN = {
  // Filled by calibration (first dual-engine run). Example:
  // "webkit|structure :: mathchem @ atom-one-light: broken images = 0":
  //   "WebKit resolves naturalWidth differently for sizeless SVG <img> …",
};

function flattenGates(pass) {
  const map = new Map();
  for (const e of pass.entries) {
    for (const g of e.gates) map.set(`${e.id} :: ${g.name}`, g);
  }
  for (const c of pass.comparisons ?? []) {
    map.set(`comparison :: ${c.name}`, c);
  }
  for (const f of pass.checks) {
    for (const g of f.gates) map.set(`${f.id} :: ${g.name}`, g);
  }
  return map;
}

/** Structural probe counts from the structure family's notes (label: {json}). */
function flattenProbes(pass) {
  const map = new Map();
  const structure = pass.checks.find((f) => f.id === "structure");
  for (const note of structure?.notes ?? []) {
    const sep = note.indexOf(": ");
    if (sep < 0) continue;
    const label = note.slice(0, sep);
    try {
      const probe = JSON.parse(note.slice(sep + 2));
      for (const [key, value] of Object.entries(probe)) {
        if (typeof value === "number") map.set(`${label}.${key}`, value);
      }
    } catch {
      // not a probe note
    }
  }
  return map;
}

/**
 * Compare two engine passes. The hard contract (the second-engine pass's
 * whole point): every check shared by both engines must reach the same
 * verdict, and structural probe counts must be equal. Divergences listed
 * in {@link ENGINE_KNOWN} become informational deltas; anything else fails.
 *
 * `perEngine` maps engine name → a pass (`entries`, `checks`,
 * `comparisons`, `renders`). The first key is the reference engine.
 */
export function crossEngineCompare(perEngine) {
  const engines = Object.keys(perEngine);
  const base = engines[0];
  const gates = [];
  const deltas = [];
  const record = (key, values, reason) => {
    deltas.push({ key, values, reason });
  };

  for (const other of engines.slice(1)) {
    const baseGates = flattenGates(perEngine[base]);
    const otherGates = flattenGates(perEngine[other]);
    const baseProbes = flattenProbes(perEngine[base]);
    const otherProbes = flattenProbes(perEngine[other]);

    const divergent = [];
    for (const [key, g] of baseGates) {
      const o = otherGates.get(key);
      // Keys absent on one side are scope differences (the WebKit pass runs
      // a subset of the matrix) — nothing to agree about.
      if (!o || o.pass === g.pass) continue;
      const values = `${base}: ${g.pass ? "pass" : "FAIL"} / ${other}: ${o.pass ? "pass" : "FAIL"}`;
      const known = ENGINE_KNOWN[`${other}|${key}`];
      if (known === undefined) {
        divergent.push(key);
        record(`${other}|${key}`, values, "unrecorded — triage as real bug or add to ENGINE_KNOWN");
      } else {
        record(`${other}|${key}`, values, known);
      }
    }
    gates.push(
      gate(
        `${base} vs ${other}: shared checks agree`,
        divergent.length === 0,
        divergent.length ? divergent.slice(0, 5).join("; ") : `${baseGates.size - [...baseGates.keys()].filter((k) => !otherGates.has(k)).length} shared`,
      ),
    );

    const probeDivergent = [];
    for (const [key, value] of baseProbes) {
      const otherValue = otherProbes.get(key);
      if (otherValue === undefined || otherValue === value) continue;
      const values = `${base}: ${value} / ${other}: ${otherValue}`;
      const known = ENGINE_KNOWN[`${other}|probe|${key}`];
      if (known === undefined) {
        probeDivergent.push(`${key} (${values})`);
        record(`${other}|probe|${key}`, values, "unrecorded — triage as real bug or add to ENGINE_KNOWN");
      } else {
        record(`${other}|probe|${key}`, values, known);
      }
    }
    gates.push(
      gate(
        `${base} vs ${other}: structural counts equal`,
        probeDivergent.length === 0,
        probeDivergent.length ? probeDivergent.slice(0, 5).join("; ") : `${baseProbes.size} probe values`,
      ),
    );
  }
  return { gates, deltas };
}
