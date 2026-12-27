import { describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import taskLists from "markdown-it-task-lists";
import mark from "markdown-it-mark";
import { generateTypst } from "../typst/generate";
import { escapeStringLiteral, stringLiteral, textLiteral } from "../typst/esc";
import { cssColorToTypst } from "../typst/inline";

// images.ts reads fileState for relative image paths — neutral here.
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));

// Deterministic code highlighting: every span is plain text.
vi.mock("../highlight", () => ({
  HLJS_COLORS: { "hljs-keyword": "#d73a49" },
  hljsToSpans: (code: string) => [{ text: code, color: null }],
  highlightToLines: (code: string) =>
    code
      .replace(/\n+$/, "")
      .split("\n")
      .map((line) => (line ? [{ text: line, color: null }] : [])),
}));

// Same base plugin set as the ODT/DOCX harnesses (odt-harness.ts), so the
// token shapes match the production render pipeline.
const md = new MarkdownIt({ html: true })
  .use(footnote)
  .use(taskLists)
  .use(mark);

async function render(src: string): Promise<string> {
  return (await generateTypst(md.parse(src, {}))).main;
}

/** A real 1×1 PNG (69 bytes) for image-embedding tests. */
const PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

describe("esc", () => {
  it("escapes only backslashes and quotes", () => {
    expect(escapeStringLiteral('a \\ "b" // c /* d */ -- $ @ < >')).toBe(
      'a \\\\ \\"b\\" // c /* d */ -- $ @ < >',
    );
  });

  it("wraps literals in the right form", () => {
    expect(stringLiteral('say "hi"')).toBe('"say \\"hi\\""');
    expect(textLiteral('say "hi"')).toBe('#"say \\"hi\\""');
  });
});

describe("renderTokens — blocks", () => {
  it("maps headings 1-6 with string-literal content and slug labels", async () => {
    expect(await render("# Title")).toBe('= #"Title" <title>');
    expect(await render('### Deep "quote"')).toBe(
      '=== #"Deep \\"quote\\"" <deep-quote>',
    );
    expect(await render("###### Six")).toBe('====== #"Six" <six>');
  });

  it("keeps comment and smart-punctuation syntax inert in text", async () => {
    expect(await render("Use C:\\tmp // and /* x */ -- ok")).toBe(
      '#"Use C:\\\\tmp // and /* x */ -- ok"',
    );
  });

  it("turns softbreaks into spaces", async () => {
    expect(await render("one\ntwo")).toBe('#"one" #"two"');
  });

  it("maps horizontal rules", async () => {
    expect(await render("---")).toBe("#line(length: 100%)");
  });

  it("maps blockquotes, indenting inner blocks", async () => {
    // (A blank line without `>` ends the quote — `>` keeps it one quote.)
    expect(await render("> one\n>\n> two")).toBe(
      '#block(stroke: (left: 3.00pt + rgb("#808080")))[\n  #quote(block: true)[\n    #"one"\n\n    #"two"\n  ]\n]',
    );
    // Two separate quotes stay separate blocks.
    expect(await render("> one\n\n> two")).toBe(
      '#block(stroke: (left: 3.00pt + rgb("#808080")))[\n  #quote(block: true)[\n    #"one"\n  ]\n]\n\n#block(stroke: (left: 3.00pt + rgb("#808080")))[\n  #quote(block: true)[\n    #"two"\n  ]\n]',
    );
  });

  it("draws the quote rule from the theme sample", async () => {
    const out = await generateTypst(md.parse("> one", {}), {
      quoteBar: { fill: "#123456", widthPx: 8 },
    });
    expect(out.main).toContain('stroke: (left: 6.00pt + rgb("#123456"))');
  });

  it("renders the quote as a themed card (fill, radius, padding)", async () => {
    // Winter.css: frosted-glass card with a thicker ice bar.
    const out = await generateTypst(md.parse("> one", {}), {
      quoteCard: { fill: "rgba(255, 255, 255, 0.55)" },
      quoteBar: { fill: "#e8f2fa", widthPx: 4 },
      quoteChrome: {
        stroke: "rgba(0, 0, 0, 0)",
        strokeWidthPx: 0,
        radiusPx: 12,
        insetXPx: 18,
        insetYPx: 12,
      },
    });
    expect(out.main).toContain(
      '#block(fill: rgb(255, 255, 255, 55%), stroke: (left: 3.00pt + rgb("#e8f2fa")), radius: 9.00pt, inset: (x: 13.50pt, y: 9.00pt))[',
    );
  });

  it("borders every quote side when the theme does", async () => {
    // No left bar (border-left is the box border here): all four sides
    // take the box stroke.
    const out = await generateTypst(md.parse("> one", {}), {
      quoteBar: { fill: "rgba(0, 0, 0, 0)", widthPx: 0 },
      quoteChrome: {
        stroke: "#d0d7de",
        strokeWidthPx: 1,
        radiusPx: 0,
        insetXPx: 0,
        insetYPx: 0,
      },
    });
    expect(out.main).toContain(
      'stroke: (left: 0.75pt + rgb("#d0d7de"), top: 0.75pt + rgb("#d0d7de"), right: 0.75pt + rgb("#d0d7de"), bottom: 0.75pt + rgb("#d0d7de"))',
    );
  });

  it("draws gradient hr bars as their static first frame", async () => {
    const out = await generateTypst(md.parse("---", {}), {
      hrBar: {
        stops: [
          { color: "rgb(242, 248, 251)", pos: 0 },
          { color: "rgb(43, 127, 191)", pos: 25 },
          { color: "rgb(242, 248, 251)", pos: 100 },
        ],
        angleDeg: 0,
        heightPx: 3,
      },
    });
    expect(out.main).toContain(
      "#line(length: 100%, stroke: 2.25pt + gradient.linear(" +
        "(rgb(242, 248, 251), 0.00%), (rgb(43, 127, 191), 25.00%), " +
        "(rgb(242, 248, 251), 100.00%), angle: 0.00deg))",
    );
  });
});

describe("renderTokens — marks", () => {
  it("maps ==highlight== to a themed highlight", async () => {
    expect(await render("==hi==")).toBe(
      '#highlight(fill: rgb("#ffff00"))[#text(fill: rgb("#000000"))[#"hi"]]',
    );
  });

  it("maps <mark> to the same wrapper", async () => {
    expect(await render("<mark>hi</mark>")).toBe(
      '#highlight(fill: rgb("#ffff00"))[#text(fill: rgb("#000000"))[#"hi"]]',
    );
  });

  it("keeps the mark's own ink in dark themes", async () => {
    // The mark must not inherit the theme text ink (white-on-yellow bug).
    const out = await generateTypst(md.parse("==hi==", {}), {
      mark: { fill: "rgb(255, 255, 0)", ink: "rgb(0, 0, 0)" },
    });
    expect(out.main).toContain("#highlight(fill: rgb(255, 255, 0))");
    expect(out.main).toContain("#text(fill: rgb(0, 0, 0))");
  });
});

describe("renderTokens — lists", () => {
  it("maps bullet lists", async () => {
    expect(await render("- a\n- b")).toBe(
      '#list(\n  tight: true,\n  [#"a"],\n  [#"b"],\n)',
    );
  });

  it("maps nested lists inside items", async () => {
    expect(await render("- parent\n  - child")).toBe(
      '#list(\n  tight: true,\n  [\n    #"parent"\n    #list(\n      tight: true,\n      [#"child"],\n    )\n  ],\n)',
    );
  });

  it("maps ordered lists with their start number", async () => {
    expect(await render("5. five\n6. six")).toBe(
      '#enum(\n  start: 5,\n  tight: true,\n  [#"five"],\n  [#"six"],\n)',
    );
  });

  it("marks loose lists with tight: false", async () => {
    expect(await render("- a\n\n- b")).toBe(
      '#list(\n  tight: false,\n  [#"a"],\n  [#"b"],\n)',
    );
  });

  it("maps task lists to checkbox glyphs", async () => {
    // All-task lists carry no marker at all (the app: `list-style: none`
    // on task items) — `marker: []` is Typst's "no glyph".
    expect(await render("- [ ] todo\n- [x] done")).toBe(
      '#list(\n  tight: true,\n  marker: [],\n  [#text(font: ("__symbols__"))[#"☐ "]#"todo"],\n  [#text(font: ("__symbols__"))[#"☑ "]#"done"],\n)',
    );
  });

  it("keeps nested task checkboxes on their own rows", async () => {
    // Parents must not steal nested checkboxes (the Deeply Nested List
    // regression: rows 1-2 showed boxes, the real task rows lost theirs).
    expect(await render("- Level 1\n  - [ ] Level 2\n- [x] Level 3")).toBe(
      '#list(\n  tight: true,\n  [\n    #"Level 1"\n    #list(\n      tight: true,\n      marker: [],\n      [#text(font: ("__symbols__"))[#"☐ "]#"Level 2"],\n    )\n  ],\n  [#text(font: ("__symbols__"))[#"☑ "]#"Level 3"],\n)',
    );
  });

  it("emits the theme's item spacing on lists", async () => {
    // `li { margin-bottom }` (Winter: 0.4em) → list spacing.
    const out = await generateTypst(md.parse("- a", {}), {
      listSpacingPx: 6.4,
    });
    expect(out.main).toContain("spacing: 4.80pt");
  });

  it("blanks numbers on all-task ordered lists", async () => {
    // `enum` has no marker — a numbering function returning empty
    // content is the "no number" equivalent of `marker: []`.
    const out = await generateTypst(md.parse("1. [ ] one\n2. [x] two", {}), {});
    expect(out.main).toContain("numbering: n => []");
  });
});

describe("renderTokens — code", () => {
  it("maps fenced code to a styled highlight block", async () => {
    expect(await render("```rs\nfn main() {}\n```")).toBe(
      "#block(inset: 8pt, radius: 4pt, width: 100%)[\n" +
        '  #text(font: ("DejaVu Sans Mono"), size: 0.9em, fill: rgb("#000000"))[\n' +
        '    #"fn main() {}"\n' +
        "  ]\n" +
        "]",
    );
  });

  it("preserves indentation in indented code blocks", async () => {
    // (The outer 4-space indent is markdown syntax and stripped by the
    // parser — *inner* indentation is what string literals must preserve.)
    expect(await render("```py\nif x:\n    y\n```")).toContain('#"    y"');
  });

  it("renders {source} fences as code blocks, never math or diagrams", async () => {
    for (const [lang, body, needle] of [
      ["math", "\\frac{1}{2}", "frac"],
      ["vega-lite", '{"mark": "point"}', "point"],
      ["smiles", "CCO", "CCO"],
      ["mermaid", "graph LR", "graph LR"],
    ] as const) {
      const out = await render(`\`\`\`${lang} {source}\n${body}\n\`\`\``);
      expect(out).toContain("#block(inset: 8pt, radius: 4pt, width: 100%)");
      expect(out).toContain(needle);
      expect(out).not.toContain("#align(");
      expect(out).not.toContain('#image("math');
      expect(out).not.toContain("rendering failed");
    }
  });

  it("styles the code pane from the theme's pre chrome", async () => {
    // Winter.css: frosted pane — border, 12px radius, 16px padding.
    const doc = await generateTypst(md.parse("```\nx\n```", {}), {
      code: {
        chrome: {
          stroke: "#d3e3ee",
          strokeWidthPx: 1,
          radiusPx: 12,
          insetXPx: 16,
          insetYPx: 16,
        },
      },
    });
    expect(doc.main).toContain(
      '#block(stroke: 0.75pt + rgb("#d3e3ee"), inset: 12.00pt, radius: 9.00pt, width: 100%)[',
    );
  });
});

describe("renderInline — styles", () => {
  it("maps emphasis and strong", async () => {
    expect(await render("*em* **strong**")).toBe(
      '#emph[#"em"]#" "#strong[#"strong"]',
    );
  });

  it("maps the inline-HTML parity set", async () => {
    expect(await render("x<sup>2</sup><sub>3</sub> <mark>m</mark>")).toBe(
      '#"x"#super[#"2"]#sub[#"3"]#" "#highlight(fill: rgb("#ffff00"))[#text(fill: rgb("#000000"))[#"m"]]',
    );
    expect(await render("<b>x</b> <i>y</i> <u>z</u> <del>w</del>")).toBe(
      '#strong[#"x"]#" "#emph[#"y"]#" "#underline[#"z"]#" "#strike[#"w"]',
    );
    expect(await render("a<br>b")).toBe('#"a"#linebreak()\n#"b"');
    expect(await render("<kbd>Ctrl</kbd>")).toBe(
      '#box(stroke: 0.5pt, radius: 2pt, inset: (x: 3pt, y: 1pt), baseline: 2pt)[#"Ctrl"]',
    );
  });

  it("maps span styles for recognized CSS only", async () => {
    expect(await render('<span style="color: #ff0000">red</span>')).toBe(
      '#text(fill: rgb("#ff0000"))[#"red"]',
    );
    expect(
      await render(
        '<span style="font-weight: bold; text-decoration: underline">x</span>',
      ),
    ).toBe('#strong[#underline[#"x"]]');
    expect(await render('<span style="font-family: Comic">x</span>')).toBe(
      '#"x"',
    );
  });
});

describe("cssColorToTypst", () => {
  it("maps hex, rgb(), rgba(), named colors", () => {
    expect(cssColorToTypst("#abc")).toBe('rgb("#abc")');
    expect(cssColorToTypst("#aabbccdd")).toBe('rgb("#aabbccdd")');
    expect(cssColorToTypst("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
    expect(cssColorToTypst("rgba(1, 2, 3, 0.5)")).toBe("rgb(1, 2, 3, 50%)");
    expect(cssColorToTypst("red")).toBe('rgb("#ff0000")');
    expect(cssColorToTypst("transparent")).toBe("rgb(0, 0, 0, 0)");
  });

  it("rejects colors it cannot translate", () => {
    expect(cssColorToTypst("hsl(1, 2%, 3%)")).toBeNull();
    expect(cssColorToTypst("rgb(1%, 2%, 3%)")).toBeNull();
    expect(cssColorToTypst("var(--x)")).toBeNull();
  });
});

describe("renderInline — links", () => {
  it("maps absolute URLs to #link", async () => {
    expect(await render("[site](https://example.com)")).toBe(
      '#link("https://example.com")[#"site"]',
    );
    expect(await render("[m](mailto:a@b.c)")).toBe(
      '#link("mailto:a@b.c")[#"m"]',
    );
  });

  it("maps #fragment links to heading labels when the slug exists", async () => {
    expect(await render("# Sec\n\n[go](#sec)")).toBe(
      '= #"Sec" <sec>\n\n#link(<sec>)[#"go"]',
    );
    expect(await render("# One\n\n# One\n\n[x](#one)")).toContain(
      "#link(<one>)[",
    );
    expect(await render("# One\n\n# One\n\n[x](#one-1)")).toContain(
      "#link(<one-1>)[",
    );
  });

  it("degrades unusable link targets to underlined text with a warning", async () => {
    for (const [src, warning] of [
      ["[x](#nope)", "matches no heading"],
      ["[x]()", "is empty"],
      ["[x](other.md)", "not an absolute link URL"],
    ] as const) {
      const doc = await generateTypst(md.parse(src, {}));
      expect(doc.main).toBe('#underline[#"x"]');
      expect(doc.warnings.join("\n")).toContain(warning);
    }
  });
});

describe("renderInline — images", () => {
  it("embeds data-URI images as assets at their measured size", async () => {
    const doc = await generateTypst(md.parse(`![alt](${PNG_DATA_URI})`, {}));
    expect(doc.main).toBe(
      '#box(image("image0.png", width: 0.75pt, alt: "alt"))',
    );
    expect(doc.assets).toHaveLength(1);
    expect(doc.assets[0].name).toBe("image0.png");
    expect(doc.assets[0].bytes.length).toBe(69);
  });

  it("rounds images to the theme's img radius", async () => {
    // Winter.css: `img { border-radius: 12px }` → a clipping box.
    const doc = await generateTypst(md.parse(`![alt](${PNG_DATA_URI})`, {}), {
      imgRadiusPx: 12,
    });
    expect(doc.main).toBe(
      '#box(radius: 9.00pt, clip: true, image("image0.png", width: 0.75pt, alt: "alt"))',
    );
  });

  it("frames unresolvable images in the red error box", async () => {
    const doc = await generateTypst(
      md.parse("![oops](https://x.invalid/a.png)", {}),
    );
    expect(doc.main).toBe(
      '#box(stroke: 1pt + rgb(204, 0, 0), fill: rgb(204, 0, 0, 5%), radius: 2pt, inset: 4pt)[#text(fill: rgb(204, 0, 0), size: 0.9em)[#"oops"]]',
    );
    expect(doc.warnings.length).toBeGreaterThan(0);
  });

  it("keeps consecutive images on one line (boxed)", async () => {
    // Bare `#image` block-izes in Typst flow — the squares-on-one-line
    // and inline-SVG-linebreak regressions.
    const doc = await generateTypst(
      md.parse(`![A](${PNG_DATA_URI})\n![B](${PNG_DATA_URI})`, {}),
    );
    expect(doc.main).toBe(
      '#box(image("image0.png", width: 0.75pt, alt: "A")) #box(image("image0.png", width: 0.75pt, alt: "B"))',
    );
  });

  it("renders block-level <img> tags as images", async () => {
    const doc = await generateTypst(
      md.parse(`<img src="${PNG_DATA_URI}" alt="tag" width="200">`, {}),
    );
    expect(doc.main).toBe(
      '#box(image("image0.png", width: 150.00pt, alt: "tag"))',
    );
  });

  it("renders details as an open card (▼ label + body in one block)", async () => {
    const out = await render(
      "<details>\n<summary>Click to expand</summary>\n\nhidden body\n\n</details>",
    );
    // Split shape (blank lines): the label and the body blocks wrap into
    // one card at the closing tag. ▼ = the open state we render, from the
    // embedded symbol subset.
    expect(out).toContain('#text(font: ("__symbols__"))[#"▼ "]');
    expect(out).toContain('#"Click to expand"');
    expect(out).toContain('#"hidden body"');
    expect(out).toContain(
      '#block(stroke: 0.5pt + rgb("#808080"), radius: 4pt, inset: 8pt)[',
    );
  });

  it("renders a swallowed details body from the html block", async () => {
    // No blank line: the body is part of the html block (type 6) and
    // must still render — inside the same card as its summary.
    const out = await render(
      "<details>\n<summary>Click to expand</summary>\nHidden content inside details/summary.\n</details>",
    );
    expect(out).toContain('#"Hidden content inside details/summary."');
    expect(out).toContain('#text(font: ("__symbols__"))[#"▼ "]');
    expect(out).toContain('#"Click to expand"');
  });

  it("resolves explicit custom heading ids for anchor links", async () => {
    // `## Heading {#custom-test-id}` — the app's custom_heading_id plugin
    // stamps the id and anchor keeps it; the export must mirror it or
    // `#custom-test-id` links degrade to plain underlined text.
    const tokens = md.parse(
      "## Custom Heading ID\n\n[Anchor](#custom-test-id)",
      {},
    );
    tokens
      .filter((t) => t.type === "heading_open")
      .forEach((t) => t.attrSet("id", "custom-test-id"));
    const doc = await generateTypst(tokens, {});
    expect(doc.main).toContain("#link(<custom-test-id>)");
    expect(doc.warnings.join("\n")).not.toContain("matches no heading");
  });

  it("keeps headings in re-parsed details bodies labelled for anchors", async () => {
    const doc = await generateTypst(
      md.parse(
        "<details>\n<summary>Open</summary>\n### Hidden heading\nbody\n</details>\n\n[go](#hidden-heading)",
        {},
      ),
      { parseBlocks: (source) => md.parse(source, {}) },
    );
    // The heading inside the html block keeps its label...
    expect(doc.main).toContain('=== #"Hidden heading" <hidden-heading>');
    // ...and the later anchor link targets it instead of degrading.
    expect(doc.main).toContain("#link(<hidden-heading>)");
    expect(doc.warnings.join("\n")).not.toContain("matches no heading");
  });

  it("embeds inline <svg> elements as SVG assets", async () => {
    const doc = await generateTypst(
      md.parse(
        'x <svg width="10" height="10"><rect width="1" height="1"/></svg>',
        {},
      ),
    );
    expect(doc.main).toBe('#"x "#box(image("image0.svg", width: 7.50pt))');
    expect(doc.assets[0].name).toBe("image0.svg");
    expect(new TextDecoder().decode(doc.assets[0].bytes)).toContain("<svg");
  });
});

describe("renderInline — footnotes", () => {
  it("emits the body once and label references after", async () => {
    expect(await render("text[^1] and again[^1]\n\n[^1]: The note.")).toBe(
      '#"text"#footnote[#"The note."] <fn-1>#" and again"#footnote(<fn-1>)',
    );
  });

  it("labels multiple footnotes distinctly", async () => {
    const out = await render("a[^x] b[^y]\n\n[^x]: One.\n\n[^y]: Two.");
    expect(out).toContain('#footnote[#"One."] <fn-1>');
    expect(out).toContain('#footnote[#"Two."] <fn-2>');
  });
});

describe("renderTokens — tables", () => {
  it("maps tables with a repeating header row", async () => {
    expect(await render("| A | B |\n| - | - |\n| 1 | 2 |")).toBe(
      '#table(\n  columns: (1fr, 1fr),\n  stroke: 0.75pt + rgb("#808080"),\n  table.header(\n    [#"A"],\n    [#"B"],\n  ),\n  [#"1"],\n  [#"2"],\n)',
    );
  });

  it("weights fractional columns by content length", async () => {
    // Full page width (fractional tracks) with content-weighted columns —
    // Typst 0.15 has no table `width`; `fr` tracks fill the line. The
    // weights are the css-tables-3 used widths (see ../typst/blocks.ts),
    // normalized to the smallest column.
    expect(await render("| A | BBBBBB |\n| - | - |\n| 1 | 2 |")).toContain(
      "columns: (1fr, 3.33fr)",
    );
  });

  it("maps column alignment from the delimiter row", async () => {
    expect(await render("| A | B |\n| :-: | --: |\n| 1 | 2 |")).toBe(
      '#table(\n  columns: (1fr, 1fr),\n  stroke: 0.75pt + rgb("#808080"),\n  align: (center, end),\n  table.header(\n    [#"A"],\n    [#"B"],\n  ),\n  [#"1"],\n  [#"2"],\n)',
    );
  });

  it("uses a scalar align for single-column tables", async () => {
    expect(await render("| A |\n| :-: |\n| 1 |")).toBe(
      '#table(\n  columns: (1fr,),\n  stroke: 0.75pt + rgb("#808080"),\n  align: center,\n  table.header(\n    [#"A"],\n  ),\n  [#"1"],\n)',
    );
  });

  it("pads ragged rows to the column count", async () => {
    expect(await render("| A | B |\n| - | - |\n| 1 |")).toBe(
      '#table(\n  columns: (1fr, 1fr),\n  stroke: 0.75pt + rgb("#808080"),\n  table.header(\n    [#"A"],\n    [#"B"],\n  ),\n  [#"1"],\n  [],\n)',
    );
  });

  it("renders styled cell content", async () => {
    expect(await render("| A |\n| - |\n| *x* |")).toBe(
      '#table(\n  columns: (1fr,),\n  stroke: 0.75pt + rgb("#808080"),\n  table.header(\n    [#"A"],\n  ),\n  [#emph[#"x"]],\n)',
    );
  });

  it("fits code identifiers in their columns (Smiles attribute table)", async () => {
    // The docs/Smiles.md "All Settable Attributes" table: char-count
    // weights squeezed `explicitHydrogens` into a 63px track and the
    // word overlapped the next column. The css-tables-3 model floors
    // every column at its widest unbreakable run.
    const out = await render(
      "| Attribute | Type | Default | Values | Description |\n" +
        "| --- | --- | --- | --- | --- |\n" +
        "| `explicitHydrogens` | boolean | `true` | `true`, `false` | Show explicit hydrogen atoms |\n" +
        "| `theme` | string | `auto` | `auto`, `light`, `solarized-dark`, `gruvbox-dark` | Color theme (`auto` follows the app theme) |\n" +
        "| `fitToWidth` | boolean | `true` | `true`, `false` | Scale down to the viewer width (`false` keeps the scaled size, scrollable) |",
    );
    const weights = [
      ...(out.match(/columns: \(([^)]*)\)/)?.[1] ?? "").matchAll(/([\d.]+)fr/g),
    ].map((m) => Number(m[1]));
    expect(weights.length).toBe(5);
    const total = weights.reduce((a, b) => a + b, 0);
    const widthPx = (w: number) => (w / total) * 718.11;
    // `explicitHydrogens` (17 chars) and `default` (7 chars) at the
    // real DejaVu Sans Mono advance (0.602em) of a 16px body.
    expect(widthPx(weights[0])).toBeGreaterThanOrEqual(17 * 0.602 * 16);
    expect(widthPx(weights[2])).toBeGreaterThanOrEqual(7 * 0.602 * 16);
  });

  it("shades the header row from the theme sample", async () => {
    const out = await generateTypst(md.parse("| A |\n| - |\n| 1 |", {}), {
      table: { headerFill: "#f0f0f0" },
    });
    expect(out.main).toContain('fill: (x, y) => if y == 0 { rgb("#f0f0f0") }');
  });

  it("omits transparent theme chrome", async () => {
    const out = await generateTypst(md.parse("| A |\n| - |\n| 1 |", {}), {
      table: { stroke: "rgba(0, 0, 0, 0)", headerFill: "rgba(0, 0, 0, 0)" },
    });
    expect(out.main).not.toContain("stroke:");
    expect(out.main).not.toContain("fill: (x, y)");
  });
});

describe("renderTokens — mixed document", () => {
  it("joins blocks with blank lines", async () => {
    expect(await render("# T\n\npara\n\n- a")).toBe(
      '= #"T" <t>\n\n#"para"\n\n#list(\n  tight: true,\n  [#"a"],\n)',
    );
  });
});
