# Example images

Rendered example images used by [README.md](../../README.md) and the docs
landing page [docs/index.md](../../docs/index.md) — math, chemistry,
diagrams, charts and layouts produced by **Markdown Viewditor itself**.

Do not hand-edit these files. They are generated from the markdown fixtures
in [`scripts/readme-assets/`](../../scripts/readme-assets/) by
[`scripts/build-readme-assets.mjs`](../../scripts/build-readme-assets.mjs),
which drives the app's own render/export pipeline (the same Playwright
harness `scripts/build-docs.mjs` uses), so the images always show exactly
what the app produces.

## How to regenerate

```bash
npm install
npx playwright install chromium   # one-time browser install

npm run docs:assets               # rebuild every image in this folder
```

Rebuild only some images by naming them:

```bash
node scripts/build-readme-assets.mjs mermaid smiles
```

Valid names: `math`, `chem`, `mermaid`, `smiles`, `vega-lite`, `layout`,
`theme-light`, `theme-dark`.

## Format policy

- **PNG at 3× device scale** for rendered text (KaTeX math, chemistry,
  layout blocks, theme pair) — exact pixels of the app's render, crisp on
  HiDPI displays.
- **Standalone vector SVG** for diagrams whose inline SVG is
  self-contained (Mermaid, SMILES, Vega-Lite). The generator checks
  self-containment (no `var(--…)` or `@import` dependencies) and falls back
  to a PNG capture automatically when the check fails.
- SVG post-processing is limited to the root `<svg …>` opening tag: the XML
  namespace and, for `width="100%"` SVGs (Mermaid), a concrete pixel size
  taken from the `viewBox`. Never rewrite attributes inside the document —
  replacing the first `height="…"` anywhere once corrupted a node's label
  rect.

## The images

| File             | Format     | Fixture        | Theme          | Shows                                                                 |
| ---------------- | ---------- | -------------- | -------------- | --------------------------------------------------------------------- |
| `math.png`       | PNG 3×     | `math.md`      | atom-one-light | Inline and display KaTeX math                                         |
| `chem.png`       | PNG 3×     | `chemistry.md` | atom-one-light | mhchem equations, isotopes, physical units                            |
| `mermaid.svg`    | Vector SVG | `mermaid.md`   | atom-one-light | A Mermaid flowchart                                                   |
| `smiles.svg`     | Vector SVG | `smiles.md`    | atom-one-light | Aspirin drawn from a SMILES string                                    |
| `vega-lite.svg`  | Vector SVG | `vega-lite.md` | atom-one-light | A Vega-Lite line chart with points                                    |
| `layout.png`     | PNG 3×     | `layout.md`    | atom-one-light | A layout block: text next to a SMILES structure                       |
| `theme-light.png`| PNG 3×     | `theme-pair.md`| github-light   | "One source, any theme" — the light half                             |
| `theme-dark.png` | PNG 3×     | `theme-pair.md`| github-dark    | The same source in a dark theme                                       |

`atom-one-light` is the theme the published docs are exported with (see
`DEFAULT_THEME` in the generator); the theme pair uses two of the built-in
themes from `src/lib/styles/highlight/`.

## Where they are used

| Image(s)                                | Used in                                                |
| --------------------------------------- | ------------------------------------------------------ |
| `theme-light.png`, `theme-dark.png`     | README "Plain Text In, Publication Out"; docs/index.md "One Source, Any Theme" |
| `math.png`, `chem.png`                  | README "Technical notation"; docs/index.md "Feature Gallery" |
| `mermaid.svg`, `smiles.svg`, `vega-lite.svg`, `layout.png` | README "Technical notation"; docs/index.md "Feature Gallery" |

## Fixture sources

The canonical fixtures live in `scripts/readme-assets/` (the generator
resolves relative links and images against them). They are reproduced here
so each image can be re-created from this page alone.

### `math.md` → `math.png`

```markdown
The quadratic formula $x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}$ solves $ax^2 + bx + c = 0$.

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$
```

Inline math in a sentence plus a display formula.

### `chemistry.md` → `chem.png`

```markdown
Water is $\ce{H2O}$; the reaction $\ce{CO2 + C -> 2CO}$ runs hot.

$$
\ce{2H2 + O2 -> 2H2O}
$$

Isotopes ($\ce{^{227}_{90}Th}$) and physical units ($\pu{123 kJ/mol}$) work too.
```

An inline equation, a display reaction, and an isotope + `\pu` unit.

### `mermaid.md` → `mermaid.svg`

````markdown
```mermaid
graph LR
    A[Plain text] --> B[Markdown Viewditor]
    B --> C[HTML · PDF · ODT · DOCX]
```
````

A three-node flowchart. Keep the labels short-ish: node boxes size to their
labels, and very long labels wrap and make the diagram wide.

### `smiles.md` → `smiles.svg`

````markdown
```smiles
CC(=O)Oc1ccccc1C(=O)O
```
````

Aspirin (`CC(=O)Oc1ccccc1C(=O)O`) — the same structure appears in the
layout example.

### `vega-lite.md` → `vega-lite.svg`

````markdown
```vega-lite
{
  "data": {
    "values": [
      {"x": 1, "y": 2}, {"x": 2, "y": 5}, {"x": 3, "y": 4},
      {"x": 4, "y": 7}, {"x": 5, "y": 6}, {"x": 6, "y": 9}
    ]
  },
  "mark": { "type": "line", "point": true, "interpolate": "monotone" },
  "encoding": {
    "x": { "field": "x", "type": "quantitative", "title": "Month" },
    "y": { "field": "y", "type": "quantitative", "title": "Signal" }
  },
  "width": 360,
  "height": 220
}
```
````

A small line chart with points; `width`/`height` fix the exported SVG size.

### `layout.md` → `layout.png`

````markdown
::: {cols=2 widths="60,40"}
Aspirin is a common painkiller — $\ce{C9H8O4}$, molar mass $\pu{180.16 g/mol}$. Its structure comes from a plain-text SMILES string.

|||

```smiles {scale=1.2 align=center}
CC(=O)Oc1ccccc1C(=O)O
```

:::
````

Two columns: chemistry-flavored text beside a scaled, centered structure.

### `theme-pair.md` → `theme-light.png` + `theme-dark.png`

```markdown
# Field Notes

Plain text **stays** plain text — the theme decides how it looks.

$$
f(x) = \frac{1}{\sigma\sqrt{2\pi}}\,e^{-\frac{(x-\mu)^2}{2\sigma^2}}
$$

| Sample | Value |
| ------ | ----- |
| α      | 0.42  |
| β      | 1.07  |
```

Rendered twice — once with `github-light`, once with `github-dark` — to
show that presentation lives in the theme, not in the source.
