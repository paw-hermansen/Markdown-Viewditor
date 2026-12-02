/**
 * Formula corpus for the raster-bench harness
 * (Phase 0 measurement + spike #2 batch-slicing equality).
 *
 * Chosen to cover the geometry families that stress KaTeX capture:
 * inline vs display, fractions, deep sub/superscripts, radicals, wide
 * accents, extensible braces, `\left(...\right)` stretchy delimiters,
 * cases/matrices (vlist geometry), equation tags (the layout-width path),
 * and mhchem output. Keep this list stable — spike #2 results are only
 * comparable across runs when the corpus is.
 */
export interface CorpusFormula {
  name: string;
  /** LaTeX source without delimiters. */
  tex: string;
  displayMode: boolean;
}

export const CORPUS: CorpusFormula[] = [
  { name: "inline-basic", tex: "x^2 + y^2 = z^2", displayMode: false },
  { name: "inline-frac", tex: "\\frac{a+b}{c+d}", displayMode: false },
  {
    name: "inline-scripts",
    tex: "a_{i,j}^{(2)} + \\epsilon_0 + x^{n-1}",
    displayMode: false,
  },
  { name: "inline-sqrt", tex: "\\sqrt{x^2+1}", displayMode: false },
  {
    name: "inline-accents",
    tex: "\\vec{v} + \\dot{x} + \\tilde{y} + \\hat{z}",
    displayMode: false,
  },
  {
    name: "inline-text",
    tex: "\\text{speed} = \\frac{\\text{distance}}{\\text{time}}",
    displayMode: false,
  },
  {
    name: "inline-ce",
    tex: "\\ce{H2O + CO2 -> H2CO3}",
    displayMode: false,
  },
  { name: "inline-pu", tex: "\\pu{123 kJ/mol}", displayMode: false },
  {
    name: "inline-sum",
    tex: "\\sum_{i=0}^{n} \\binom{n}{i}",
    displayMode: false,
  },
  {
    name: "display-nested-sqrt",
    tex: "\\sqrt{\\frac{1}{n}\\sum_{i=1}^{n} x_i^2}",
    displayMode: true,
  },
  {
    name: "display-wide-accents",
    tex: "\\widehat{ABC} + \\widetilde{XYZ} + \\overline{PQ}",
    displayMode: true,
  },
  {
    name: "display-overbrace",
    tex: "\\overbrace{a+b+c+\\cdots+z}^{\\text{letters}}",
    displayMode: true,
  },
  {
    name: "display-underbrace",
    tex: "\\underbrace{x_1 + x_2 + \\cdots + x_n}_{n}",
    displayMode: true,
  },
  {
    name: "display-left-right",
    tex: "\\left(\\frac{1}{2}x + 1\\right)\\left[\\frac{y}{z}\\right]",
    displayMode: true,
  },
  {
    name: "display-cases",
    tex: "\\begin{cases} x & x > 0 \\\\ -x & x \\le 0 \\\\ 0 & x = 0 \\end{cases}",
    displayMode: true,
  },
  {
    name: "display-matrix",
    tex: "\\begin{pmatrix} 1 & 2 & 3 \\\\ 4 & 5 & 6 \\end{pmatrix}",
    displayMode: true,
  },
  {
    name: "display-tag",
    tex: "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi} \\tag{1}",
    displayMode: true,
  },
  {
    name: "display-integral",
    tex: "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}",
    displayMode: true,
  },
  {
    name: "display-prod",
    tex: "\\prod_{k=1}^{N} (1 + q^k)",
    displayMode: true,
  },
  {
    name: "display-ce",
    tex: "\\ce{SO4^2- + Ba^2+ -> BaSO4 v}",
    displayMode: true,
  },
];
