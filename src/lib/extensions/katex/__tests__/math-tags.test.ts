import { describe, it, expect } from "vitest";
import katex from "katex";
import {
  annotateMathTag,
  finalizeMathHtml,
  hasDisplayTag,
  hasMathNewline,
  mathTagSide,
  reorderLeqnoTag,
} from "../math-tags";

/** Real KaTeX display output wrapped the way the math renderers wrap it. */
function block(tex: string, opts: katex.KatexOptions = {}): string {
  return `<p class="katex-block">${katex.renderToString(tex, {
    displayMode: true,
    throwOnError: false,
    ...opts,
  })}</p>`;
}

const TAGGED = String.raw`E = mc^2 \tag{1}`;
const MULTILINE = String.raw`a \\ b \tag{1}`;

describe("hasDisplayTag / mathTagSide", () => {
  it("detects an equation number and its side", () => {
    expect(hasDisplayTag(block("x^2"))).toBe(false);
    expect(mathTagSide(block("x^2"))).toBe(null);
    expect(mathTagSide(block(TAGGED))).toBe("right");
    expect(mathTagSide(block(TAGGED, { leqno: true }))).toBe("left");
    expect(mathTagSide('E = mc^2 <span class="tag">(1)</span>')).toBe("right");
  });

  it("does not trip on other class names containing word boundaries", () => {
    expect(hasDisplayTag('<span class="vlist-t"></span>')).toBe(false);
    expect(hasDisplayTag('<span class="mord">tags</span>')).toBe(false);
    expect(hasDisplayTag('<span class="mord">stag</span>')).toBe(false);
  });
});

describe("reorderLeqnoTag", () => {
  it("moves a leqno number before the formula runs", () => {
    const raw = block(TAGGED, { leqno: true });
    const out = reorderLeqnoTag(raw);
    const htmlAt = out.indexOf('<span class="katex-html"');
    const openEnd = out.indexOf(">", htmlAt);
    const tagAt = out.indexOf('<span class="tag">');
    const baseAt = out.indexOf('<span class="base"', htmlAt);
    expect(tagAt).toBeGreaterThan(openEnd);
    expect(tagAt).toBeLessThan(baseAt);
    // The reorder is a pure rearrangement of the same bytes: same length,
    // same content, different order.
    expect(out.length).toBe(raw.length);
    expect(out).toContain("(1)");
    expect(out).toContain(">E<");
  });

  it("leaves right-side numbers in place (last child of .katex-html)", () => {
    const raw = block(TAGGED);
    const out = reorderLeqnoTag(raw);
    expect(out).toBe(raw);
    const htmlAt = out.indexOf('<span class="katex-html"');
    const tagAt = out.indexOf('<span class="tag">');
    const baseAt = out.indexOf('<span class="base"', htmlAt);
    expect(tagAt).toBeGreaterThan(baseAt);
  });

  it("is idempotent and a no-op on untagged / inline output", () => {
    const once = reorderLeqnoTag(block(TAGGED, { leqno: true }));
    expect(reorderLeqnoTag(once)).toBe(once);
    expect(reorderLeqnoTag(block("x^2", { leqno: true }))).toBe(
      block("x^2", { leqno: true }),
    );
    expect(reorderLeqnoTag("<p>no math</p>")).toBe("<p>no math</p>");
  });

  it("keeps multi-line display structure intact (the tag still lands first)", () => {
    const raw = katex.renderToString(MULTILINE, {
      displayMode: true,
      throwOnError: false,
      leqno: true,
    });
    const out = reorderLeqnoTag(raw);
    expect(out).toContain('class="mspace newline"');
    const htmlAt = out.indexOf('<span class="katex-html"');
    expect(out.indexOf('<span class="tag">')).toBeLessThan(
      out.indexOf('<span class="base"', htmlAt),
    );
  });
});

describe("annotateMathTag", () => {
  it("stamps the number side on the math block wrapper", () => {
    expect(annotateMathTag(block(TAGGED))).toContain(
      '<p class="katex-block" data-tag="right">',
    );
    expect(annotateMathTag(block(TAGGED, { leqno: true }))).toContain(
      '<p class="katex-block" data-tag="left">',
    );
  });

  it("keeps untagged math pristine and is idempotent", () => {
    const plain = block("x^2");
    expect(annotateMathTag(plain)).toBe(plain);
    const once = annotateMathTag(block(TAGGED));
    expect(annotateMathTag(once)).toBe(once);
  });

  it("keeps data-align immediately after the class (rendered-HTML pins)", () => {
    const html = `<p class="katex-block" data-align="right">${katex.renderToString(
      TAGGED,
      { displayMode: true, throwOnError: false },
    )}</p>`;
    const out = annotateMathTag(html);
    expect(out).toContain('class="katex-block" data-align="right"');
    expect(out).toContain('data-tag="right">');
  });

  it("stamps even when another wrapper already injected data-line first", () => {
    // injectDataLine inserts right after `<p`; the stamp must not depend on
    // wrapper order (data-line.ts's structural-idempotency contract).
    const html = block(TAGGED).replace("<p ", '<p data-line="7" ');
    const out = annotateMathTag(html);
    expect(out).toContain(
      '<p data-line="7" class="katex-block" data-tag="right">',
    );
  });

  it("marks multi-line displays so the flex placement is skipped", () => {
    const html = block(MULTILINE);
    expect(hasMathNewline(html)).toBe(true);
    expect(annotateMathTag(html)).toContain("data-tag-multiline");
    expect(annotateMathTag(block(TAGGED))).not.toContain("data-tag-multiline");
  });
});

describe("finalizeMathHtml", () => {
  it("reorders leqno numbers and annotates in one pass, idempotently", () => {
    const out = finalizeMathHtml(block(TAGGED, { leqno: true }));
    expect(out).toContain('data-tag="left"');
    const htmlAt = out.indexOf('<span class="katex-html"');
    expect(out.indexOf('<span class="tag">')).toBeLessThan(
      out.indexOf('<span class="base"', htmlAt),
    );
    expect(finalizeMathHtml(out)).toBe(out);
  });
});
