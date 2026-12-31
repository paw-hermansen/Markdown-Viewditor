// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import html2canvas from "html2canvas-pro";
import katex from "katex";
import {
  renderMathToMathml,
  renderMathToPng,
  renderMathToPngBatch,
  warmMathRasterCache,
  clearMathRasterCache,
  mathPngCacheKey,
  MATH_RASTER_CACHE_LIMIT,
  analyzeCapture,
  setMathRasterSandboxEnabled,
  captureElementToPng,
  cropTransparentRows,
  cropTransparentBounds,
  trimVerticalToInk,
  measureMathVisualBounds,
  stabilizeSvgForRaster,
  MATH_HOST_WIDTH_PX,
  ensureMathFontsLoaded,
  computeDomMatchScale,
  type MathPngOptions,
} from "../math-render";

// jsdom can't run html2canvas for real (it walks the DOM and tries to
// paint through canvas APIs that aren't fully implemented). Mock it with
// a no-op so the dimension regression test below can run end-to-end
// against `renderMathToPng`. The mock canvas must also implement
// `toBlob` synchronously — jsdom's stock HTMLCanvasElement has a no-op
// `toBlob` that never calls its callback, which would hang the test.
// Other tests in this file don't hit the happy path so the mock is
// harmless for them.
vi.mock("html2canvas-pro", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  default: vi.fn(async (el: HTMLElement, opts?: any) => {
    const canvas = document.createElement("canvas");
    // Use the options passed by the renderer to create a canvas with
    // the correct bitmap dimensions (width * scale × height * scale).
    const w = opts?.width ?? 1;
    const h = opts?.height ?? 1;
    const s = opts?.scale ?? 1;
    canvas.width = Math.max(1, Math.round(w * s));
    canvas.height = Math.max(1, Math.round(h * s));
    // jsdom prints "Not implemented: HTMLCanvasElement's getContext()" to
    // stderr.  Provide a minimal stub so the warning never fires.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (canvas as any).getContext = () => ({
      drawImage: () => undefined,
      clearRect: () => undefined,
    });
    canvas.toBlob = function (cb: BlobCallback) {
      cb(new Blob([new Uint8Array([0])], { type: "image/png" }));
    };
    void el;
    return canvas;
  }),
}));

// `renderMathToPng` awaits two rAFs to let layout settle before
// html2canvas. jsdom's rAF is real-time (fires on a ~16ms tick) and
// silently no-ops when no visual context is active, which makes the
// test hang for the full timeout. Force synchronous rAF callbacks.
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  // The cross-export cache (Phase 5) survives across calls by design —
  // clear it per test so each test's renders are real captures unless it
  // tests the cache itself.
  clearMathRasterCache();
});

describe("renderMathToMathml", () => {
  it("produces MathML for inline math", () => {
    const result = renderMathToMathml("x^2");
    expect(result).toContain("<math");
    expect(result).toContain("</math>");
    expect(result).toContain("msup");
  });

  it("produces MathML for display math", () => {
    const result = renderMathToMathml("\\frac{a}{b}", true);
    expect(result).toContain("<math");
    expect(result).toContain("mfrac");
  });

  it("produces MathML for inline math (displayMode=false)", () => {
    const result = renderMathToMathml("E = mc^2", false);
    expect(result).toContain("<math");
    expect(result).toContain("mi"); // variable identifiers
  });

  it("handles invalid LaTeX gracefully", () => {
    const result = renderMathToMathml("\\invalid{");
    // Should not throw; produces a .katex-error span or similar
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
  });

  it("renders Greek letters", () => {
    const result = renderMathToMathml("\\alpha + \\beta");
    expect(result).toContain("<math");
    expect(result).toContain("\u03b1"); // α
  });

  it("renders summation", () => {
    const result = renderMathToMathml("\\sum_{i=0}^{n} x_i", true);
    expect(result).toContain("<math");
    expect(result).toContain("munderover");
  });

  it("opens and closes with <math>/</math> for valid LaTeX", () => {
    const result = renderMathToMathml("x + y");
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);
  });

  it("does NOT wrap output in katex <span>", () => {
    const result = renderMathToMathml("x^2");
    expect(result).not.toContain("<span");
    expect(result).not.toContain('class="katex"');
  });

  it("renders \\ce{H2O} (mhchem) as valid MathML", () => {
    const result = renderMathToMathml("\\ce{H2O}");
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);
    expect(result).not.toContain("katex-error");
  });

  it("renders \\pu{123 kJ/mol} (mhchem) as valid MathML", () => {
    const result = renderMathToMathml("\\pu{123 kJ/mol}");
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);
    expect(result).not.toContain("katex-error");
  });

  it("renders \\ce{2H2 + O2 -> 2H2O} (mhchem) as valid MathML", () => {
    const result = renderMathToMathml("\\ce{2H2 + O2 -> 2H2O}", true);
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);
    expect(result).toContain("mrow");
  });

  it("renders \\ce with isotopes", () => {
    const result = renderMathToMathml("\\ce{^{227}_{90}Th+}");
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);
    expect(result).not.toContain("katex-error");
  });

  it("renders Zeise salt formula \\ce{[Pt(\\eta^2-C2H4)Cl3]-}", () => {
    const result = renderMathToMathml("\\ce{[Pt(\\eta^2-C2H4)Cl3]-}");
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);
    expect(result).not.toContain("katex-error");
    expect(result).toContain('mathvariant="normal"');
  });

  it("renders \\ce with nested \\underset as valid MathML", () => {
    const tex =
      "\\ce{Zn^2+ <=>[+ 2OH-][+ 2H+] $\\underset{\\text{amphoteres Hydroxid}}{\\ce{Zn(OH)2 v}}$ <=>[+ 2OH-][+ 2H+] $\\underset{\\text{Hydroxozikat}}{\\ce{[Zn(OH)4]^2-}}$}";
    const result = renderMathToMathml(tex, true);
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);
    expect(result).not.toContain("katex-error");
  });

  it("sanitizes structural MathML violations", () => {
    const tex = "\\ce{Zn^2+ $\\underset{\\text{label}}{\\ce{Zn(OH)2 v}}$}";
    const result = renderMathToMathml(tex, true);
    expect(result).not.toMatch(/<\/munder>\s*<\/mi>/);
    expect(result).toContain("<munder>");
    expect(result).toContain("<mtext>label</mtext>");
  });

  it("replaces zero-width phantom bases with empty rows", () => {
    const result = renderMathToMathml("\\ce{H2O}", false);
    expect(result).not.toMatch(
      /<\s*mpadded\b[^>]*\bwidth\s*=\s*"0px"[^>]*>\s*<\s*mphantom\b/,
    );
    expect(result).not.toContain("<mphantom>");
    expect(result).toContain("<mrow/>");
  });

  it("marks \\left/\\right fences as stretchy for LibreOffice", () => {
    const result = renderMathToMathml("\\left( \\frac{a}{b} \\right)", true);
    expect(result).toContain('<mo fence="true" stretchy="true">(</mo>');
    expect(result).toContain('<mo fence="true" stretchy="true">)</mo>');
    expect(result).toContain("<mfrac><mi>a</mi><mi>b</mi></mfrac>");
    // Plain parentheses keep KaTeX's non-stretchy marker.
    const plain = renderMathToMathml("(x)", true);
    expect(plain).not.toContain('fence="true"');
    expect(plain).toContain('<mo stretchy="false">(</mo>');
  });

  it("replaces zero-width phantoms in complex \\ce formula", () => {
    const tex = "\\ce{Zn^2+ $\\underset{\\text{label}}{\\ce{Zn(OH)2 v}}$}";
    const result = renderMathToMathml(tex, true);
    expect(result).not.toMatch(
      /<\s*mpadded\b[^>]*\bwidth\s*=\s*"0px"[^>]*>\s*<\s*mphantom\b/,
    );
    expect(result).not.toContain("<mphantom>");
    expect(result).toContain("<mrow/>");
    expect(result).not.toContain("katex-error");
  });

  it("appends <mrow/> after trailing + charge sign", () => {
    const result = renderMathToMathml("\\ce{Zn^2+}", true);
    expect(result).not.toContain("katex-error");
    // The + at end of <mrow> must have <mrow/> appended for LibreOffice
    expect(result).toMatch(/<mo[^>]*>\+<\/mo><mrow\/><\/mrow>/);
  });

  it("appends <mrow/> after trailing − charge sign", () => {
    const result = renderMathToMathml("\\ce{CrO4^2-}", true);
    expect(result).not.toContain("katex-error");
    // The − at end of <mrow> must have <mrow/> appended for LibreOffice
    expect(result).toMatch(/<mo[^>]*>[−-]<\/mo><mrow\/><\/mrow>/);
  });

  it("appends <mrow/> after trailing − in msup (Zeise salt)", () => {
    const result = renderMathToMathml("\\ce{[Pt(\\eta^2-C2H4)Cl3]-}", false);
    expect(result).not.toContain("katex-error");
    // The − charge is wrapped: <msup><mrow/><mrow><mo>−</mo><mrow/></mrow></msup>
    expect(result).toMatch(/<mo[^>]*>[−-]<\/mo><mrow\/><\/mrow><\/msup>/);
  });

  it("does NOT add <mrow/> for + in reaction equations", () => {
    const result = renderMathToMathml("\\ce{2H2 + O2 -> 2H2O}", true);
    expect(result).not.toContain("katex-error");
    // The + between terms should NOT have <mrow/> appended (it has a right operand)
    expect(result).not.toMatch(/<mo[^>]*>\+<\/mo><mrow\/><mrow>/);
  });

  it("applies leqno option", () => {
    const result = renderMathToMathml("E = mc^2", true, { leqno: true });
    expect(result).toContain("<math");
    expect(result).toContain("</math>");
    // leqno affects the tag position in the KaTeX HTML wrapper,
    // but MathML output itself doesn't have leqno-specific markup.
    // The key contract: it doesn't throw and produces valid MathML.
    expect(result.length).toBeGreaterThan(0);
  });

  it("applies fleqn option", () => {
    const result = renderMathToMathml("\\int_0^1 f(x) dx", true, {
      fleqn: true,
    });
    expect(result).toContain("<math");
    expect(result).toContain("</math>");
    expect(result.length).toBeGreaterThan(0);
  });

  it("applies fontsize via mstyle mathsize inside the math document", () => {
    const result = renderMathToMathml("x^2", true, { fontsize: 2.0 });
    expect(result.startsWith("<math")).toBe(true);
    expect(result.endsWith("</math>")).toBe(true);

    const doc = new DOMParser().parseFromString(result, "application/xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
    const math = doc.documentElement;
    expect(math.localName).toBe("math");
    expect(math.getAttribute("display")).toBe("block");

    const styles = math.getElementsByTagName("mstyle");
    expect(styles).toHaveLength(1);
    const style = styles[0];
    expect(style.getAttribute("mathsize")).toBe("200%");
    expect(style.parentElement?.localName).toBe("semantics");

    // The source annotation is a sibling of the presentation style, not
    // something wrapped or scaled along with the formula.
    const annotations = math.getElementsByTagName("annotation");
    expect(annotations).toHaveLength(1);
    expect(annotations[0].parentElement?.localName).toBe("semantics");
    expect(style.contains(annotations[0])).toBe(false);
  });

  it("formats relative fontsize as a clean percentage", () => {
    const percentFor = (fontsize: number) => {
      const result = renderMathToMathml("x", false, { fontsize });
      return result.match(/mathsize="([^"]+)"/)?.[1];
    };
    expect(percentFor(1.5)).toBe("150%");
    expect(percentFor(1.1)).toBe("110%");
    expect(percentFor(0.75)).toBe("75%");
  });

  it("ignores non-positive or non-finite fontsize values", () => {
    for (const fontsize of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = renderMathToMathml("x^2", false, { fontsize });
      expect(result.startsWith("<math")).toBe(true);
      expect(result).not.toContain("<mstyle");
    }
  });

  it("does not wrap with mstyle when fontsize is 1.0", () => {
    const result = renderMathToMathml("x^2", false, { fontsize: 1.0 });
    expect(result).not.toContain("<mstyle");
  });

  it("does not wrap with mstyle when fontsize is omitted", () => {
    const result = renderMathToMathml("x^2", false);
    expect(result).not.toContain("<mstyle");
  });

  it("uses defaults when options object is empty", () => {
    const result = renderMathToMathml("x + y", false, {});
    expect(result).toContain("<math");
    expect(result).toContain("</math>");
    expect(result).not.toContain("<mstyle");
  });
});

describe("renderMathToPng", () => {
  it("rejects invalid scale", async () => {
    await expect(
      renderMathToPng({ tex: "x", displayMode: false, resolution: 0 }),
    ).rejects.toThrow(/scale/);
    await expect(
      renderMathToPng({ tex: "x", displayMode: false, resolution: -1 }),
    ).rejects.toThrow(/scale/);
  });

  it("rejects invalid resolution in options object", async () => {
    await expect(
      renderMathToPng({ tex: "x", displayMode: false, resolution: 0 }),
    ).rejects.toThrow(/scale/);
    await expect(
      renderMathToPng({ tex: "x", displayMode: false, resolution: -1 }),
    ).rejects.toThrow(/scale/);
  });

  it("rejects invalid layout width before rasterization", async () => {
    await expect(
      renderMathToPng({
        tex: "x",
        displayMode: true,
        resolution: 1,
        layoutWidthPx: 0,
      }),
    ).rejects.toThrow(/layout width/);
    await expect(
      renderMathToPng({
        tex: "x",
        displayMode: true,
        resolution: 1,
        layoutWidthPx: Number.POSITIVE_INFINITY,
      }),
    ).rejects.toThrow(/layout width/);
  });

  it("throws when called without a DOM", async () => {
    // jsdom DOES provide document, but the test should still cover the
    // explicit error path. Force the host factory to return null by
    // stubbing document via vi.stubGlobal to undefined.
    const originalDocument = (globalThis as { document?: unknown }).document;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).document;
      await expect(
        renderMathToPng({ tex: "x", displayMode: false, resolution: 1 }),
      ).rejects.toThrow(/no DOM available/);
    } finally {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  });

  it("returns CSS-px dimensions (not post-scale) so ODT display size is correct", async () => {
    // Regression: previously the returned `widthPx`/`heightPx` were
    // multiplied by `scale`, which made rasterized math render N times
    // larger than the surrounding text (and clip the line) when the user
    // picked a scale > 1. The `scale` parameter only controls bitmap
    // sharpness; display size must stay at the CSS-px size.
    //
    // In jsdom the mock canvas has no real pixels, so
    // `cropTransparentBounds` short-circuits and the returned width
    // includes the horizontal buffer (HORIZONTAL_BUFFER_PX on each side).
    // The width assertion verifies that `scale` doesn't inflate the
    // returned dimensions.
    const FAKE_W = 50;
    const FAKE_H = 20;
    const HORIZONTAL_BUFFER = 20;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: FAKE_H,
        right: FAKE_W,
        width: FAKE_W,
        height: FAKE_H,
        toJSON: () => ({}),
      } as DOMRect;
    };
    try {
      // In jsdom, horizontal crop can't work (no getImageData), so the
      // returned width includes the horizontal buffer on both sides.
      const expectedW = FAKE_W + 2 * HORIZONTAL_BUFFER;
      const r1 = await renderMathToPng({
        tex: "x^2",
        displayMode: false,
        resolution: 1,
      });
      expect(r1.widthPx).toBe(expectedW);

      // Same width regardless of scale — `scale` only affects the
      // bitmap inside the PNG, not the CSS layout size.
      const r2 = await renderMathToPng({
        tex: "x^2",
        displayMode: false,
        resolution: 2,
      });
      expect(r2.widthPx).toBe(expectedW);

      const r3 = await renderMathToPng({
        tex: "x^2",
        displayMode: false,
        resolution: 3,
      });
      expect(r3.widthPx).toBe(expectedW);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("always passes an explicit scale to html2canvas-pro (never its DPR default)", async () => {
    // Regression guard for the html2canvas → html2canvas-pro switch: pro
    // defaults `scale` to `devicePixelRatio` when it is omitted, which
    // would silently change output bitmap dimensions (and break the
    // effectiveScale math and the canvas-size verification below). Both
    // raster entry points must keep passing `scale` explicitly.
    const FAKE_W = 50;
    const FAKE_H = 20;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: FAKE_H,
        right: FAKE_W,
        width: FAKE_W,
        height: FAKE_H,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const mockedHtml2Canvas = vi.mocked(html2canvas);
    try {
      // The mock's call history accumulates across tests in this file —
      // clear it so the assertions below only see this test's calls.
      mockedHtml2Canvas.mockClear();
      await renderMathToPng({ tex: "x^2", displayMode: false, resolution: 2 });
      expect(mockedHtml2Canvas).toHaveBeenCalled();
      for (const call of mockedHtml2Canvas.mock.calls) {
        expect(call[1]).toBeDefined();
        expect(call[1]!.scale).toBe(2);
      }
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("always passes an onclone hook that stabilizes SVGs (both raster paths)", async () => {
    // Regression guard for the misaligned brace-extender bars: the fix
    // lives in the html2canvas `onclone` hook, so both capture entry
    // points must keep passing it (a silent options regression would
    // re-break rasterized tall braces).
    const FAKE_W = 50;
    const FAKE_H = 20;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: FAKE_H,
        right: FAKE_W,
        width: FAKE_W,
        height: FAKE_H,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const mockedHtml2Canvas = vi.mocked(html2canvas);
    try {
      mockedHtml2Canvas.mockClear();
      await renderMathToPng({ tex: "x^2", displayMode: false, resolution: 1 });

      const el = document.createElement("div");
      document.body.appendChild(el);
      await captureElementToPng(el, 2);
      el.remove();

      expect(mockedHtml2Canvas.mock.calls.length).toBe(2);
      for (const call of mockedHtml2Canvas.mock.calls) {
        expect(call[1]).toBeDefined();
        expect(typeof call[1]!.onclone).toBe("function");
        // The hook must actually do the rewrite on a cloned doc.
        const doc = document.implementation.createHTMLDocument("clone");
        const svg = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "svg",
        );
        svg.setAttribute("viewBox", "0 0 888.89 616");
        svg.setAttribute("preserveAspectRatio", "xMinYMin");
        doc.body.appendChild(svg);
        call[1]!.onclone!(doc, el);
        expect(svg.getAttribute("preserveAspectRatio")).toBe("none");
      }
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("accepts options object signature", async () => {
    const FAKE_W = 50;
    const FAKE_H = 20;
    const HORIZONTAL_BUFFER = 20;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: FAKE_H,
        right: FAKE_W,
        width: FAKE_W,
        height: FAKE_H,
        toJSON: () => ({}),
      } as DOMRect;
    };
    try {
      const r = await renderMathToPng({
        tex: "x^2",
        displayMode: false,
        resolution: 2,
        targetFontSize: 11,
      });
      const expectedScale = 11 / 16;
      // In jsdom, horizontal crop can't work, so width includes buffer.
      const expectedW = (FAKE_W + 2 * HORIZONTAL_BUFFER) * expectedScale;
      expect(r.widthPx).toBeCloseTo(expectedW, 4);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("requests the bundled KaTeX font faces before capture", async () => {
    const faceLoad = vi.fn(async () => undefined);
    const otherLoad = vi.fn(async () => undefined);
    const fonts = {
      forEach(
        cb: (face: { family: string; load: () => Promise<unknown> }) => void,
      ) {
        cb({ family: "KaTeX_Main", load: faceLoad });
        cb({ family: "KaTeX_Math", load: faceLoad });
        cb({ family: "Unrelated", load: otherLoad });
      },
      ready: Promise.resolve(),
    } as unknown as FontFaceSet;
    const originalFonts = (document as unknown as { fonts?: unknown }).fonts;
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: fonts,
    });
    const originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 24,
        right: 80,
        width: 80,
        height: 24,
        toJSON: () => ({}),
      } as DOMRect;
    };

    try {
      await renderMathToPng({
        tex: "a+b=c",
        displayMode: false,
        resolution: 1,
      });
      expect(faceLoad).toHaveBeenCalledTimes(2);
      expect(otherLoad).not.toHaveBeenCalled();
    } finally {
      Element.prototype.getBoundingClientRect = originalRect;
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: originalFonts,
      });
    }
  });

  it("memoizes the font load per font set", async () => {
    const faceLoad = vi.fn(async () => undefined);
    const makeFonts = () =>
      ({
        forEach(
          cb: (face: { family: string; load: () => Promise<unknown> }) => void,
        ) {
          cb({ family: "KaTeX_Main", load: faceLoad });
        },
        ready: Promise.resolve(),
      }) as unknown as FontFaceSet;
    const originalFonts = (document as unknown as { fonts?: unknown }).fonts;

    try {
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: makeFonts(),
      });
      await ensureMathFontsLoaded();
      await ensureMathFontsLoaded();
      expect(faceLoad).toHaveBeenCalledTimes(1);

      // A different FontFaceSet is scanned again (tests swap document.fonts,
      // and a scan that finds no KaTeX face must not be memoized).
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: makeFonts(),
      });
      await ensureMathFontsLoaded();
      expect(faceLoad).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: originalFonts,
      });
    }
  });

  it("keeps the capture under the host and cleans up after capture failure", async () => {
    let capturedRoot: HTMLElement | undefined;
    let capturedTarget: HTMLElement | undefined;
    let baselineProbe: HTMLElement | undefined;
    let parentAtCapture: Element | null | undefined;
    const originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 24,
        right: 80,
        width: 80,
        height: 24,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const mockedHtml2Canvas = vi.mocked(html2canvas);
    mockedHtml2Canvas.mockImplementationOnce(async (element) => {
      const target = element.firstElementChild as HTMLElement;
      capturedRoot = element;
      capturedTarget = target;
      baselineProbe = target.firstElementChild as HTMLElement;
      parentAtCapture = element.parentElement;
      throw new Error("capture failed");
    });

    try {
      await expect(
        renderMathToPng({ tex: "x^2", displayMode: false, resolution: 1 }),
      ).rejects.toThrow("capture failed");

      expect(parentAtCapture?.id).toBe("katex-raster-host");
      expect(capturedTarget?.parentElement).toBeNull();
      expect(capturedTarget?.style.display).toBe("inline-block");
      expect(capturedTarget?.style.paddingTop).toBe("");
      expect(capturedTarget?.style.paddingBottom).toBe("");
      expect(baselineProbe?.getAttribute("aria-hidden")).toBe("true");
      expect(baselineProbe?.style.width).toBe("0px");
      expect(baselineProbe?.style.height).toBe("0px");
      expect(capturedTarget?.style.position).toBe("");
      expect(capturedTarget?.style.width).toBe("");
      expect(capturedTarget?.style.boxSizing).toBe("");
      expect(capturedRoot?.isConnected).toBe(false);
      expect(document.getElementById("katex-raster-host")?.innerHTML).toBe("");
    } finally {
      Element.prototype.getBoundingClientRect = originalRect;
    }
  });

  it("captures display math at the host's page-content width (not the formula width)", async () => {
    // Regression: display math should be centered on the page with the
    // tag at the right page-edge, matching the markdown preview's
    // `.katex-display` layout. The host is pinned to a fixed width
    // (see `MATH_HOST_WIDTH_PX`), so we verify display math captures
    // that width regardless of the formula's intrinsic width.
    const HOST_W = MATH_HOST_WIDTH_PX;
    const FORMULA_H = 24;
    const origRect = Element.prototype.getBoundingClientRect;
    // Stub only the wrapper (firstElementChild of host). With
    // `display: block` on the wrapper, the stub's reported rect is
    // the captured region.
    Element.prototype.getBoundingClientRect = function (this: Element) {
      // Match every element so KaTeX's internal layout doesn't break
      // mid-render; only the wrapper's effective rect matters for the
      // assertion.
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: FORMULA_H + 40, // 20 px top + formula + 20 px bottom padding
        right: HOST_W,
        width: HOST_W,
        height: FORMULA_H + 40,
        toJSON: () => ({}),
      } as DOMRect;
    };
    try {
      const r = await renderMathToPng({
        tex: "x^2 \\tag{7.a}",
        displayMode: true,
        resolution: 1,
      });
      // Display math keeps its full page-width PNG (no horizontal crop).
      expect(r.widthPx).toBe(HOST_W);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("captures inline math at the formula's natural width (shrink-wrap)", async () => {
    // Regression guard: the host's fixed width must not pull inline
    // math out to page-width — inline math lives inside prose, so its
    // wrapper (`display: inline-block`) shrink-wraps to the formula.
    const FORMULA_W = 80;
    const LINE_BOX_H = 24;
    const HORIZONTAL_BUFFER = 20;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: LINE_BOX_H,
        right: FORMULA_W,
        width: FORMULA_W,
        height: LINE_BOX_H,
        toJSON: () => ({}),
      } as DOMRect;
    };
    try {
      const r = await renderMathToPng({
        tex: "x^2",
        displayMode: false,
        resolution: 1,
      });
      // The inline target is line-box-sized; the mock has no pixels to
      // exercise the vertical crop, so this assertion focuses on width.
      expect(r.widthPx).toBe(FORMULA_W + 2 * HORIZONTAL_BUFFER);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("scales returned dimensions when targetFontSize is set (supersampling)", async () => {
    // With host at 16px and targetFontSize=11, the returned width
    // should be 11/16 = 0.6875× the CSS width — the bitmap stays
    // at 16px sharpness but the ODT displays at 10pt size.
    const FORMULA_W = 100;
    const LINE_BOX_H = 20;
    const HORIZONTAL_BUFFER = 20;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: LINE_BOX_H,
        right: FORMULA_W,
        width: FORMULA_W,
        height: LINE_BOX_H,
        toJSON: () => ({}),
      } as DOMRect;
    };
    try {
      const r = await renderMathToPng({
        tex: "x^2",
        displayMode: false,
        resolution: 1,
        targetFontSize: 11,
      });
      const expectedScale = 11 / 16;
      // In jsdom, horizontal crop can't work, so width includes buffer.
      const expectedW = (FORMULA_W + 2 * HORIZONTAL_BUFFER) * expectedScale;
      expect(r.widthPx).toBeCloseTo(expectedW, 4);
      // Without targetFontSize, width should be unscaled (but still
      // includes the buffer in jsdom).
      const r2 = await renderMathToPng({
        tex: "x^2",
        displayMode: false,
        resolution: 1,
      });
      expect(r2.widthPx).toBe(FORMULA_W + 2 * HORIZONTAL_BUFFER);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("uses custom layoutWidthPx from options", async () => {
    const CUSTOM_W = 400;
    const FORMULA_H = 24;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: FORMULA_H + 40,
        right: CUSTOM_W,
        width: CUSTOM_W,
        height: FORMULA_H + 40,
        toJSON: () => ({}),
      } as DOMRect;
    };
    try {
      const r = await renderMathToPng({
        tex: "x^2",
        displayMode: true,
        resolution: 1,
        layoutWidthPx: CUSTOM_W,
      });
      // Display math keeps its full page-width PNG (no horizontal crop).
      expect(r.widthPx).toBe(CUSTOM_W);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it("cropTransparentRows strips equal empty rows from top and bottom (white background)", () => {
    // Unit test for the cropping logic. jsdom doesn't implement
    // `getContext('2d').getImageData`, so we stub a fake 2D context
    // globally for this test. The input canvas is fabricated and the
    // output canvas (created internally by `document.createElement`)
    // also picks up the stub via the prototype override.
    //
    // The background is white (255,255,255,255) — what html2canvas
    // produces when `backgroundColor: null` isn't honored or the
    // webview fills unoccupied pixels with the document body's
    // background. This test guards the regression where the crop
    // logic only checked `alpha === 0` and missed opaque backgrounds.
    const BUFFER = 20;
    const FORMULA_TOP = 22; // first content row (0-indexed)
    const FORMULA_BOTTOM = 29; // last content row
    const W = 80;
    const H = 40;

    const drawCalls: Array<unknown[]> = [];
    const fakeImageData = (w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const isContent = y >= FORMULA_TOP && y <= FORMULA_BOTTOM;
          // White background (matches what html2canvas + body
          // background produces), opaque black formula pixels.
          data[i] = isContent ? 0 : 255;
          data[i + 1] = isContent ? 0 : 255;
          data[i + 2] = isContent ? 0 : 255;
          data[i + 3] = 255;
        }
      }
      return { data, width: w, height: h } as ImageData;
    };

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) =>
          fakeImageData(w, h),
        drawImage: (...args: unknown[]) => {
          drawCalls.push(args);
        },
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = W;
      inputCanvas.height = H;

      const outputCanvas = cropTransparentRows(inputCanvas, BUFFER, 1);

      // 22 empty white rows above, 10 empty white rows below. Strip =
      // min(22, 10, BUFFER) = 10. Output height = 40 - 20 = 20.
      expect(outputCanvas.height).toBe(H - 2 * 10);
      expect(outputCanvas.width).toBe(W);
      // drawImage should have been called with src (0, 10, W, 20) and
      // dst (0, 0, W, 20) — i.e., the cropped middle region.
      expect(drawCalls.length).toBe(1);
      const args = drawCalls[0];
      expect(args[0]).toBe(inputCanvas);
      expect(args[1]).toBe(0); // sx
      expect(args[2]).toBe(10); // sy
      expect(args[3]).toBe(W); // sw
      expect(args[4]).toBe(20); // sh
      expect(args[5]).toBe(0); // dx
      expect(args[6]).toBe(0); // dy
      expect(args[7]).toBe(W); // dw
      expect(args[8]).toBe(20); // dh
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it("cropTransparentBounds vertical matches cropTransparentRows behavior", () => {
    // Verify that the new unified helper produces the same result as
    // the legacy vertical-only helper.
    const BUFFER = 20;
    const FORMULA_TOP = 22;
    const FORMULA_BOTTOM = 29;
    const W = 80;
    const H = 40;

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              const isContent = y >= FORMULA_TOP && y <= FORMULA_BOTTOM;
              data[i] = isContent ? 0 : 255;
              data[i + 1] = isContent ? 0 : 255;
              data[i + 2] = isContent ? 0 : 255;
              data[i + 3] = 255;
            }
          }
          return { data, width: w, height: h } as ImageData;
        },
        drawImage: () => {},
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = W;
      inputCanvas.height = H;

      const outputRows = cropTransparentRows(inputCanvas, BUFFER, 1);
      const outputBounds = cropTransparentBounds(
        inputCanvas,
        BUFFER,
        1,
        "vertical",
      );
      expect(outputBounds.height).toBe(outputRows.height);
      expect(outputBounds.width).toBe(outputRows.width);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it("cropTransparentBounds horizontal removes equal columns from both sides", () => {
    // Content occupies columns 30-49 in an 80-wide canvas.
    // Background is white. Symmetric crop should remove equal columns
    // from both sides.
    const W = 80;
    const H = 10;
    const CONTENT_LEFT = 30;
    const CONTENT_RIGHT = 49;

    const drawCalls: Array<unknown[]> = [];
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              const isContent = x >= CONTENT_LEFT && x <= CONTENT_RIGHT;
              data[i] = isContent ? 0 : 255;
              data[i + 1] = isContent ? 0 : 255;
              data[i + 2] = isContent ? 0 : 255;
              data[i + 3] = 255;
            }
          }
          return { data, width: w, height: h } as ImageData;
        },
        drawImage: (...args: unknown[]) => {
          drawCalls.push(args);
        },
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = W;
      inputCanvas.height = H;

      const outputCanvas = cropTransparentBounds(
        inputCanvas,
        20,
        1,
        "horizontal",
      );

      // firstContent = 30, lastContent = 49
      // edgeGuardPx = max(1, round(2 * 1)) = 2
      // leftRemovable = max(0, 30 - 2) = 28
      // rightRemovable = max(0, 80 - 1 - 49 - 2) = 28
      // bufferPx = round(20 * 1) = 20
      // leftCapped = min(28, 20) = 20
      // rightCapped = min(28, 20) = 20
      // symmetricCrop = min(20, 20) = 20
      // newW = 80 - 2 * 20 = 40
      expect(outputCanvas.width).toBe(40);
      expect(outputCanvas.height).toBe(H);
      expect(drawCalls.length).toBe(1);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it("cropTransparentBounds horizontal preserves asymmetric margins", () => {
    // Content occupies columns 5-19 in a 40-wide canvas.
    // Left margin = 5, right margin = 20.
    // Symmetric crop removes min(removable left, removable right).
    const W = 40;
    const H = 10;
    const CONTENT_LEFT = 5;
    const CONTENT_RIGHT = 19;

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              const isContent = x >= CONTENT_LEFT && x <= CONTENT_RIGHT;
              data[i] = isContent ? 0 : 255;
              data[i + 1] = isContent ? 0 : 255;
              data[i + 2] = isContent ? 0 : 255;
              data[i + 3] = 255;
            }
          }
          return { data, width: w, height: h } as ImageData;
        },
        drawImage: () => {},
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = W;
      inputCanvas.height = H;

      const outputCanvas = cropTransparentBounds(
        inputCanvas,
        20,
        1,
        "horizontal",
      );

      // firstContent = 5, lastContent = 19
      // edgeGuardPx = max(1, round(2 * 1)) = 2
      // leftRemovable = max(0, 5 - 2) = 3
      // rightRemovable = max(0, 40 - 1 - 19 - 2) = 18
      // bufferPx = round(20 * 1) = 20
      // leftCapped = min(3, 20) = 3
      // rightCapped = min(18, 20) = 18
      // symmetricCrop = min(3, 18) = 3
      // newW = 40 - 2 * 3 = 34
      expect(outputCanvas.width).toBe(34);
      expect(outputCanvas.height).toBe(H);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it("cropTransparentBounds horizontal does not crop when no removable margin", () => {
    // Content fills the entire canvas — no removable columns.
    const W = 20;
    const H = 10;

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          // All content — black pixels everywhere.
          for (let i = 0; i < data.length; i += 4) {
            data[i] = 0;
            data[i + 1] = 0;
            data[i + 2] = 0;
            data[i + 3] = 255;
          }
          return { data, width: w, height: h } as ImageData;
        },
        drawImage: () => {},
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = W;
      inputCanvas.height = H;

      const outputCanvas = cropTransparentBounds(
        inputCanvas,
        20,
        1,
        "horizontal",
      );

      // firstContent = 0, lastContent = 19
      // edgeGuardPx = 2
      // leftRemovable = max(0, 0 - 2) = 0
      // symmetricCrop = min(0, ...) = 0
      // No crop — output equals input.
      expect(outputCanvas.width).toBe(W);
      expect(outputCanvas.height).toBe(H);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it("cropTransparentBounds works on transparent backgrounds too", () => {
    // The transparent-background case still works: empty rows are
    // (0,0,0,0), content rows are opaque. The top-left pixel sample
    // is (0,0,0,0) and content differs enough to be detected.
    const BUFFER = 20;
    const FORMULA_TOP = 22;
    const FORMULA_BOTTOM = 29;
    const W = 80;
    const H = 40;

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              const isContent = y >= FORMULA_TOP && y <= FORMULA_BOTTOM;
              data[i] = 0;
              data[i + 1] = 0;
              data[i + 2] = 0;
              data[i + 3] = isContent ? 255 : 0;
            }
          }
          return { data, width: w, height: h } as ImageData;
        },
        drawImage: () => {},
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = W;
      inputCanvas.height = H;

      const outputCanvas = cropTransparentBounds(
        inputCanvas,
        BUFFER,
        1,
        "vertical",
      );
      expect(outputCanvas.height).toBe(H - 2 * 10);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it("cropTransparentBounds preserves asymmetry when one side has less buffer", () => {
    // Formula sits flush against the bottom of the capture region (no
    // empty rows below), 22 empty rows above. Strip = min(22, 0, BUFFER)
    // = 0 — no crop happens, the buffer wasn't quite enough on one side.
    const W = 80;
    const H = 40;
    const drawCalls: Array<unknown[]> = [];
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              // Content starts at row 22 and goes to the last row (39)
              // — zero empty rows at the bottom.
              const isContent = y >= 22;
              data[i] = isContent ? 0 : 255;
              data[i + 1] = isContent ? 0 : 255;
              data[i + 2] = isContent ? 0 : 255;
              data[i + 3] = 255;
            }
          }
          return { data, width: w, height: h } as ImageData;
        },
        drawImage: (...args: unknown[]) => {
          drawCalls.push(args);
        },
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = W;
      inputCanvas.height = H;

      const outputCanvas = cropTransparentBounds(
        inputCanvas,
        20,
        1,
        "vertical",
      );

      // No crop — output dimensions equal input.
      expect(outputCanvas.height).toBe(H);
      expect(outputCanvas.width).toBe(W);
      expect(drawCalls.length).toBe(0);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it("cropTransparentBounds returns the original canvas when getContext fails", () => {
    // jsdom fallback: getContext returns null. The function should
    // bail out and return the input canvas unchanged.
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() =>
      null) as typeof HTMLCanvasElement.prototype.getContext;
    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = 40;
      inputCanvas.height = 60;

      const outputCanvas = cropTransparentBounds(
        inputCanvas,
        20,
        1,
        "vertical",
      );
      expect(outputCanvas).toBe(inputCanvas);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  // ── trimVerticalToInk (DOCX inline-math alignment) ─────────────────────

  /**
   * Fake 2D context with content rows CONTENT_TOP..CONTENT_BOTTOM on a
   * white background (same shape as the cropTransparentBounds fixtures).
   */
  function stubInkCanvas(opts: {
    contentTop: number;
    contentBottom: number;
    scale: number;
  }): {
    inputCanvas: HTMLCanvasElement;
    drawCalls: Array<unknown[]>;
    restore: () => void;
  } {
    const W = 80;
    const H = 40;
    const drawCalls: Array<unknown[]> = [];
    const fakeImageData = (w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const isContent = y >= opts.contentTop && y <= opts.contentBottom;
          data[i] = isContent ? 0 : 255;
          data[i + 1] = isContent ? 0 : 255;
          data[i + 2] = isContent ? 0 : 255;
          data[i + 3] = 255;
        }
      }
      return { data, width: w, height: h } as ImageData;
    };
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id: string) {
      if (id !== "2d") return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) =>
          fakeImageData(w, h),
        drawImage: (...args: unknown[]) => {
          drawCalls.push(args);
        },
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext;
    const inputCanvas = document.createElement("canvas");
    inputCanvas.width = W;
    inputCanvas.height = H;
    return {
      inputCanvas,
      drawCalls,
      restore: () => {
        HTMLCanvasElement.prototype.getContext = origGetContext;
      },
    };
  }

  it("trimVerticalToInk trims both edges to the ink plus the edge guard", () => {
    // Content rows 22..29 in a 40-row canvas, scale 1 → guard = 2 rows.
    // Trimmed region = rows 20..31 (height 12).
    const stub = stubInkCanvas({
      contentTop: 22,
      contentBottom: 29,
      scale: 1,
    });
    try {
      const outputCanvas = trimVerticalToInk(stub.inputCanvas, 1);
      expect(outputCanvas.height).toBe(12);
      expect(outputCanvas.width).toBe(80);
      expect(stub.drawCalls.length).toBe(1);
      const args = stub.drawCalls[0];
      expect(args[0]).toBe(stub.inputCanvas);
      expect(args[2]).toBe(20); // sy
      expect(args[4]).toBe(12); // sh
      expect(args[6]).toBe(0); // dy
      expect(args[8]).toBe(12); // dh
    } finally {
      stub.restore();
    }
  });

  it("trimVerticalToInk scales the edge guard with the raster scale", () => {
    // Scale 2 → guard = 4 rows. Trimmed region = rows 18..33 (height 16).
    const stub = stubInkCanvas({
      contentTop: 22,
      contentBottom: 29,
      scale: 2,
    });
    try {
      const outputCanvas = trimVerticalToInk(stub.inputCanvas, 2);
      expect(outputCanvas.height).toBe(16);
      expect(stub.drawCalls[0][2]).toBe(18); // sy
    } finally {
      stub.restore();
    }
  });

  it("trimVerticalToInk keeps the canvas when the ink fills it", () => {
    const stub = stubInkCanvas({
      contentTop: 0,
      contentBottom: 39,
      scale: 1,
    });
    try {
      const outputCanvas = trimVerticalToInk(stub.inputCanvas, 1);
      expect(outputCanvas).toBe(stub.inputCanvas);
      expect(stub.drawCalls.length).toBe(0);
    } finally {
      stub.restore();
    }
  });

  it("trimVerticalToInk returns the original canvas when getContext fails", () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() =>
      null) as typeof HTMLCanvasElement.prototype.getContext;
    try {
      const inputCanvas = document.createElement("canvas");
      inputCanvas.width = 40;
      inputCanvas.height = 60;
      expect(trimVerticalToInk(inputCanvas, 1)).toBe(inputCanvas);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });
});

describe("stabilizeSvgForRaster", () => {
  // Regression guard for the misaligned tall-brace extenders in rasterized
  // math: html2canvas-pro serializes inline SVGs to images that browsers
  // rasterize at an integer-rounded natural size, and KaTeX's
  // `preserveAspectRatio="xMinYMin"` (uniform scale, top-left anchor)
  // then squeezes the artwork left when rounding skews the viewport
  // aspect. Rewriting exactly `xMinYMin` to `none` pins the artwork to
  // the box. Everything else must be left alone: KaTeX's clipped SVGs
  // (sqrt, wide accents, 3-piece braces) depend on `… slice` semantics.
  function svgWithPar(par: string | null): SVGSVGElement {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 888.89 616");
    if (par !== null) svg.setAttribute("preserveAspectRatio", par);
    return svg;
  }

  function parOf(svg: SVGSVGElement): string | null {
    return svg.getAttribute("preserveAspectRatio");
  }

  it("rewrites exact 'xMinYMin' to 'none'", () => {
    // KaTeX: brace extender bars (delimiter.ts makeInner) and small SVG
    // overlays (buildCommon.ts staticSvg) — the fixed families.
    const wrap = document.createElement("div");
    wrap.appendChild(svgWithPar("xMinYMin"));
    stabilizeSvgForRaster(wrap);
    expect(parOf(wrap.querySelector("svg")!)).toBe("none");
  });

  it("leaves every other preserveAspectRatio untouched", () => {
    // The `slice` families (sqrt radical, \widehat, \overbrace pieces…)
    // render correctly only with cover semantics + CSS clipping; the
    // plain `none` ones are already correct. Rewriting any of these
    // flattens curves (verified: blind `none` kills sqrt/widehat).
    for (const par of [
      "none",
      "xMinYMin slice",
      "xMidYMid slice",
      "xMaxYMin slice",
      "xMaxYMin",
      "xMidYMid meet",
    ]) {
      const wrap = document.createElement("div");
      const svg = svgWithPar(par);
      wrap.appendChild(svg);
      stabilizeSvgForRaster(wrap);
      expect(parOf(svg)).toBe(par);
    }
  });

  it("leaves SVGs without a preserveAspectRatio attribute untouched", () => {
    const wrap = document.createElement("div");
    const svg = svgWithPar(null);
    wrap.appendChild(svg);
    stabilizeSvgForRaster(wrap);
    expect(parOf(svg)).toBeNull();
  });

  it("is idempotent and recurses through nested markup", () => {
    const wrap = document.createElement("div");
    const inner = document.createElement("div");
    const svg = svgWithPar("xMinYMin");
    inner.appendChild(svg);
    wrap.appendChild(inner);
    stabilizeSvgForRaster(wrap);
    stabilizeSvgForRaster(wrap);
    expect(parOf(svg)).toBe("none");
  });

  it("rewrites the extenders of a real KaTeX cases formula and nothing else", () => {
    // End-to-end against real KaTeX output: a 3+ row cases brace is built
    // from `xMinYMin` extender SVGs (the regressed element — a 2-row brace
    // is one glyph and emits no SVG), while \sqrt and \widehat SVGs use
    // `… slice` / `none` and must survive unchanged. If a KaTeX upgrade
    // changes these attribute values, this test flags it — the fix's scope
    // depends on them.
    const host = document.createElement("div");
    host.innerHTML = katex.renderToString(
      "\\begin{cases} x & x < 0 \\\\ y & x = 0 \\\\ z & x > 0 \\end{cases} \\sqrt{w} \\widehat{AB}",
      { output: "html", throwOnError: true, displayMode: true },
    );

    const before = [...host.querySelectorAll("svg")].map((s) =>
      s.getAttribute("preserveAspectRatio"),
    );
    expect(before).toContain("xMinYMin"); // the brace extenders
    expect(before.some((p) => p !== null && p.endsWith("slice"))).toBe(true); // sqrt/widehat

    stabilizeSvgForRaster(host);

    const after = [...host.querySelectorAll("svg")].map((s) =>
      s.getAttribute("preserveAspectRatio"),
    );
    expect(after).not.toContain("xMinYMin");
    // Slice-family SVGs unchanged.
    after.forEach((par, i) => {
      if (before[i] !== "xMinYMin") expect(par).toBe(before[i]);
    });
  });
});

describe("measureMathVisualBounds", () => {
  it("keeps the target box and ignores non-ink layout geometry", () => {
    const target = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    const pstrut = document.createElement("span");
    pstrut.className = "pstrut";
    const vlistSpacer = document.createElement("span");
    vlistSpacer.className = "vlist-s";
    const glyph = document.createElement("span");
    glyph.textContent = "x";
    katexHtml.append(pstrut, vlistSpacer, glyph);
    target.appendChild(katexHtml);
    document.body.appendChild(target);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this === target) {
        return {
          x: 100,
          y: 200,
          top: 200,
          left: 100,
          bottom: 250,
          right: 200,
          width: 100,
          height: 50,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this === pstrut) {
        return {
          x: 112,
          y: 178,
          top: 178,
          left: 112,
          bottom: 300,
          right: 112,
          width: 0,
          height: 122,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this === vlistSpacer) {
        return {
          x: 112,
          y: 210,
          top: 210,
          left: 112,
          bottom: 235,
          right: 500,
          width: 388,
          height: 25,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return {
        x: 112,
        y: 210,
        top: 210,
        left: 112,
        bottom: 235,
        right: 125,
        width: 13,
        height: 25,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function (this: Element) {
      if (this === pstrut) {
        return [
          {
            x: 112,
            y: 178,
            top: 178,
            left: 112,
            bottom: 300,
            right: 112,
            width: 0,
            height: 122,
            toJSON: () => ({}),
          },
        ] as unknown as DOMRectList;
      }
      if (this === vlistSpacer) {
        return [
          {
            x: 112,
            y: 210,
            top: 210,
            left: 112,
            bottom: 235,
            right: 500,
            width: 388,
            height: 25,
            toJSON: () => ({}),
          },
        ] as unknown as DOMRectList;
      }
      if (this === glyph) {
        return [
          {
            x: 112,
            y: 210,
            top: 210,
            left: 112,
            bottom: 235,
            right: 125,
            width: 13,
            height: 25,
            toJSON: () => ({}),
          },
        ] as unknown as DOMRectList;
      }
      return [] as unknown as DOMRectList;
    };

    try {
      const bounds = measureMathVisualBounds(target);
      expect(bounds.left).toBe(0);
      expect(bounds.right).toBe(100);
      expect(bounds.top).toBe(0);
      expect(bounds.bottom).toBe(50);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      target.remove();
    }
  });

  it("uses an SVG viewport but ignores clipped path geometry", () => {
    const target = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.appendChild(path);
    katexHtml.appendChild(svg);
    target.appendChild(katexHtml);
    document.body.appendChild(target);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this === target) {
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          bottom: 40,
          right: 84,
          width: 84,
          height: 40,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this === svg) {
        return {
          x: 0,
          y: 8,
          top: 8,
          left: 0,
          bottom: 32,
          right: 84,
          width: 84,
          height: 24,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return {
        x: 0,
        y: 8,
        top: 8,
        left: 0,
        bottom: 32,
        right: 7758,
        width: 7758,
        height: 24,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function (this: Element) {
      if (this === svg) {
        return [
          {
            x: 0,
            y: 8,
            top: 8,
            left: 0,
            bottom: 32,
            right: 84,
            width: 84,
            height: 24,
            toJSON: () => ({}),
          },
        ] as unknown as DOMRectList;
      }
      if (this === path) {
        return [
          {
            x: 0,
            y: 8,
            top: 8,
            left: 0,
            bottom: 32,
            right: 7758,
            width: 7758,
            height: 24,
            toJSON: () => ({}),
          },
        ] as unknown as DOMRectList;
      }
      return [] as unknown as DOMRectList;
    };

    try {
      const bounds = measureMathVisualBounds(target);
      expect(bounds.right).toBe(84);
      expect(bounds.bottom).toBe(40);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      target.remove();
    }
  });

  it("returns target rect when no .katex-html descendant exists", () => {
    const div = document.createElement("div");
    div.style.width = "100px";
    div.style.height = "50px";
    document.body.appendChild(div);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 10,
        y: 20,
        top: 20,
        left: 10,
        bottom: 70,
        right: 110,
        width: 100,
        height: 50,
        toJSON: () => ({}),
      } as DOMRect;
    };
    try {
      const bounds = measureMathVisualBounds(div);
      // Without .katex-html, the bounds equal the target rect
      // (normalized to target-relative coordinates = 0,0 to w,h).
      expect(bounds.left).toBe(0);
      expect(bounds.right).toBe(100);
      expect(bounds.top).toBe(0);
      expect(bounds.bottom).toBe(50);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      div.remove();
    }
  });

  it("includes descendant elements that extend beyond the target", () => {
    const div = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    const inner = document.createElement("span");
    inner.textContent = "wide formula";
    katexHtml.appendChild(inner);
    div.appendChild(katexHtml);
    document.body.appendChild(div);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      // The target div is 100px wide.
      // The inner span extends to 150px (right overflow).
      if (this === div) {
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          bottom: 50,
          right: 100,
          width: 100,
          height: 50,
          toJSON: () => ({}),
        } as DOMRect;
      }
      // Inner span extends beyond the target.
      return {
        x: 0,
        y: 10,
        top: 10,
        left: 0,
        bottom: 40,
        right: 150,
        width: 150,
        height: 30,
        toJSON: () => ({}),
      } as DOMRect;
    };
    // Also mock getClientRects for the inner element.
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function () {
      if (this === inner) {
        return [
          {
            x: 0,
            y: 10,
            top: 10,
            left: 0,
            bottom: 40,
            right: 150,
            width: 150,
            height: 30,
            toJSON: () => ({}),
          },
        ] as unknown as DOMRectList;
      }
      return [] as unknown as DOMRectList;
    };
    try {
      const bounds = measureMathVisualBounds(div);
      // The inner span extends to 150px, so right should be 150.
      expect(bounds.right).toBe(150);
      // Left should still be 0 (target left).
      expect(bounds.left).toBe(0);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      div.remove();
    }
  });

  it("ignores a transparent rlap phantom that extends past the formula", () => {
    // mhchem renders subscripts through KaTeX's \rlap with a transparent
    // X placeholder. For a formula ending in a subscript (\ce{H2SO4}) the
    // absolutely positioned .inner box overhangs the real formula box;
    // its invisible geometry must not inflate the visual bounds.
    const target = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    const glyph = document.createElement("span");
    glyph.textContent = "H2SO4";
    const rlap = document.createElement("span");
    rlap.className = "mord rlap";
    const inner = document.createElement("span");
    inner.className = "inner";
    const phantom = document.createElement("span");
    phantom.className = "mord";
    phantom.style.color = "transparent";
    phantom.textContent = "X";
    inner.appendChild(phantom);
    rlap.appendChild(inner);
    katexHtml.append(glyph, rlap);
    target.appendChild(katexHtml);
    document.body.appendChild(target);

    const rect = (l: number, t: number, r: number, b: number) =>
      ({
        x: l,
        y: t,
        left: l,
        top: t,
        right: r,
        bottom: b,
        width: r - l,
        height: b - t,
        toJSON: () => ({}),
      }) as DOMRect;
    const rects = new Map<Element, DOMRect>([
      [target, rect(0, 0, 54, 30)],
      [katexHtml, rect(0, 0, 54, 30)],
      [glyph, rect(0, 0, 54, 30)],
      [inner, rect(46, 0, 60, 30)],
      [phantom, rect(46, 0, 60, 30)],
    ]);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return rects.get(this) ?? rect(0, 0, 0, 0);
    };
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function (this: Element) {
      const r = rects.get(this);
      return (r ? [r] : []) as unknown as DOMRectList;
    };

    try {
      const bounds = measureMathVisualBounds(target);
      expect(bounds.right).toBe(54);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      target.remove();
    }
  });

  it("keeps a visible rlap box that extends past the formula", () => {
    const target = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    const glyph = document.createElement("span");
    glyph.textContent = "H2SO4";
    const rlap = document.createElement("span");
    rlap.className = "mord rlap";
    const inner = document.createElement("span");
    inner.className = "inner";
    const visible = document.createElement("span");
    visible.className = "mord";
    visible.textContent = "X";
    inner.appendChild(visible);
    rlap.appendChild(inner);
    katexHtml.append(glyph, rlap);
    target.appendChild(katexHtml);
    document.body.appendChild(target);

    const rect = (l: number, t: number, r: number, b: number) =>
      ({
        x: l,
        y: t,
        left: l,
        top: t,
        right: r,
        bottom: b,
        width: r - l,
        height: b - t,
        toJSON: () => ({}),
      }) as DOMRect;
    const rects = new Map<Element, DOMRect>([
      [target, rect(0, 0, 54, 30)],
      [katexHtml, rect(0, 0, 54, 30)],
      [glyph, rect(0, 0, 54, 30)],
      [inner, rect(46, 0, 70, 30)],
      [visible, rect(46, 0, 70, 30)],
    ]);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return rects.get(this) ?? rect(0, 0, 0, 0);
    };
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function (this: Element) {
      const r = rects.get(this);
      return (r ? [r] : []) as unknown as DOMRectList;
    };

    try {
      const bounds = measureMathVisualBounds(target);
      expect(bounds.right).toBe(70);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      target.remove();
    }
  });

  it("ignores layout-only wrapper extents around visible content", () => {
    // KaTeX's vlist table wrapper spans the .vlist-s spacer column, which
    // extends 2px past the formula box with no ink. The wrapper box must
    // not enlarge the bounds; the visible glyph cell still does.
    const target = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    const vlist = document.createElement("span");
    vlist.className = "vlist-t vlist-t2";
    const cell = document.createElement("span");
    cell.className = "vlist";
    cell.textContent = "4";
    vlist.appendChild(cell);
    katexHtml.appendChild(vlist);
    target.appendChild(katexHtml);
    document.body.appendChild(target);

    const rect = (l: number, t: number, r: number, b: number) =>
      ({
        x: l,
        y: t,
        left: l,
        top: t,
        right: r,
        bottom: b,
        width: r - l,
        height: b - t,
        toJSON: () => ({}),
      }) as DOMRect;
    const rects = new Map<Element, DOMRect>([
      [target, rect(0, 0, 54, 30)],
      [katexHtml, rect(0, 0, 54, 30)],
      [vlist, rect(46, 0, 60, 30)],
      [cell, rect(46, 0, 54, 30)],
    ]);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return rects.get(this) ?? rect(0, 0, 0, 0);
    };
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function (this: Element) {
      const r = rects.get(this);
      return (r ? [r] : []) as unknown as DOMRectList;
    };

    try {
      const bounds = measureMathVisualBounds(target);
      expect(bounds.right).toBe(54);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      target.remove();
    }
  });

  it("keeps a transparent-colored box that paints its own border", () => {
    const target = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    const fractionLine = document.createElement("span");
    fractionLine.style.color = "transparent";
    fractionLine.style.borderBottom = "1px solid rgb(0, 0, 0)";
    katexHtml.appendChild(fractionLine);
    target.appendChild(katexHtml);
    document.body.appendChild(target);

    const rect = (l: number, t: number, r: number, b: number) =>
      ({
        x: l,
        y: t,
        left: l,
        top: t,
        right: r,
        bottom: b,
        width: r - l,
        height: b - t,
        toJSON: () => ({}),
      }) as DOMRect;
    const rects = new Map<Element, DOMRect>([
      [target, rect(0, 0, 54, 30)],
      [katexHtml, rect(0, 0, 54, 30)],
      [fractionLine, rect(0, 12, 80, 22)],
    ]);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return rects.get(this) ?? rect(0, 0, 0, 0);
    };
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function (this: Element) {
      const r = rects.get(this);
      return (r ? [r] : []) as unknown as DOMRectList;
    };

    try {
      const bounds = measureMathVisualBounds(target);
      expect(bounds.right).toBe(80);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      target.remove();
    }
  });

  it("does not include hidden MathML in bounds", () => {
    const div = document.createElement("div");
    const katexHtml = document.createElement("span");
    katexHtml.className = "katex-html";
    div.appendChild(katexHtml);
    // Hidden MathML tree — should not contribute to bounds.
    const mathml = document.createElement("span");
    mathml.className = "katex-mathml";
    mathml.style.display = "none";
    div.appendChild(mathml);
    document.body.appendChild(div);

    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 50,
        right: 100,
        width: 100,
        height: 50,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const origGetClientRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function () {
      if (this === katexHtml) {
        return [
          {
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            bottom: 50,
            right: 100,
            width: 100,
            height: 50,
            toJSON: () => ({}),
          },
        ] as unknown as DOMRectList;
      }
      return [] as unknown as DOMRectList;
    };
    try {
      const bounds = measureMathVisualBounds(div);
      // MathML is hidden (display:none), so bounds should only reflect
      // the katex-html content.
      expect(bounds.right).toBe(100);
      expect(bounds.left).toBe(0);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      Element.prototype.getClientRects = origGetClientRects;
      div.remove();
    }
  });
});

describe("ensureMathFontsLoaded", () => {
  it("resolves safely when the FontFaceSet API is unusable", async () => {
    await expect(ensureMathFontsLoaded()).resolves.toBeUndefined();
  });

  it("loads every KaTeX face and waits for the set to settle", async () => {
    const calls: string[] = [];
    const faces = [
      {
        family: "KaTeX_Main",
        load: () => {
          calls.push("KaTeX_Main");
          return Promise.resolve();
        },
      },
      {
        family: "Some Sans",
        load: () => {
          calls.push("other");
          return Promise.resolve();
        },
      },
    ];
    const stub = {
      forEach(
        cb: (face: { family: string; load: () => Promise<unknown> }) => void,
      ): void {
        faces.forEach(cb);
      },
      ready: Promise.resolve(),
    };
    Object.defineProperty(document, "fonts", {
      value: stub,
      configurable: true,
    });
    try {
      await ensureMathFontsLoaded();
    } finally {
      delete (document as unknown as { fonts?: unknown }).fonts;
    }
    expect(calls).toEqual(["KaTeX_Main"]);
  });
});

describe("computeDomMatchScale", () => {
  it("scales the bitmap ink down to the DOM box", () => {
    // The html2canvas drift case: ink 131.5 css-equivalent (263 bitmap px
    // at scale 2) against a 107.8 px DOM box -> ~0.82.
    const scale = computeDomMatchScale(107.8, 263, 2);
    expect(scale).toBeCloseTo(0.82, 2);
  });

  it("returns 1 for unmeasurable inputs", () => {
    expect(computeDomMatchScale(0, 263, 2)).toBe(1);
    expect(computeDomMatchScale(107.8, 0, 2)).toBe(1);
    expect(computeDomMatchScale(107.8, 263, 0)).toBe(1);
    expect(computeDomMatchScale(NaN, 263, 2)).toBe(1);
  });

  it("clamps pathological scales", () => {
    expect(computeDomMatchScale(10, 1, 1)).toBe(2);
    expect(computeDomMatchScale(1, 10, 1)).toBe(0.5);
  });
});

describe("capture-host tag placement (pair / hug)", () => {
  function mockRects(opts: {
    containerW: number;
    formulaW: number;
    tagW: number;
  }): () => void {
    const origRect = Element.prototype.getBoundingClientRect;
    const rect = (w: number) =>
      ({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 24,
        right: w,
        width: w,
        height: 24,
        toJSON: () => ({}),
      }) as DOMRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const className =
        typeof (this as HTMLElement).className === "string"
          ? (this as HTMLElement).className
          : "";
      const classes = className.split(/\s+/);
      if (classes.includes("tag")) return rect(opts.tagW);
      if (classes.includes("base")) return rect(opts.formulaW);
      return rect(opts.containerW);
    };
    return () => {
      Element.prototype.getBoundingClientRect = origRect;
    };
  }

  /** Render once and report the wrapper markup as html2canvas sees it. */
  async function captureWrapper(
    opts: MathPngOptions,
    selector = "[data-align]",
  ): Promise<HTMLElement> {
    const impl = vi.mocked(html2canvas).getMockImplementation();
    let wrapper: HTMLElement | null = null;
    vi.mocked(html2canvas).mockImplementationOnce(async (el, canvasOpts) => {
      wrapper = (el as HTMLElement).querySelector<HTMLElement>(selector);
      return impl!(el, canvasOpts);
    });
    await renderMathToPng(opts);
    if (!wrapper) throw new Error("capture wrapper was not mounted");
    return wrapper;
  }

  it("switches snug centered tagged display math to pair mode", async () => {
    // formula + 2 × tag = 160 > 100 container width: stock margin placement
    // would paint the tag under the formula, so the wrapper gets katex-pair.
    const restore = mockRects({ containerW: 100, formulaW: 100, tagW: 30 });
    try {
      const wrapper = await captureWrapper({
        tex: "x\\tag{1}",
        displayMode: true,
        resolution: 1,
      });
      expect(wrapper.classList.contains("katex-pair")).toBe(true);
    } finally {
      restore();
    }
  });

  it("keeps stock margin placement for roomy centered tagged display math", async () => {
    const restore = mockRects({ containerW: 400, formulaW: 100, tagW: 20 });
    try {
      const wrapper = await captureWrapper({
        tex: "x\\tag{1}",
        displayMode: true,
        resolution: 1,
        layoutWidthPx: 400,
      });
      expect(wrapper.classList.contains("katex-pair")).toBe(false);
    } finally {
      restore();
    }
  });

  it("marks hug-width captures with data-hug-tag instead of pair mode", async () => {
    const restore = mockRects({ containerW: 100, formulaW: 100, tagW: 30 });
    try {
      const wrapper = await captureWrapper({
        tex: "x\\tag{1}",
        displayMode: true,
        resolution: 1,
        hugTag: true,
      });
      expect(wrapper.hasAttribute("data-hug-tag")).toBe(true);
      expect(wrapper.classList.contains("katex-pair")).toBe(false);
    } finally {
      restore();
    }
  });

  it("shrink-wraps untagged display math in auto mode with compact framing", async () => {
    const restore = mockRects({ containerW: 400, formulaW: 100, tagW: 20 });
    try {
      const wrapper = await captureWrapper({
        tex: "E = mc^2",
        displayMode: true,
        resolution: 1,
        intrinsicDisplay: "auto",
        compactDisplay: true,
      });
      expect(wrapper.style.display).toBe("inline-block");
      expect(wrapper.style.padding).toBe("0px");
      expect(wrapper.hasAttribute("data-compact-display")).toBe(true);
      expect(wrapper.hasAttribute("data-hug-tag")).toBe(false);
    } finally {
      restore();
    }
  });

  it("keeps tagged display math in the layout box in auto mode", async () => {
    const restore = mockRects({ containerW: 400, formulaW: 100, tagW: 20 });
    try {
      const wrapper = await captureWrapper({
        tex: "x\\tag{1}",
        displayMode: true,
        resolution: 1,
        layoutWidthPx: 400,
        intrinsicDisplay: "auto",
        compactDisplay: true,
      });
      expect(wrapper.style.display).toBe("block");
      expect(wrapper.hasAttribute("data-hug-tag")).toBe(false);
    } finally {
      restore();
    }
  });

  it("forces a static tag when intrinsic display math carries a tag", async () => {
    const restore = mockRects({ containerW: 100, formulaW: 100, tagW: 30 });
    try {
      const wrapper = await captureWrapper({
        tex: "x\\tag{1}",
        displayMode: true,
        resolution: 1,
        intrinsicDisplay: true,
      });
      expect(wrapper.style.display).toBe("inline-block");
      expect(wrapper.hasAttribute("data-hug-tag")).toBe(true);
      expect(wrapper.classList.contains("katex-pair")).toBe(false);
    } finally {
      restore();
    }
  });

  it("renders a multi-row align environment as one display capture", async () => {
    const restore = mockRects({ containerW: 400, formulaW: 200, tagW: 20 });
    try {
      const wrapper = await captureWrapper({
        tex: "\\begin{align}\na &= 1 \\\\\nb &= 2\n\\end{align}",
        displayMode: true,
        resolution: 2,
        compactDisplay: true,
        intrinsicDisplay: true,
        hugTag: true,
      });
      // KaTeX lays the whole environment out as one display formula: the
      // capture wrapper holds both aligned rows, not just one line.
      expect(wrapper.querySelector(".katex-display")).toBeTruthy();
      expect(wrapper.querySelectorAll(".mtable").length).toBeGreaterThan(0);
      expect(
        wrapper.querySelectorAll('[class*="col-align"]').length,
      ).toBeGreaterThan(0);
      expect(wrapper.style.display).toBe("inline-block");
    } finally {
      restore();
    }
  });
});

describe("renderMathToPngBatch and the warm cache", () => {
  let origRect: typeof Element.prototype.getBoundingClientRect;
  let origGetContext: typeof HTMLCanvasElement.prototype.getContext;
  let origToBlob: typeof HTMLCanvasElement.prototype.toBlob;

  beforeEach(() => {
    vi.mocked(html2canvas).mockClear();
    clearMathRasterCache();
    origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 24,
        right: 80,
        width: 80,
        height: 24,
        toJSON: () => ({}),
      } as DOMRect;
    };
    // Slice canvases need a 2d context (jsdom's real getContext prints
    // "Not implemented" and returns null). Throwing pixel access is what
    // the crop pipeline treats as best-effort: no-op crops.
    origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function () {
      return {
        drawImage: () => undefined,
        clearRect: () => undefined,
        getImageData: () => {
          throw new Error("no pixel access in jsdom");
        },
      };
    } as unknown as typeof HTMLCanvasElement.prototype.getContext;
    origToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) {
      cb(new Blob([new Uint8Array([0])], { type: "image/png" }));
    };
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = origRect;
    HTMLCanvasElement.prototype.getContext = origGetContext;
    HTMLCanvasElement.prototype.toBlob = origToBlob;
    clearMathRasterCache();
  });

  it("mathPngCacheKey covers every render-relevant option", () => {
    const base: MathPngOptions = {
      tex: "x",
      displayMode: false,
      resolution: 2,
    };
    expect(mathPngCacheKey(base)).toBe(
      mathPngCacheKey({ ...base, color: undefined, fontsize: undefined }),
    );
    const variants: MathPngOptions[] = [
      { ...base, tex: "y" },
      { ...base, displayMode: true },
      { ...base, resolution: 3 },
      { ...base, layoutWidthPx: 718 },
      { ...base, targetFontSize: 13 },
      { ...base, trimToInk: true },
      { ...base, color: "#123456" },
      { ...base, matchDomInk: true },
      { ...base, leqno: true },
      { ...base, fleqn: true },
      { ...base, align: "right" },
      { ...base, fontsize: 2 },
      { ...base, hugTag: true },
      { ...base, intrinsicDisplay: "auto" },
      { ...base, intrinsicDisplay: true },
      { ...base, compactDisplay: true },
    ];
    const keys = new Set(variants.map((v) => mathPngCacheKey(v)));
    expect(keys.size).toBe(variants.length);
    expect(keys.has(mathPngCacheKey(base))).toBe(false);
  });

  it("renders a batch through one html2canvas call with per-formula counter resets", async () => {
    const results = await renderMathToPngBatch([
      { tex: "a+b", displayMode: false, resolution: 2 },
      { tex: "c+d", displayMode: true, resolution: 2 },
      { tex: "e+f", displayMode: false, resolution: 2 },
    ]);
    expect(results).toHaveLength(3);
    for (const result of results) {
      expect(result.png.length).toBeGreaterThan(0);
    }
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(1);
    const batchRoot = vi.mocked(html2canvas).mock.calls[0][0] as HTMLElement;
    expect(batchRoot.children).toHaveLength(3);
    for (const root of Array.from(batchRoot.children) as HTMLElement[]) {
      // Equation numbers must restart per formula — the single path resets
      // on the host, which a shared batch canvas cannot inherit per item.
      expect(root.style.counterReset).toContain("katexEqnNo");
      // Integer offsets keep batch slicing translation-identical.
      expect(Number.isInteger(parseFloat(root.style.top))).toBe(true);
    }
  });

  it("applies pair mode to tagged display wrappers before measuring", async () => {
    await renderMathToPngBatch([
      { tex: "x\\tag{1}", displayMode: true, resolution: 2 },
      { tex: "y", displayMode: false, resolution: 2 },
    ]);
    const batchRoot = vi.mocked(html2canvas).mock.calls[0][0] as HTMLElement;
    // The fixed 80px mocks make formulaWidth + 2 × tagWidth > container.
    expect(batchRoot.querySelectorAll(".katex-pair")).toHaveLength(1);
  });

  it("a one-item batch goes through the single path", async () => {
    const results = await renderMathToPngBatch([
      { tex: "a+b", displayMode: false, resolution: 2 },
    ]);
    expect(results).toHaveLength(1);
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(1);
  });

  it("warmMathRasterCache serves later renderMathToPng calls without re-capturing", async () => {
    await warmMathRasterCache([
      { tex: "a+b", displayMode: false, resolution: 2 },
      { tex: "a+b", displayMode: false, resolution: 2 }, // duplicate
      { tex: "g+h", displayMode: true, resolution: 2 },
    ]);
    // One batched capture for the two unique formulas.
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(1);

    const hit = await renderMathToPng({
      tex: "a+b",
      displayMode: false,
      resolution: 2,
    });
    expect(hit.png.length).toBeGreaterThan(0);
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(1);

    // A formula outside the warm set renders — and is then cached too
    // (the cache is cross-export, Phase 5).
    await renderMathToPng({ tex: "cold", displayMode: false, resolution: 2 });
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(2);
    await renderMathToPng({ tex: "cold", displayMode: false, resolution: 2 });
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(2);

    // clearMathRasterCache drops every entry.
    clearMathRasterCache();
    await renderMathToPng({ tex: "a+b", displayMode: false, resolution: 2 });
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(3);
  });

  it("keys the cache on the capture environment (stylesheet text, DPR)", async () => {
    await renderMathToPng({ tex: "a+b", displayMode: false, resolution: 2 });
    await renderMathToPng({ tex: "a+b", displayMode: false, resolution: 2 });
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(1);

    // A theme/stylesheet change must key the entry out instead of serving
    // pixels captured under the old styles.
    const style = document.createElement("style");
    style.textContent = ".theme-sentinel { color: red; }";
    document.head.appendChild(style);
    try {
      await renderMathToPng({ tex: "a+b", displayMode: false, resolution: 2 });
      expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(2);
    } finally {
      style.remove();
    }

    // So must a devicePixelRatio change.
    const dprDesc = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: 3,
    });
    try {
      await renderMathToPng({ tex: "a+b", displayMode: false, resolution: 2 });
      expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(3);
    } finally {
      if (dprDesc) {
        Object.defineProperty(window, "devicePixelRatio", dprDesc);
      }
    }
  });

  it("evicts least-recently-used entries beyond the limit", async () => {
    for (let i = 0; i <= MATH_RASTER_CACHE_LIMIT; i++) {
      await renderMathToPng({
        tex: `f${i}`,
        displayMode: false,
        resolution: 2,
      });
    }
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(
      MATH_RASTER_CACHE_LIMIT + 1,
    );
    // The oldest entry was evicted…
    await renderMathToPng({ tex: "f0", displayMode: false, resolution: 2 });
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(
      MATH_RASTER_CACHE_LIMIT + 2,
    );
    // …while the most recent is still cached.
    await renderMathToPng({
      tex: `f${MATH_RASTER_CACHE_LIMIT}`,
      displayMode: false,
      resolution: 2,
    });
    expect(vi.mocked(html2canvas)).toHaveBeenCalledTimes(
      MATH_RASTER_CACHE_LIMIT + 2,
    );
  });
});

describe("analyzeCapture (merged alpha pass)", () => {
  // Matrix-backed fake canvas: enough of the 2D API to run the legacy
  // crop chain (cropTransparentBounds/trimVerticalToInk) and the merged
  // analyzeCapture against the same synthetic pixels. The legacy chain is
  // the oracle — the merge must reproduce its boundaries exactly.
  interface FakeBitmap {
    w: number;
    h: number;
    data: Uint8ClampedArray;
  }
  const bitmaps = new WeakMap<HTMLElement, FakeBitmap>();
  let restoreGetContext: () => void;

  type Rgba = [number, number, number, number];

  function makeBitmap(w: number, h: number): FakeBitmap {
    return { w, h, data: new Uint8ClampedArray(w * h * 4) };
  }

  function setPx(bm: FakeBitmap, x: number, y: number, rgba: Rgba): void {
    const i = (y * bm.w + x) * 4;
    bm.data[i] = rgba[0];
    bm.data[i + 1] = rgba[1];
    bm.data[i + 2] = rgba[2];
    bm.data[i + 3] = rgba[3];
  }

  function fillRect(
    bm: FakeBitmap,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    rgba: Rgba,
  ): void {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) setPx(bm, x, y, rgba);
    }
  }

  function fakeCanvas(bitmap: FakeBitmap): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.w;
    canvas.height = bitmap.h;
    bitmaps.set(canvas, bitmap);
    return canvas;
  }

  beforeEach(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    restoreGetContext = () => {
      HTMLCanvasElement.prototype.getContext = orig;
    };
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
    ) {
      return {
        getImageData: () => {
          const bm = bitmaps.get(this);
          if (!bm) throw new Error("no pixels");
          return { data: bm.data, width: bm.w, height: bm.h };
        },
        drawImage: (
          src: HTMLCanvasElement,
          sx: number,
          sy: number,
          sw: number,
          sh: number,
          dx: number,
          dy: number,
        ) => {
          const srcBm = bitmaps.get(src);
          let dstBm = bitmaps.get(this);
          if (!dstBm) {
            dstBm = makeBitmap(this.width, this.height);
            bitmaps.set(this, dstBm);
          }
          if (!srcBm) return;
          for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
              const si = ((sy + y) * srcBm.w + sx + x) * 4;
              const di = ((dy + y) * dstBm.w + dx + x) * 4;
              for (let c = 0; c < 4; c++)
                dstBm.data[di + c] = srcBm.data[si + c];
            }
          }
        },
        clearRect: () => undefined,
      };
    } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    restoreGetContext();
  });

  /** The legacy pipeline as cropMathCapture ran it before the merge. */
  function legacyChain(
    bitmap: FakeBitmap,
    opts: { displayMode?: boolean; trimToInk?: boolean },
    scale: number,
  ): FakeBitmap {
    let canvas = fakeCanvas(bitmap);
    canvas = cropTransparentBounds(canvas, 20, scale, "vertical");
    if (opts.trimToInk) canvas = trimVerticalToInk(canvas, scale);
    if (!opts.displayMode) {
      canvas = cropTransparentBounds(canvas, 20, scale, "horizontal");
    }
    return bitmaps.get(canvas)!;
  }

  /** The merged pass's region, copied out like cropMathCapture does. */
  function mergedResult(
    bitmap: FakeBitmap,
    opts: { displayMode?: boolean; trimToInk?: boolean; matchDomInk?: boolean },
    scale: number,
  ): FakeBitmap {
    const canvas = fakeCanvas(bitmap);
    const analysis = analyzeCapture(canvas, opts, scale);
    if (!analysis) throw new Error("no analysis");
    const { x, y, w, h } = analysis.region;
    const out = makeBitmap(w, h);
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const si = ((y + yy) * bitmap.w + x + xx) * 4;
        const di = (yy * w + xx) * 4;
        for (let c = 0; c < 4; c++) out.data[di + c] = bitmap.data[si + c];
      }
    }
    return out;
  }

  function expectSameBitmap(a: FakeBitmap, b: FakeBitmap): void {
    expect(a.w).toBe(b.w);
    expect(a.h).toBe(b.h);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  }

  const RED: Rgba = [255, 0, 0, 255];
  const BLUE: Rgba = [0, 0, 255, 255];

  interface Fixture {
    name: string;
    bitmap: FakeBitmap;
    opts: { displayMode?: boolean; trimToInk?: boolean; matchDomInk?: boolean };
    scale: number;
    region?: { x: number; y: number; w: number; h: number };
  }

  function fixtures(): Fixture[] {
    // Centered ink block: vertical strip + horizontal symmetric crop.
    const centered = makeBitmap(40, 30);
    fillRect(centered, 10, 10, 29, 15, RED);

    // Exposed-row background: the vertical crop exposes row 2 whose
    // leftmost pixel is ink, so the trim/horizontal stages key on a
    // different background than the content check (the legacy helpers
    // sampled (0,0) of their already-cropped input).
    const exposedBg = makeBitmap(20, 30);
    setPx(exposedBg, 0, 2, RED);
    setPx(exposedBg, 5, 10, BLUE);

    // Display math: no horizontal crop.
    const display = makeBitmap(40, 30);
    fillRect(display, 2, 10, 12, 15, RED);

    // Ink near the left edge: nothing removable on the smaller side, so
    // the symmetric horizontal crop must not run.
    const asymmetric = makeBitmap(40, 30);
    fillRect(asymmetric, 2, 10, 10, 15, RED);

    // Ink touching every edge: no crop at all.
    const fullBleed = makeBitmap(12, 12);
    fillRect(fullBleed, 0, 0, 11, 11, RED);

    // matchDomInk ink width over an uncropped canvas (alpha > 8).
    const inkWidth = makeBitmap(20, 6);
    fillRect(inkWidth, 5, 0, 9, 5, RED);

    return [
      {
        name: "centered ink (both crops)",
        bitmap: centered,
        opts: { displayMode: false },
        scale: 2,
        region: { x: 6, y: 10, w: 28, h: 10 },
      },
      {
        name: "exposed-row background + trim",
        bitmap: exposedBg,
        opts: { displayMode: false, trimToInk: true },
        scale: 2,
      },
      {
        name: "exposed-row background (no trim)",
        bitmap: exposedBg,
        opts: { displayMode: false },
        scale: 2,
      },
      {
        name: "display math keeps full width",
        bitmap: display,
        opts: { displayMode: true },
        scale: 2,
      },
      {
        name: "asymmetric margins block the symmetric crop",
        bitmap: asymmetric,
        opts: { displayMode: false },
        scale: 2,
      },
      {
        name: "full-bleed ink is never cropped",
        bitmap: fullBleed,
        opts: { displayMode: false, trimToInk: true },
        scale: 2,
      },
      {
        name: "ink width for matchDomInk",
        bitmap: inkWidth,
        opts: { displayMode: true, matchDomInk: true },
        scale: 2,
      },
    ];
  }

  it("reproduces the legacy crop boundaries exactly", () => {
    for (const f of fixtures()) {
      const legacy = legacyChain(f.bitmap, f.opts, f.scale);
      const merged = mergedResult(f.bitmap, f.opts, f.scale);
      expectSameBitmap(merged, legacy);
    }
  });

  it("computes the expected region for the hand-checked fixture", () => {
    const f = fixtures()[0];
    const analysis = analyzeCapture(fakeCanvas(f.bitmap), f.opts, f.scale);
    expect(analysis!.region).toEqual(f.region);
  });

  it("crops intrinsic display math horizontally like inline math", () => {
    const bitmap = makeBitmap(40, 30);
    fillRect(bitmap, 10, 10, 29, 15, RED);
    const analysis = analyzeCapture(
      fakeCanvas(bitmap),
      { displayMode: true, intrinsicDisplay: true },
      2,
    );
    expect(analysis!.region).toEqual({ x: 6, y: 10, w: 28, h: 10 });
  });

  it("reports content against the top-left pixel with tolerance 4", () => {
    const faint = makeBitmap(8, 8);
    setPx(faint, 4, 4, [4, 4, 4, 4]);
    const analysis = analyzeCapture(fakeCanvas(faint), {}, 2);
    expect(analysis!.hasContent).toBe(false);
    setPx(faint, 4, 4, [5, 5, 5, 5]);
    const analysis2 = analyzeCapture(fakeCanvas(faint), {}, 2);
    expect(analysis2!.hasContent).toBe(true);
  });

  it("measures ink width as the alpha>8 extent inside the region", () => {
    const f = fixtures().find((fx) => fx.name.startsWith("ink width"))!;
    const analysis = analyzeCapture(fakeCanvas(f.bitmap), f.opts, f.scale);
    expect(analysis!.inkWidth).toBe(5);
  });

  it("returns null when pixel access is unavailable", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 4;
    // Not registered in `bitmaps` — the stubbed getImageData throws.
    expect(analyzeCapture(canvas, {}, 2)).toBeNull();
  });
});

describe("raster sandbox (Phase 4)", () => {
  let origRect: typeof Element.prototype.getBoundingClientRect;

  beforeEach(() => {
    vi.mocked(html2canvas).mockClear();
    clearMathRasterCache();
    origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 24,
        right: 80,
        width: 80,
        height: 24,
        toJSON: () => ({}),
      } as DOMRect;
    };
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = origRect;
    setMathRasterSandboxEnabled(false);
  });

  it("captures inside the sandbox iframe when available", async () => {
    setMathRasterSandboxEnabled(true);
    // jsdom iframes are separate realms (their own Element.prototype);
    // swap the contentDocument for a same-realm document so the layout
    // stub applies to sandbox elements like it does in a real browser.
    const origCreate = document.createElement.bind(document);
    const spy = vi.spyOn(document, "createElement").mockImplementation(((
      tag: string,
    ) => {
      const el = origCreate(tag);
      if (tag === "iframe") {
        const doc = document.implementation.createHTMLDocument("sandbox");
        Object.defineProperty(el, "contentDocument", {
          configurable: true,
          get: () => doc,
        });
      }
      return el;
    }) as typeof document.createElement);
    try {
      await renderMathToPng({ tex: "a+b", displayMode: false, resolution: 2 });
      const calls = vi.mocked(html2canvas).mock.calls;
      const target = calls[calls.length - 1][0] as HTMLElement;
      // The capture target lives in the sandbox's document, not the app's
      // — html2canvas clones the owner document, which is the whole point.
      expect(target.ownerDocument).not.toBe(document);
      expect(target.ownerDocument.body).toBeTruthy();
      // The capture host was created in the sandbox document too (the
      // capture root itself is detached again by cleanup).
      const host = target.ownerDocument.getElementById("katex-raster-host");
      expect(host).toBeTruthy();
      expect(host!.ownerDocument).toBe(target.ownerDocument);
    } finally {
      spy.mockRestore();
    }
  });

  it("falls back to the body host when the sandbox cannot be created", async () => {
    setMathRasterSandboxEnabled(true);
    const origCreate = document.createElement.bind(document);
    const spy = vi.spyOn(document, "createElement").mockImplementation(((
      tag: string,
    ) => {
      if (tag === "iframe") throw new Error("iframes blocked");
      return origCreate(tag);
    }) as typeof document.createElement);
    try {
      await renderMathToPng({ tex: "a+b", displayMode: false, resolution: 2 });
      const calls = vi.mocked(html2canvas).mock.calls;
      const target = calls[calls.length - 1][0] as HTMLElement;
      expect(target.ownerDocument).toBe(document);
    } finally {
      spy.mockRestore();
    }
  });
});
