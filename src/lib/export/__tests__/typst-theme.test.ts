// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateTypst } from "../typst/generate";
import {
  DEFAULT_THEME,
  buildPreamble,
  markerFromContent,
  parseLinearGradient,
  sampleNeutralTheme,
  sampleTheme,
  type ThemeSample,
} from "../typst/theme";

// vitest's CSS transform returns empty for `*.css?raw` (the production
// Vite pipeline returns the file text — `utils/themes.ts` relies on that
// for theme injection). The neutral-sampling *mechanism* is what these
// tests pin, so the raw module is mocked with the neutral theme's key
// rules (white page, dark ink).
vi.mock("$lib/styles/highlight/printer-friendly.css?raw", () => ({
  default: `#viewer-content { background: #ffffff; color: #1f2328; }
#viewer-content h1 { color: #111111; }`,
}));

/** A sparse viewer with a theme stylesheet — no blockquote/code/etc. */
function mountViewer(css: string): HTMLElement {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  const viewer = document.createElement("div");
  viewer.id = "viewer-content";
  document.body.appendChild(viewer);
  return viewer;
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
});

describe("sampleTheme", () => {
  it("samples every rule target through the probe even in sparse documents", () => {
    // The document contains nothing but the viewer — no h1, no code, no
    // blockquote. The probe supplies all targets.
    const viewer = mountViewer(`
      #viewer-content { background-color: rgb(13, 17, 23); }
      #viewer-content p { color: rgb(201, 209, 217); font-size: 15px; }
      #viewer-content a { color: rgb(88, 166, 255); }
      #viewer-content h1 { font-size: 30px; color: rgb(255, 255, 255); }
      #viewer-content h2 { font-size: 24px; color: rgb(240, 246, 252); }
      #viewer-content code { color: rgb(255, 123, 114); background-color: rgba(110, 118, 129, 0.4); }
      #viewer-content pre { background-color: rgb(22, 27, 34); }
      #viewer-content pre code { color: rgb(201, 209, 217); }
      #viewer-content blockquote p { color: rgb(139, 148, 158); }
      #viewer-content hr { border-top: 1px solid rgb(48, 54, 61); }
    `);
    const sample = sampleTheme(viewer);
    expect(sample.pageFill).toBe("rgb(13, 17, 23)");
    expect(sample.textFill).toBe("rgb(201, 209, 217)");
    expect(sample.textSizePx).toBe(15);
    expect(sample.linkFill).toBe("rgb(88, 166, 255)");
    expect(sample.headingSizesPx[0]).toBe(30);
    expect(sample.headingFills[1]).toBe("rgb(240, 246, 252)");
    expect(sample.codeInlineColor).toBe("rgb(255, 123, 114)");
    expect(sample.codeBlockFill).toBe("rgb(22, 27, 34)");
    expect(sample.quoteFill).toBe("rgb(139, 148, 158)");
    expect(sample.hrStroke).toBe("rgb(48, 54, 61)");
  });

  it("samples the .hljs token palette through probe spans", () => {
    const viewer = mountViewer(
      "#viewer-content { color: rgb(201, 209, 217); }\n" +
        "#viewer-content code.hljs .hljs-keyword { color: rgb(255, 123, 114); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.hljsColors["hljs-keyword"]).toBe("rgb(255, 123, 114)");
    // Unstyled classes inherit the theme ink — exactly what the viewer
    // does with unstyled .hljs spans (fidelity over palette defaults).
    expect(sample.hljsColors["hljs-string"]).toBe("rgb(201, 209, 217)");
  });

  it("samples the frontmatter card chrome through the probe", () => {
    const viewer = mountViewer(
      "#viewer-content .frontmatter-card { background-color: rgb(22, 27, 34); border-left-color: rgb(48, 54, 61); }\n" +
        "#viewer-content .skill-badge { background-color: rgb(31, 111, 235); color: rgb(255, 255, 255); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.cardFill).toBe("rgb(22, 27, 34)");
    expect(sample.cardBadgeFill).toBe("rgb(31, 111, 235)");
    expect(sample.cardBadgeInk).toBe("rgb(255, 255, 255)");
    expect(sample.cardStroke).toBe("rgb(48, 54, 61)");
  });

  it("samples the table rules and header shading", () => {
    const viewer = mountViewer(
      "#viewer-content table td { border: 2px solid rgb(1, 2, 3); }\n" +
        "#viewer-content table th { background: rgb(9, 8, 7); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.tableStroke).toBe("rgb(1, 2, 3)");
    expect(sample.tableStrokeWidthPx).toBe(2);
    expect(sample.tableHeaderFill).toBe("rgb(9, 8, 7)");
  });

  it("samples compound hljs classes through real CSS selectors", () => {
    const viewer = mountViewer(
      "#viewer-content .hljs-title.function_ { color: rgb(1, 2, 3); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.hljsColors["hljs-title.function_"]).toBe("rgb(1, 2, 3)");
  });

  it("samples the viewer's body/code font stacks", () => {
    const viewer = mountViewer(
      "#viewer-content p { font-family: Cantarell, sans-serif; }\n" +
        '#viewer-content pre code { font-family: "DejaVu Sans Mono", monospace; }',
    );
    const sample = sampleTheme(viewer);
    expect(sample.bodyFont).toContain("Cantarell");
    expect(sample.codeFont).toContain("DejaVu Sans Mono");
  });

  it("samples heading rules and emits show-rule lines", () => {
    const viewer = mountViewer(
      "#viewer-content h1 { border-bottom: 2px solid rgb(4, 5, 6); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.headingBorders[0]).toEqual({
      color: "rgb(4, 5, 6)",
      widthPx: 2,
    });
    const preamble = buildPreamble(sample);
    expect(preamble).toContain(
      "#show heading.where(level: 1): it => [#it#v(0.35em)#line(",
    );
    expect(preamble).toContain("stroke: 1.50pt + rgb(4, 5, 6)");
  });

  it("emits the emph show rule with an interpolated body", () => {
    // `[it.body]` in the trailing call block renders the literal text
    // "it.body" (that block is markup) — the body must be `#it.body`.
    const preamble = buildPreamble(DEFAULT_THEME);
    expect(preamble).toContain("[#it.body]");
    expect(preamble).not.toContain("[it.body]");
  });

  it("emits a generic-free body font list in the text set rule", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      bodyFont: '"Inter", sans-serif',
    };
    const preamble = buildPreamble(sample);
    // Generics must never reach Typst (they match literally → serif
    // fallback); concrete names are kept as a font list.
    expect(preamble).toContain('#set text(font: ("Inter"), size:');
    expect(preamble).not.toContain("sans-serif");
  });

  it("removes the probe afterwards", () => {
    const viewer = mountViewer("");
    sampleTheme(viewer);
    expect(viewer.children).toHaveLength(0);
  });

  it("falls back to the body background and defaults without a viewer", () => {
    document.body.style.backgroundColor = "rgb(1, 2, 3)";
    const sample = sampleTheme();
    expect(sample.pageFill).toBe("rgb(1, 2, 3)");
    // jsdom resolves the UA default ink to rgb() notation — same color.
    expect(sample.textFill).toBe("rgb(0, 0, 0)");
    expect(sample.textSizePx).toBe(DEFAULT_THEME.textSizePx);
  });

  it("keeps transparent code backgrounds as transparent", () => {
    const viewer = mountViewer("");
    expect(sampleTheme(viewer).codeBlockFill).toBe("rgba(0, 0, 0, 0)");
  });

  it("samples the quote card chrome and fill", () => {
    const viewer = mountViewer(`
      #viewer-content blockquote {
        background-color: rgba(255, 255, 255, 0.55);
        border-left: 4px solid rgb(232, 242, 250);
        border-radius: 12px;
        padding: 12px 18px;
      }
    `);
    const sample = sampleTheme(viewer);
    expect(sample.quoteCardFill).toBe("rgba(255, 255, 255, 0.55)");
    expect(sample.quoteBarFill).toBe("rgb(232, 242, 250)");
    expect(sample.quoteBarWidthPx).toBe(4);
    expect(sample.quoteChrome.insetXPx).toBe(18);
    expect(sample.quoteChrome.insetYPx).toBe(12);
  });

  it("samples the code pane chrome from pre", () => {
    const viewer = mountViewer(`
      #viewer-content pre {
        background-color: rgb(231, 242, 248);
        border-top: 1px solid rgb(211, 227, 238);
        padding: 16px;
      }
    `);
    const sample = sampleTheme(viewer);
    expect(sample.codeBlockFill).toBe("rgb(231, 242, 248)");
    expect(sample.codeChrome.stroke).toBe("rgb(211, 227, 238)");
    expect(sample.codeChrome.strokeWidthPx).toBe(1);
    expect(sample.codeChrome.insetXPx).toBe(16);
    expect(sample.codeChrome.insetYPx).toBe(16);
  });
});

describe("parseLinearGradient", () => {
  it("maps CSS angles to Typst angles at emission (90deg CSS = 0 Typst)", () => {
    const parsed = parseLinearGradient(
      "linear-gradient(90deg, rgb(242, 248, 251) 0%, rgb(43, 127, 191) 100%)",
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.angleCssDeg).toBe(90);
    expect(parsed?.stops).toEqual([
      { color: "rgb(242, 248, 251)", pos: 0 },
      { color: "rgb(43, 127, 191)", pos: 100 },
    ]);
  });

  it("distributes missing stop positions per CSS rules", () => {
    const parsed = parseLinearGradient(
      "linear-gradient(to right, red, white 50%, blue)",
    );
    expect(parsed?.stops).toEqual([
      { color: "red", pos: 0 },
      { color: "white", pos: 50 },
      { color: "blue", pos: 100 },
    ]);
    const runs = parseLinearGradient(
      "linear-gradient(to right, red 25%, white, pink, blue 75%)",
    );
    // Explicit runs still pad to 0%/100% (Typst's rule + CSS's solid
    // extension): red 0, red 25, white 41.67, pink 58.33, blue 75, blue 100.
    const positions = runs?.stops.map((s) => s.pos) ?? [];
    expect(positions).toHaveLength(6);
    expect(positions[0]).toBe(0);
    expect(positions[1]).toBe(25);
    expect(positions[2]).toBeCloseTo(41.67, 1);
    expect(positions[3]).toBeCloseTo(58.33, 1);
    expect(positions[4]).toBe(75);
    expect(positions[5]).toBe(100);
  });

  it("pads the ends so Typst's 0%/100% rule matches CSS's solid extension", () => {
    const parsed = parseLinearGradient(
      "linear-gradient(90deg, red 25%, blue 75%)",
    );
    expect(parsed?.stops).toEqual([
      { color: "red", pos: 0 },
      { color: "red", pos: 25 },
      { color: "blue", pos: 75 },
      { color: "blue", pos: 100 },
    ]);
  });

  it("rejects anything it cannot translate faithfully", () => {
    expect(parseLinearGradient("radial-gradient(red, blue)")).toBeNull();
    expect(
      parseLinearGradient("linear-gradient(90deg, red 10px, blue)"),
    ).toBeNull();
    expect(parseLinearGradient("linear-gradient(90deg, red)")).toBeNull();
    expect(parseLinearGradient("none")).toBeNull();
  });
});

describe("markerFromContent", () => {
  it("resolves quotes, escapes and the separator space", () => {
    expect(markerFromContent('"❄ "')).toBe("❄");
    expect(markerFromContent("'🌸 '")).toBe("🌸");
    expect(markerFromContent('"\\2744 "')).toBe("❄");
    expect(markerFromContent('"\\2744\\a0"')).toBe("❄");
  });

  it("returns null for non-string content", () => {
    expect(markerFromContent("none")).toBeNull();
    expect(markerFromContent("normal")).toBeNull();
    expect(markerFromContent("")).toBeNull();
    expect(markerFromContent(undefined)).toBeNull();
    expect(markerFromContent("counter(item)")).toBeNull();
  });
});

describe("sampleNeutralTheme", () => {
  /** The live theme stylesheet (utils/theme-css.ts injects id="hljs-theme"). */
  function mountLiveTheme(css: string): HTMLStyleElement {
    const style = document.createElement("style");
    style.id = "hljs-theme";
    style.textContent = css;
    document.head.appendChild(style);
    return style;
  }

  const DARK_THEME = `
    #viewer-content { background-color: rgb(13, 17, 23); }
    #viewer-content p { color: rgb(201, 209, 217); }
    #viewer-content h1 { color: rgb(230, 237, 243); }
  `;

  it("samples the neutral look although the live theme is dark", async () => {
    mountLiveTheme(DARK_THEME);
    const viewer = mountViewer("");
    const sample = await sampleNeutralTheme(viewer);
    // Printer Friendly / Neutral: white page, dark ink — the dark live
    // theme must not leak into the sample.
    expect(sample.pageFill).toBe("rgb(255, 255, 255)");
    expect(sample.textFill).toBe("rgb(31, 35, 40)");
    expect(sample.headingFills[0]).not.toBe("rgb(230, 237, 243)");
  });

  it("restores the live theme afterwards (same position, no leftover override)", async () => {
    const before = document.createElement("style");
    before.textContent = "body { color: red; }";
    document.head.appendChild(before);
    const live = mountLiveTheme(DARK_THEME);
    const after = document.createElement("style");
    after.textContent = "body { color: blue; }";
    document.head.appendChild(after);

    const viewer = mountViewer("");
    await sampleNeutralTheme(viewer);
    expect(document.getElementById("typst-neutral-sample")).toBeNull();
    // Re-inserted at its exact cascade position: before the sheet that
    // followed it.
    expect(live.nextElementSibling).toBe(after);
    // The live theme is in effect again: the next sample is dark.
    expect(sampleTheme(viewer).pageFill).toBe("rgb(13, 17, 23)");
  });

  it("leaves other head content untouched when there is no live theme", async () => {
    const other = document.createElement("style");
    other.textContent = "body { color: red; }";
    document.head.appendChild(other);
    const viewer = mountViewer("");
    await sampleNeutralTheme(viewer);
    expect(document.head.contains(other)).toBe(true);
    expect(document.getElementById("hljs-theme")).toBeNull();
    expect(document.getElementById("typst-neutral-sample")).toBeNull();
  });

  it("works without a live theme stylesheet at all", async () => {
    const viewer = mountViewer("");
    const sample = await sampleNeutralTheme(viewer);
    expect(sample.pageFill).toBe("rgb(255, 255, 255)");
    expect(document.getElementById("typst-neutral-sample")).toBeNull();
  });
});

describe("buildPreamble", () => {
  it("pins A4/10mm and paints the page fill full-bleed", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      pageFill: "rgb(13, 17, 23)",
      textFill: "rgb(201, 209, 217)",
      textSizePx: 16,
    };
    const preamble = buildPreamble(sample);
    expect(preamble).toContain(
      '#set page(paper: "a4", margin: 10mm, fill: rgb(13, 17, 23))',
    );
    expect(preamble).toContain(
      "#set text(size: 12.00pt, fill: rgb(201, 209, 217))",
    );
  });

  it("pins inline raw to the sampled code font stack", () => {
    // `#raw` (inline code) would otherwise keep Typst's built-in raw font,
    // so one document carried two mono families — inline code in one, code
    // blocks and error blocks in another (the review runner's 9.1 gate).
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      codeFont: '"Liberation Mono", "DejaVu Sans Mono", monospace',
    };
    const preamble = buildPreamble(sample);
    expect(preamble).toContain(
      '#show raw: set text(font: ("Liberation Mono", "DejaVu Sans Mono"))',
    );
  });

  it("emits heading, code, quote, link and hr rules", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      linkFill: "rgb(88, 166, 255)",
      headingSizesPx: [30, 24, 20, 17, 15, 13],
      headingFills: Array(6).fill("rgb(240, 246, 252)"),
      codeInlineFill: "rgba(110, 118, 129, 0.4)",
      codeBlockFill: "rgb(22, 27, 34)",
      quoteFill: "rgb(139, 148, 158)",
      hrStroke: "rgb(48, 54, 61)",
    };
    const preamble = buildPreamble(sample);
    expect(preamble).toContain("#show link: set text(fill: rgb(88, 166, 255))");
    expect(preamble).toContain(
      "#show heading.where(level: 1): set text(size: 22.50pt, fill: rgb(240, 246, 252))",
    );
    expect(preamble).toContain("fill: rgb(110, 118, 129, 40%)");
    expect(preamble).toContain("#show raw.where(block: true): it => block(");
    expect(preamble).toContain(
      "#show quote.where(block: true): set text(fill: rgb(139, 148, 158))",
    );
    expect(preamble).toContain("#set line(stroke: rgb(48, 54, 61))");
  });

  it("omits rules for transparent colors", () => {
    const preamble = buildPreamble(DEFAULT_THEME);
    expect(preamble).not.toContain("raw.where(block: false): it => box");
    expect(preamble).not.toContain("raw.where(block: true): it => block");
  });

  it("keeps the bare page for headerFooter none (the default)", () => {
    const preamble = buildPreamble(DEFAULT_THEME);
    expect(preamble).toContain(
      '#set page(paper: "a4", margin: 10mm, fill: rgb("#ffffff"))',
    );
  });

  it("emits the page-number footer for headerFooter pages", () => {
    const preamble = buildPreamble(DEFAULT_THEME, { headerFooter: "pages" });
    expect(preamble).toContain(
      '#set page(paper: "a4", margin: (x: 10mm, top: 10mm, bottom: 16mm)',
    );
    expect(preamble).toContain(
      'footer: context align(center, text(size: 8pt, fill: rgb("#000000"))[#counter(page).display() / #counter(page).final().first()])',
    );
    expect(preamble).not.toContain("header: context");
  });

  it("emits the title/date header and page numbers for headerFooter full", () => {
    const preamble = buildPreamble(DEFAULT_THEME, {
      headerFooter: "full",
      title: 'Say "hi"',
    });
    expect(preamble).toContain("margin: (x: 10mm, top: 18mm, bottom: 16mm)");
    // The title is a string literal (contract §1) — quotes escaped.
    expect(preamble).toContain('[#"Say \\"hi\\""]');
    // The date goes through the injectable clock (contract §6).
    expect(preamble).toContain(
      '#datetime.today().display("[year]-[month]-[day]")',
    );
    expect(preamble).toContain("header: context grid(columns: (1fr, auto)");
    expect(preamble).toContain("footer: context align(center");
    // Furniture ink follows the theme text fill.
    const dark: ThemeSample = {
      ...DEFAULT_THEME,
      textFill: "rgb(201, 209, 217)",
    };
    expect(buildPreamble(dark, { headerFooter: "full", title: "T" })).toContain(
      "text(size: 8pt, fill: rgb(201, 209, 217))",
    );
  });

  it("emits gradient heading bars as their static first frame", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      headingBars: [
        {
          stops: [
            { color: "#f2f8fb", pos: 0 },
            { color: "#2b7fbf", pos: 100 },
          ],
          angleDeg: 0,
          heightPx: 3,
        },
        ...(Array(5).fill(null) as Array<null>),
      ],
    };
    const preamble = buildPreamble(sample);
    expect(preamble).toContain(
      '#show heading.where(level: 1): it => [#it#v(0.35em)#line(length: 100%, stroke: 2.25pt + gradient.linear((rgb("#f2f8fb"), 0.00%), (rgb("#2b7fbf"), 100.00%), angle: 0.00deg))]',
    );
  });

  it("zeroes the quote's built-in padding when the card carries its own", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      quoteChrome: {
        ...DEFAULT_THEME.quoteChrome,
        insetXPx: 18,
        insetYPx: 12,
      },
    };
    expect(buildPreamble(sample)).toContain(
      "#show quote.where(block: true): set pad(x: 0pt)",
    );
    expect(buildPreamble(DEFAULT_THEME)).not.toContain("set pad(");
  });

  it("emits themed bullet markers as string literals", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      bulletMarker: "❄",
      bulletMarkerFill: "rgb(43, 127, 191)",
    };
    expect(buildPreamble(sample)).toContain(
      '#set list(marker: text(fill: rgb(43, 127, 191), font: ("__symbols__"))[#"❄"])',
    );
    expect(buildPreamble(DEFAULT_THEME)).not.toContain("#set list(marker:");
  });

  it("emits accent inks for strong/em only when they differ from body ink", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      textFill: "rgb(31, 41, 55)",
      strongFill: "rgb(43, 127, 191)",
      emFill: "rgb(120, 130, 140)",
    };
    const preamble = buildPreamble(sample);
    expect(preamble).toContain(
      "#show strong: set text(fill: rgb(43, 127, 191))",
    );
    expect(preamble).toContain(
      'font: ("__italic__"), fill: rgb(120, 130, 140)',
    );
    // Unstyled accents inherit the body ink — no rule then.
    const plain: ThemeSample = {
      ...DEFAULT_THEME,
      textFill: "rgb(31, 41, 55)",
      strongFill: "rgb(31, 41, 55)",
    };
    expect(buildPreamble(plain)).not.toContain("#show strong:");
  });

  it("emits per-level heading fonts and tracking", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      bodyFont: "Inter, sans-serif",
      headingFills: Array(6).fill("rgba(0, 0, 0, 0)"),
      headingFonts: [
        'Georgia, "Times New Roman", serif',
        ...(Array(5).fill("") as string[]),
      ],
      headingTrackingPx: [0.8, 0, 0, 0, 0, 0],
    };
    const preamble = buildPreamble(sample);
    // Generics are stripped (never reach Typst); tracking is px→pt.
    expect(preamble).toContain(
      '#show heading.where(level: 1): set text(size: 24.00pt, font: ("Georgia", "Times New Roman"), tracking: 0.60pt)',
    );
    // Same stack as the body font → no redundant heading font rule.
    const same: ThemeSample = {
      ...DEFAULT_THEME,
      bodyFont: "Georgia, serif",
      headingFills: Array(6).fill("rgba(0, 0, 0, 0)"),
      headingFonts: Array(6).fill("Georgia, serif"),
    };
    expect(buildPreamble(same)).toContain(
      "#show heading.where(level: 1): set text(size: 24.00pt)",
    );
  });
});

describe("generateTypst preamble composition", () => {
  it("prefixes the preamble to the body", async () => {
    const doc = await generateTypst([], { preamble: "#set page(fill: red)" });
    expect(doc.main).toBe("#set page(fill: red)\n\n");
  });
});
