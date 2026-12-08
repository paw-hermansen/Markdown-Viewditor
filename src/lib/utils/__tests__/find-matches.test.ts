import MarkdownIt from "markdown-it";
import { describe, expect, it } from "vitest";

import {
  expandReplacement,
  findMatches,
  type FindOptions,
} from "$lib/utils/find-matches";
import {
  buildVisibleProjection,
  type VisibleProjection,
} from "$lib/utils/visible-projection";

const md = new MarkdownIt({ html: true, linkify: true, typographer: true });

function project(src: string): VisibleProjection {
  return buildVisibleProjection(src, md.parse(src, {}));
}

function find(src: string, query: string, options?: FindOptions) {
  return findMatches(src, project(src), query, options);
}

describe("findMatches — visible-text pass", () => {
  it("finds the Viewer phrase across formatting (the 'some words' case)", () => {
    const r = find("**some** ~~words~~", "some words");
    expect(r.matches).toHaveLength(1);
    const m = r.matches[0];
    expect(m.kind).toBe("text");
    expect([m.from, m.to]).toEqual([2, 16]);
    // Replace consumes both half-covered elements: no orphan markers.
    expect([m.expandFrom, m.expandTo]).toEqual([0, 18]);
    expect(m.line).toBe(1);
  });

  it("keeps markers when the match sits inside one element", () => {
    const r = find("**bold**", "bold");
    expect(r.matches).toHaveLength(1);
    const m = r.matches[0];
    expect([m.from, m.to]).toEqual([2, 6]);
    expect([m.expandFrom, m.expandTo]).toEqual([2, 6]);
  });

  it("treats whitespace flexibly, like the Viewer", () => {
    expect(find("some  words", "some words").matches).toHaveLength(1);
    expect(find("some\nwords", "some words").matches).toHaveLength(1);
  });

  it("never matches across paragraphs or images", () => {
    expect(find("one\n\ntwo", "one two").matches).toHaveLength(0);
    expect(find("one\n\ntwo", "one").matches).toHaveLength(1);
    expect(find("and ![alt](img.png) now", "and now").matches).toHaveLength(0);
    expect(find("and ![alt](img.png) now", "and").matches).toHaveLength(1);
  });
});

describe("findMatches — literal source pass", () => {
  it("finds markdown syntax the Viewer cannot show", () => {
    const r = find("**bold**", "**bold**");
    expect(r.matches).toHaveLength(1);
    const m = r.matches[0];
    expect(m.kind).toBe("source");
    expect([m.from, m.to]).toEqual([0, 8]);
    expect([m.expandFrom, m.expandTo]).toEqual([0, 8]);
  });

  it("dedupes what both passes find into one text match", () => {
    const r = find("**bold**", "bold");
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0].kind).toBe("text");
  });

  it("degrades to literal matches without a projection", () => {
    const src = "**bold**";
    const r = findMatches(src, null, "bold");
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0].kind).toBe("source");
  });

  it("prefers the text match when passes overlap", () => {
    // Handcrafted projection: the middle source char is not visible text.
    const projection: VisibleProjection = {
      text: "ab",
      spans: [
        { start: 0, end: 1 },
        { start: 2, end: 3 },
      ],
      pairs: [],
      regions: [{ start: 0, end: 3 }],
    };
    const r = findMatches("aab", projection, "ab");
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0].kind).toBe("text");
    expect([r.matches[0].from, r.matches[0].to]).toEqual([0, 3]);
  });
});

describe("findMatches — options", () => {
  it("is case-insensitive unless asked otherwise", () => {
    expect(find("Some text", "some").matches).toHaveLength(1);
    expect(
      find("Some text", "some", { caseSensitive: true }).matches,
    ).toHaveLength(0);
  });

  it("honors whole-word matching", () => {
    expect(find("before forest", "for").matches).toHaveLength(2);
    expect(
      find("before forest", "for", { wholeWord: true }).matches,
    ).toHaveLength(0);
    expect(find("for you", "for", { wholeWord: true }).matches).toHaveLength(1);
  });

  it("reports line numbers", () => {
    const r = find("a\nb\nmatch here", "match");
    expect(r.matches[0].line).toBe(3);
  });
});

describe("findMatches — regex mode", () => {
  it("matches the raw source and captures groups", () => {
    const r = find("**some** ~~words~~", "some\\W+words", { regexp: true });
    expect(r.matches).toHaveLength(1);
    const m = r.matches[0];
    expect(m.kind).toBe("regex");
    expect([m.from, m.to]).toEqual([2, 16]);
    expect(m.captures?.[0]).toBe("some** ~~words");
  });

  it("reports invalid patterns instead of throwing", () => {
    const r = find("anything", "(", { regexp: true });
    expect(r.matches).toHaveLength(0);
    expect(r.invalidRegex).toBeTruthy();
  });

  it("skips zero-length matches", () => {
    expect(find("abc", "x*", { regexp: true }).matches).toHaveLength(0);
  });
});

describe("findMatches — replace-span expansion", () => {
  it("consumes the formatting a match cuts through", () => {
    let m = find("**a** b", "a b").matches[0];
    expect([m.from, m.to]).toEqual([2, 7]);
    expect([m.expandFrom, m.expandTo]).toEqual([0, 7]);

    m = find("foo *bar* baz", "foo bar").matches[0];
    expect([m.expandFrom, m.expandTo]).toEqual([0, 9]);
  });

  it("never eats block markers (no orphan ** in a blockquote)", () => {
    const m = find("> quote **b**\n> line2", "b line2").matches[0];
    expect([m.from, m.to]).toEqual([10, 21]);
    // Expands over the `**` pair only: replace leaves `> quote X`.
    expect([m.expandFrom, m.expandTo]).toEqual([8, 21]);
  });

  it("keeps a link when replacing its text", () => {
    const m = find("[some words](http://x.y)", "some words").matches[0];
    expect([m.expandFrom, m.expandTo]).toEqual([1, 11]);
  });

  it("snaps source-only spans to whole escapes", () => {
    const m = find("a \\*star\\* b", "star\\", { caseSensitive: true })
      .matches[0];
    expect(m.kind).toBe("source");
    // The match ends on the backslash of the second `\*`; expansion covers
    // the whole escape so replace can never orphan a backslash.
    expect([m.from, m.to]).toEqual([4, 9]);
    expect([m.expandFrom, m.expandTo]).toEqual([4, 10]);
  });
});

describe("replace spans define what is marked", () => {
  it("marks the whole element when the match cuts its markup", () => {
    const src =
      "This is a paragraph with **bold**, *italic*, ***bold-italic***, and ~~strikethrough~~ text.";
    const projection = project(src);
    const { matches } = findMatches(src, projection, " bold");
    expect(matches).toHaveLength(2);

    // " bold" cuts the ** opener of **bold**…
    expect(src.slice(matches[0].expandFrom, matches[0].expandTo)).toBe(
      " **bold**",
    );
    // …and the *** opener of ***bold-italic***.
    expect(src.slice(matches[1].expandFrom, matches[1].expandTo)).toBe(
      " ***bold-italic***",
    );

    // The Viewer paints each replace span's visible footprint.
    const slice = (m: (typeof matches)[number]) =>
      projection.text.slice(m.expandPFrom ?? 0, m.expandPTo ?? 0);
    expect(slice(matches[0])).toBe(" bold");
    expect(slice(matches[1])).toBe(" bold-italic");
  });

  it("keeps spans exact when the match cuts no markup", () => {
    const src = "see **bold-italic** here";
    const projection = project(src);
    const { matches } = findMatches(src, projection, "bold-it");
    expect(matches).toHaveLength(1);
    expect([matches[0].expandFrom, matches[0].expandTo]).toEqual([
      matches[0].from,
      matches[0].to,
    ]);
  });
});

describe("expandReplacement", () => {
  it("returns the template unchanged without captures", () => {
    expect(expandReplacement("$1 rocks")).toBe("$1 rocks");
  });

  it("substitutes capture groups, the whole match, and $$", () => {
    const captures = ["some** ~~words", "some", "words"];
    expect(expandReplacement("$1 & $2", captures)).toBe("some & words");
    expect(expandReplacement("[$&]", captures)).toBe("[some** ~~words]");
    expect(expandReplacement("$$2 is literal", captures)).toBe("$2 is literal");
  });

  it("empties unmatched groups but keeps out-of-range refs", () => {
    const captures = ["ab", "a", undefined];
    expect(expandReplacement("x$1y$2z", captures)).toBe("xayz");
    expect(expandReplacement("$4 stays", captures)).toBe("$4 stays");
  });
});
