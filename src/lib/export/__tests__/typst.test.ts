import { describe, expect, it } from "vitest";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import taskLists from "markdown-it-task-lists";
import { generateTypst } from "../typst/generate";
import { escapeStringLiteral, stringLiteral, textLiteral } from "../typst/esc";

// Same base plugin set as the ODT/DOCX harnesses (odt-harness.ts), so the
// token shapes match the production render pipeline.
const md = new MarkdownIt({ html: true }).use(footnote).use(taskLists);

async function render(src: string): Promise<string> {
  return (await generateTypst(md.parse(src, {}))).main;
}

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
  it("maps headings 1-6 with string-literal content", async () => {
    expect(await render("# Title")).toBe('= #"Title"');
    expect(await render('### Deep "quote"')).toBe('=== #"Deep \\"quote\\""');
    expect(await render("###### Six")).toBe('====== #"Six"');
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
      '#quote(block: true)[\n  #"one"\n\n  #"two"\n]',
    );
    // Two separate quotes stay separate blocks.
    expect(await render("> one\n\n> two")).toBe(
      '#quote(block: true)[\n  #"one"\n]\n\n#quote(block: true)[\n  #"two"\n]',
    );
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
    expect(await render("- [ ] todo\n- [x] done")).toBe(
      '#list(\n  tight: true,\n  [#"☐ "#"todo"],\n  [#"☑ "#"done"],\n)',
    );
  });
});

describe("renderTokens — code", () => {
  it("maps fenced code with its language", async () => {
    expect(await render("```rs\nfn main() {}\n```")).toBe(
      `#raw("fn main() {}\n", block: true, lang: "rs")`,
    );
  });

  it("maps indented code blocks without a language", async () => {
    expect(await render("    x = 1\n")).toBe(`#raw("x = 1\n", block: true)`);
  });
});

describe("renderTokens — mixed document", () => {
  it("joins blocks with blank lines", async () => {
    expect(await render("# T\n\npara\n\n- a")).toBe(
      '= #"T"\n\n#"para"\n\n#list(\n  tight: true,\n  [#"a"],\n)',
    );
  });
});
