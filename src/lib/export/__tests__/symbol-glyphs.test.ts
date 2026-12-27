import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  APP_SYMBOL_GLYPHS,
  BULLET_GLYPHS,
  DETAILS_MARKER_GLYPHS,
  LEAN4_PRETTY_SYMBOL_GLYPHS,
  SYMBOL_FONT_FAMILY,
  TASK_CHECKBOX_GLYPHS,
  THEME_FIXTURE_GLYPHS,
  TYPST_LIST_MARKER_GLYPHS,
} from "../symbol-glyphs";
import { LEAN4_NAMES, LEAN4_OPERATORS } from "$lib/highlight/pretty/lean4";

const FONT_PATH = fileURLToPath(
  new URL("../../styles/fonts/ViewditorSymbols.ttf", import.meta.url),
);
const LICENSE_PATH = fileURLToPath(
  new URL("../../styles/fonts/LICENSE-ViewditorSymbols.txt", import.meta.url),
);
const APP_CSS_PATH = fileURLToPath(
  new URL("../../../app.css", import.meta.url),
);

/** Read the Unicode cmap of a TrueType font (formats 4 and 12). */
function readCmap(bytes: Uint8Array): Set<number> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = dv.getUint16(4);
  let cmapOffset = -1;
  let maxpOffset = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.slice(rec, rec + 4));
    if (tag === "cmap") cmapOffset = dv.getUint32(rec + 8);
    if (tag === "maxp") maxpOffset = dv.getUint32(rec + 8);
  }
  if (cmapOffset < 0 || maxpOffset < 0) {
    throw new Error("font is missing cmap/maxp tables");
  }
  const numGlyphs = dv.getUint16(maxpOffset + 4);
  const codepoints = new Set<number>();
  const numSubtables = dv.getUint16(cmapOffset + 2);
  for (let i = 0; i < numSubtables; i++) {
    const rec = cmapOffset + 4 + i * 8;
    const platform = dv.getUint16(rec);
    const encoding = dv.getUint16(rec + 2);
    const offset = cmapOffset + dv.getUint32(rec + 4);
    const unicode =
      platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const format = dv.getUint16(offset);
    if (format === 4) {
      const segCount = dv.getUint16(offset + 6) / 2;
      const endCodes = offset + 14;
      const startCodes = endCodes + segCount * 2 + 2;
      const idDeltas = startCodes + segCount * 2;
      const idRangeOffsets = idDeltas + segCount * 2;
      for (let s = 0; s < segCount; s++) {
        const end = dv.getUint16(endCodes + s * 2);
        const start = dv.getUint16(startCodes + s * 2);
        const delta = dv.getInt16(idDeltas + s * 2);
        const rangeOffsetPos = idRangeOffsets + s * 2;
        const rangeOffset = dv.getUint16(rangeOffsetPos);
        for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
          let glyph: number;
          if (rangeOffset === 0) {
            glyph = (cp + delta) & 0xffff;
          } else {
            const glyphAddr = rangeOffsetPos + rangeOffset + (cp - start) * 2;
            const glyphIndex = dv.getUint16(glyphAddr);
            glyph = glyphIndex === 0 ? 0 : (glyphIndex + delta) & 0xffff;
          }
          if (glyph !== 0) codepoints.add(cp);
        }
      }
    } else if (format === 12) {
      const groups = dv.getUint32(offset + 12);
      for (let g = 0; g < groups; g++) {
        const recOffset = offset + 16 + g * 12;
        const start = dv.getUint32(recOffset);
        const end = dv.getUint32(recOffset + 4);
        const startGlyph = dv.getUint32(recOffset + 8);
        for (let cp = start; cp <= end; cp++) {
          if (startGlyph + (cp - start) !== 0) codepoints.add(cp);
        }
      }
    }
  }
  // Store glyph count on the set for the exact-subset assertion.
  Object.defineProperty(codepoints, "numGlyphs", { value: numGlyphs });
  return codepoints;
}

describe("APP_SYMBOL_GLYPHS manifest", () => {
  it("covers every pretty-symbol, checkbox, marker and bullet glyph", () => {
    expect(new Set(APP_SYMBOL_GLYPHS).size).toBe(APP_SYMBOL_GLYPHS.length);
    for (const symbol of Object.values(LEAN4_NAMES)) {
      expect(APP_SYMBOL_GLYPHS).toContain(symbol);
      expect(LEAN4_PRETTY_SYMBOL_GLYPHS).toContain(symbol);
    }
    for (const symbol of Object.values(LEAN4_OPERATORS)) {
      expect(APP_SYMBOL_GLYPHS).toContain(symbol);
      expect(LEAN4_PRETTY_SYMBOL_GLYPHS).toContain(symbol);
    }
    for (const glyph of [
      ...TASK_CHECKBOX_GLYPHS,
      ...DETAILS_MARKER_GLYPHS,
      ...TYPST_LIST_MARKER_GLYPHS,
      ...BULLET_GLYPHS,
      ...THEME_FIXTURE_GLYPHS,
    ]) {
      expect(APP_SYMBOL_GLYPHS).toContain(glyph);
    }
  });

  it("ships a font containing exactly the manifest glyphs plus .notdef", () => {
    const bytes = new Uint8Array(readFileSync(FONT_PATH));
    const cmap = readCmap(bytes);
    expect([...cmap].sort((a, b) => a - b)).toEqual(
      APP_SYMBOL_GLYPHS.map((glyph) => glyph.codePointAt(0)!).sort(
        (a, b) => a - b,
      ),
    );
    expect((cmap as unknown as { numGlyphs: number }).numGlyphs).toBe(
      APP_SYMBOL_GLYPHS.length + 1,
    );
    // No text glyphs: the subset can never lead a text font list or render
    // spaces/digits at its own advance.
    for (const cp of cmap) {
      const ch = String.fromCodePoint(cp);
      expect(ch).not.toMatch(/[A-Za-z0-9\s]/);
    }
  });

  it("ships the font license and app @font-face + stacks", () => {
    const license = readFileSync(LICENSE_PATH, "utf8");
    expect(license).toContain("Bitstream Vera");
    expect(license).toContain("public domain");
    const css = readFileSync(APP_CSS_PATH, "utf8");
    expect(css).toContain(`font-family: "${SYMBOL_FONT_FAMILY}"`);
    expect(css).toContain("ViewditorSymbols.ttf");
    expect(css).toMatch(/--font-sans:[\s\S]*?"Viewditor Symbols"/);
    expect(css).toMatch(/--font-mono:[\s\S]*?"Viewditor Symbols"/);
  });
});
