/**
 * MathML → OMML converter (EXPORT-PLAN 8.7). Handcrafted MathML fixtures pin
 * the construct mapping; a few real KaTeX cases pin the actual input shape.
 * `null` = the caller degrades to TeX source + warning.
 */
import { describe, it, expect } from "vitest";
import { mathmlToOmml, parseMathml } from "../docx/omml";
import { renderMathToMathml } from "../math-render";

function omml(inner: string): string | null {
  return mathmlToOmml(
    `<math xmlns="http://www.w3.org/1998/Math/MathML">${inner}</math>`,
  );
}

function ommlDisplay(inner: string): string | null {
  return mathmlToOmml(
    `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">${inner}</math>`,
  );
}

describe("parseMathml", () => {
  it("parses elements, attributes, text, and entities", () => {
    const root = parseMathml(
      '<math display="block"><mrow><mi>a</mi><mo>&lt;</mo>text</mrow></math>',
    );
    expect(root).not.toBeNull();
    expect(root!.name).toBe("math");
    expect(root!.attrs.display).toBe("block");
    const mrow = root!.children[0] as ReturnType<typeof parseMathml>;
    expect((mrow as { name: string }).name).toBe("mrow");
  });

  it("strips namespace prefixes from element names", () => {
    const root = parseMathml('<m:math xmlns:m="x"><m:mi>y</m:mi></m:math>');
    expect(root!.name).toBe("math");
    expect((root!.children[0] as { name: string }).name).toBe("mi");
  });
});

describe("mathmlToOmml run mapping", () => {
  it("italicizes single-letter mi, upright multi-char mi and mn", () => {
    const out = omml("<mi>x</mi><mn>2</mn><mi>sin</mi>")!;
    expect(out).toContain('<m:sty m:val="i"/>');
    expect(out).toContain('<m:t xml:space="preserve">x</m:t>');
    expect(out).toContain('<m:t xml:space="preserve">2</m:t>');
    // "sin" is upright — only one m:sty="i" (for x).
    expect(out.split('m:sty m:val="i"').length - 1).toBe(1);
    expect(out).toContain('m:sty m:val="p"');
  });

  it("honors mathvariant", () => {
    const out = omml('<mi mathvariant="bold-italic">v</mi>')!;
    expect(out).toContain('<m:sty m:val="bi"/>');
    const ds = omml('<mi mathvariant="double-struck">R</mi>')!;
    expect(ds).toContain('<m:scr m:val="double-struck"/>');
  });

  it("escapes text content", () => {
    const out = omml("<mtext>a &lt; b &amp; c</mtext>")!;
    expect(out).toContain('<m:t xml:space="preserve">a &lt; b &amp; c</m:t>');
  });
});

describe("mathmlToOmml structure mapping", () => {
  it("msup/msub/msubsup → m:sSup/m:sSub/m:sSubSup", () => {
    expect(omml("<msup><mi>x</mi><mn>2</mn></msup>")).toContain(
      "<m:sSup><m:e>",
    );
    expect(omml("<msub><mi>x</mi><mn>2</mn></msub>")).toContain("<m:sSub>");
    const both = omml("<msubsup><mi>x</mi><mn>2</mn><mn>3</mn></msubsup>")!;
    expect(both).toContain("<m:sSubSup>");
    expect(both.indexOf("<m:sub>")).toBeLessThan(both.indexOf("<m:sup>"));
  });

  it("mfrac → m:f with num/den", () => {
    const out = omml("<mfrac><mi>a</mi><mi>b</mi></mfrac>")!;
    expect(out).toContain("<m:f>");
    expect(out).toContain("<m:num>");
    expect(out).toContain("<m:den>");
  });

  it("msqrt hides its degree; mroot carries one", () => {
    const sqrt = omml("<msqrt><mi>x</mi></msqrt>")!;
    expect(sqrt).toContain('<m:degHide m:val="1"/>');
    expect(sqrt).toContain("<m:deg/>");
    const root = omml("<mroot><mi>x</mi><mn>3</mn></mroot>")!;
    expect(root).toContain("<m:deg>");
    expect(root).not.toContain("degHide");
  });

  it("fenced mrow → m:d with begChr/endChr and grow", () => {
    const out = omml(
      '<mrow><mo fence="true" stretchy="true">(</mo><mi>x</mi><mo fence="true" stretchy="true">)</mo></mrow>',
    )!;
    expect(out).toContain("<m:d>");
    expect(out).toContain(
      '<m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/><m:grow m:val="1"/></m:dPr>',
    );
  });

  it("mfenced → m:d with grow and separator cells", () => {
    const out = omml(
      '<mfenced open="[" close="]"><mi>a</mi><mi>b</mi></mfenced>',
    )!;
    expect(out).toContain(
      '<m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/><m:grow m:val="1"/></m:dPr>',
    );
    expect(out.split("<m:e>").length - 1).toBe(2);
  });

  it("leaves unbalanced fences as plain sequence", () => {
    const out = omml('<mrow><mo fence="true">(</mo><mi>x</mi></mrow>')!;
    expect(out).not.toContain("<m:d>");
    expect(out).toContain(">x<");
  });

  it("munder/mover/munderover → limit placement", () => {
    const under = omml("<munder><mi>x</mi><mi>i</mi></munder>")!;
    expect(under).toContain("<m:limLow>");
    const over = omml("<mover><mi>x</mi><mi>i</mi></mover>")!;
    expect(over).toContain("<m:limUpp>");
    const both = omml(
      "<munderover><mi>x</mi><mi>i</mi><mi>n</mi></munderover>",
    )!;
    expect(both).toContain("<m:limUpp>");
    expect(both).toContain("<m:limLow>");
  });

  it("keeps non-large display operators as limit placement", () => {
    const out = ommlDisplay(
      "<munder><mrow><mi>lim</mi><mo>⁡</mo></mrow><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder>",
    )!;
    expect(out).toContain("<m:limLow>");
    expect(out).not.toContain("<m:nary>");
  });

  it("accent over → m:acc with the accent char", () => {
    const out = omml(
      '<mover accent="true"><mi>x</mi><mo stretchy="true">→</mo></mover>',
    )!;
    expect(out).toContain("<m:acc>");
    expect(out).toContain('<m:chr m:val="→"/>');
  });

  it("mtable → m:m rows; single column → m:eqArr", () => {
    const matrix = omml(
      "<mtable><mtr><mtd><mi>a</mi></mtd><mtd><mi>b</mi></mtd></mtr>" +
        "<mtr><mtd><mi>c</mi></mtd><mtd><mi>d</mi></mtd></mtr></mtable>",
    )!;
    expect(matrix).toContain("<m:m>");
    expect(matrix.split("<m:mr>").length - 1).toBe(2);
    const cases = omml(
      "<mtable><mtr><mtd><mi>a</mi></mtd></mtr><mtr><mtd><mi>b</mi></mtd></mtr></mtable>",
    )!;
    expect(cases).toContain("<m:eqArr>");
    expect(cases).not.toContain("<m:m>");
  });

  it("menclose strike → struck runs; other notations pass through", () => {
    const out = omml(
      '<menclose notation="horizontalstrike"><mi>x</mi></menclose>',
    )!;
    expect(out).toContain("<w:strike/>");
    const boxed = omml('<menclose notation="box"><mi>x</mi></menclose>')!;
    expect(boxed).not.toContain("<w:strike/>");
  });

  it("mstyle is transparent (fontsize wrapper from renderMathToMathml)", () => {
    const out = omml('<mstyle mathsize="200%"><mi>x</mi></mstyle>')!;
    expect(out).toContain("<m:r>");
    expect(out).not.toContain("mstyle");
    expect(
      mathmlToOmml(renderMathToMathml("x^2", true, { fontsize: 2 })),
    ).toContain("<m:r>");
  });

  it("unknown constructs return null (caller degrades to TeX)", () => {
    expect(omml("<mweird>x</mweird>")).toBeNull();
    expect(mathmlToOmml("not xml at all")).toBeNull();
    expect(mathmlToOmml("")).toBeNull();
  });
});

describe("mathmlToOmml display n-ary operators", () => {
  it("converts display sum limits to m:nary with the following operand", () => {
    const out = mathmlToOmml(renderMathToMathml("\\sum_{i=1}^n x_i", true))!;
    expect(out).toContain("<m:nary>");
    expect(out).toContain('<m:chr m:val="∑"/>');
    expect(out).toContain('<m:limLoc m:val="undOvr"/>');
    expect(out).not.toContain("<m:limUpp>");
    const nary = out.slice(out.indexOf("<m:nary>"));
    expect(nary.indexOf("</m:naryPr>")).toBeLessThan(nary.indexOf("<m:sub>"));
    expect(nary.indexOf("<m:sub>")).toBeLessThan(nary.indexOf("<m:sup>"));
    expect(nary.indexOf("<m:sup>")).toBeLessThan(nary.indexOf("<m:e>"));
    expect(
      nary.slice(nary.indexOf("<m:sub>"), nary.indexOf("</m:sub>")),
    ).toContain("i");
    expect(
      nary.slice(nary.indexOf("<m:sup>"), nary.indexOf("</m:sup>")),
    ).toContain("n");
    expect(nary.slice(nary.indexOf("<m:e>"))).toContain("x");
  });

  it("maps display integrals to subSup limits by default", () => {
    const out = mathmlToOmml(renderMathToMathml("\\int_0^1 f(x)\\,dx", true))!;
    expect(out).toContain('<m:chr m:val="∫"/>');
    expect(out).toContain('<m:limLoc m:val="subSup"/>');
    const nary = out.slice(out.indexOf("<m:nary>"));
    expect(nary.slice(nary.indexOf("<m:e>"))).toContain("f");
    expect(out).not.toContain("<m:sSubSup>");
  });

  it("honors explicit limits and nolimits placement", () => {
    const limits = mathmlToOmml(
      renderMathToMathml("\\int\\limits_0^1 f(x)\\,dx", true),
    )!;
    expect(limits).toContain('<m:chr m:val="∫"/>');
    expect(limits).toContain('<m:limLoc m:val="undOvr"/>');

    const nolimits = mathmlToOmml(
      renderMathToMathml("\\sum\\nolimits_{i=1}^n x_i", true),
    )!;
    expect(nolimits).toContain('<m:chr m:val="∑"/>');
    expect(nolimits).toContain('<m:limLoc m:val="subSup"/>');
  });

  it("fills required sub/sup arguments and hides missing limits", () => {
    const subOnly = mathmlToOmml(renderMathToMathml("\\sum_{i=1} x_i", true))!;
    expect(subOnly).toContain("<m:sub>");
    expect(subOnly).toContain("<m:sup/>");
    expect(subOnly).toContain('<m:supHide m:val="1"/>');
    expect(subOnly).not.toContain("m:subHide");

    const supOnly = mathmlToOmml(renderMathToMathml("\\sum^{n} x_i", true))!;
    expect(supOnly).toContain("<m:sub/>");
    expect(supOnly).toContain("<m:sup>");
    expect(supOnly).toContain('<m:subHide m:val="1"/>');
    expect(supOnly).not.toContain("m:supHide");

    const bareSum = mathmlToOmml(renderMathToMathml("\\sum x_i", true))!;
    expect(bareSum).toContain('<m:chr m:val="∑"/>');
    expect(bareSum).toContain('<m:limLoc m:val="undOvr"/>');
    expect(bareSum).toContain("<m:sub/>");
    expect(bareSum).toContain("<m:sup/>");
    expect(bareSum).toContain('<m:subHide m:val="1"/>');
    expect(bareSum).toContain('<m:supHide m:val="1"/>');
    const pr = bareSum.slice(
      bareSum.indexOf("<m:naryPr>"),
      bareSum.indexOf("</m:naryPr>"),
    );
    expect(pr.indexOf("<m:chr")).toBeLessThan(pr.indexOf("<m:limLoc"));
    expect(pr.indexOf("<m:limLoc")).toBeLessThan(pr.indexOf("<m:subHide"));
    expect(pr.indexOf("<m:subHide")).toBeLessThan(pr.indexOf("<m:supHide"));

    const bareInt = mathmlToOmml(renderMathToMathml("\\int x\\,dx", true))!;
    expect(bareInt).toContain('<m:chr m:val="∫"/>');
    expect(bareInt).toContain('<m:limLoc m:val="subSup"/>');
    expect(bareInt).toContain('<m:subHide m:val="1"/>');
    expect(bareInt).toContain('<m:supHide m:val="1"/>');
  });

  it("keeps display n-ary conversion inside delimiters and fractions", () => {
    const delimited = mathmlToOmml(
      renderMathToMathml("\\left(\\sum_{i=1}^n x_i\\right)+y", true),
    )!;
    expect(delimited).toContain("<m:d>");
    expect(delimited).toContain("<m:nary>");
    const fraction = mathmlToOmml(
      renderMathToMathml("\\frac{\\sum_i x_i}{n}", true),
    )!;
    expect(fraction).toContain("<m:f>");
    expect(fraction).toContain("<m:nary>");
  });

  it("does not convert inline large operators to m:nary", () => {
    for (const tex of [
      "\\sum_{i=1}^n x_i",
      "\\int_0^1 f\\,dx",
      "\\sum x_i",
      "\\displaystyle \\sum_{i=1}^n x_i",
    ]) {
      const out = mathmlToOmml(renderMathToMathml(tex, false))!;
      expect(out, tex).not.toContain("<m:nary>");
    }
    const sum = mathmlToOmml(renderMathToMathml("\\sum_{i=1}^n x_i", false))!;
    expect(sum).toContain("<m:sSubSup>");
  });

  it("leaves largeop=false operators as plain runs in display math", () => {
    const out = mathmlToOmml(renderMathToMathml("\\smallint x\\,dx", true))!;
    expect(out).not.toContain("<m:nary>");
    expect(out).toContain("∫");
  });
});

describe("mathmlToOmml against real KaTeX output", () => {
  it("converts fractions, roots, and scripts", () => {
    for (const tex of ["\\frac{1}{2}", "x^2", "\\sqrt{x + 1}", "a_{i}^{n}"]) {
      const mathml = renderMathToMathml(tex, true);
      const out = mathmlToOmml(mathml);
      expect(out, `no OMML for ${tex}`).not.toBeNull();
      expect(out).not.toContain("mweird");
    }
    expect(mathmlToOmml(renderMathToMathml("\\frac{1}{2}", true))).toContain(
      "<m:f>",
    );
  });

  it("converts delimiters and mhchem", () => {
    for (const tex of ["\\left( x \\right)", "\\ce{H2O}", "\\sum_{i}^{n}"]) {
      const out = mathmlToOmml(renderMathToMathml(tex, true));
      expect(out, `no OMML for ${tex}`).not.toBeNull();
    }
    expect(
      mathmlToOmml(renderMathToMathml("\\left( x \\right)", true)),
    ).toContain("<m:d>");
  });
});
