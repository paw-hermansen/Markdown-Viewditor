# Diagram Color Contracts

The universal color model every diagram extension consumes: Mermaid,
Vega-Lite, and future libraries that render with settable colors. One seed
plus one voice produces every surface and every data scale, so a document
mixing diagram types shows one palette per theme.

Code: `src/lib/utils/diagram-colors.ts`. The engine adapters are
`src/lib/extensions/mermaid/theme.ts` (Mermaid `themeVariables`/C4/sankey)
and `src/lib/extensions/vega-lite/theme-config.ts` (Vega `config` + the five
`config.range` roles). This guide is the only home for the model's numbers;
the user docs describe the look, not the solve.

## Architecture

```
seed (7 tokens)  ×  voice (quiet | tinted)  →  DiagramPalette
  ├─ surfaces: page, box, boxBorder, subtle, border, ink, inkMuted, accent
  └─ scales:   categoryFill, categoryMark, ordinal, ramp, heatmap, diverging
                                  ↓                      ↓
                        Mermaid adapter          Vega-Lite adapter
```

The seed comes from one of three places, and where it comes from decides
what else may touch the palette:

| Mode                                                         | Seed                                                                            | App theme can steer series colors? |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- | ---------------------------------- |
| Adaptive voices (`quiet`, `tinted`)                          | live `#viewer-content` tokens                                                   | yes (`--diagram-category-*`)       |
| Adaptive in export ("keep the document's diagram themes" on) | `--accent` live, surfaces/inks from the built-in light skin (`lightProjection`) | yes                                |
| Universal fixed themes (`paper`, `charcoal`, `ocean`, …)     | the theme's immutable seed table                                                | no — self-contained                |
| Neutral export (that option off)                             | the fixed neutral light look                                                    | no — must not depend on the editor |

## The two voices

- **`quiet`** (default) — gray boxes, theme-tinted gray series and ramps.
  Tufte's "smallest effective difference": "don't separate two categories
  with red vs blue when light gray vs dark gray does the job."
- **`tinted`** — one muted accent-family box fill (the forest look), the
  muted categorical wheel for series, accent-anchored ramps.

Both follow the selected app theme. `MermaidThemeResolution.scheme` and the
Vega-Lite `theme` option carry the voice; the type is `DiagramScheme`.

## The 14 universal fixed themes

Seven light/dark pairs in `FIXED_DIAGRAM_THEMES`, each a 7-token seed plus a
voice: `paper`/`charcoal` (tinted), `mono`/`mono-dark` (quiet),
`pine`/`pine-dark`, `ocean`/`ocean-dark`, `warm`/`warm-dark`,
`nord-light`/`nord`, `github-light`/`github-dark` (all tinted).

Names are deliberately distinct from Mermaid's 10 upstream stock themes
(`default`, `dark`, `forest`, `neutral`, `neo`, `neo-dark`, `redux`,
`redux-dark`, `redux-color`, `redux-dark-color`), so every theme name has
one meaning across libraries. Aliases: `light` → `paper` everywhere,
`dark` → `charcoal` in Vega-Lite only (Mermaid keeps `dark` as its stock
theme). `resolveFixedDiagramTheme(name, allowDarkAlias)` resolves them.

Fixed themes paint their own page (`paintBackground`) — that is what makes
them legible on any document background and identical in every export.

## The bands and the scale roles

The fill/mark split is the model's core distinction. It is **measured**, not
asserted: `__tests__/theme-palette-integration.test.ts` measures the
area-weighted mean contrast of every Mermaid family's theme-driven fills and
pins each family to a band.

| Role              | Rule                                                                                                                         | Consumers                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `categoryFill`    | page-polarity areas carrying text: `1.15–2.5:1` off the page, so the theme's label ink clears 4.5:1 on every fill            | Mermaid pie/mindmap/gitGraph/journey/sankey; Vega-Lite `arc` and `rect`+`text` specs |
| `categoryMark`    | data marks with no text on them: `3.3/5.2:1` (light) and `6.5/9:1` (dark) alternating                                        | Vega-Lite bars/lines/points/areas (`mark.color` = slot 0); Mermaid `xychart`         |
| `ordinal`, `ramp` | monotone, ends at `1.3:1` and `7.5:1`                                                                                        | Vega-Lite ranked/sequential encodings                                                |
| `heatmap`         | wide monotone sweep `1.08:1` (zero recedes) to `8.0:1`; `tinted` rotates hue `+35°` across the sweep for cell discrimination | Vega-Lite quantitative `rect` grids                                                  |
| `diverging`       | symmetric arms around a page-neutral midpoint (`1.1:1`, so zero = quiet); complement hue ↔ accent hue                        | Vega-Lite `domainMid` scales                                                         |

Three rules the whole model obeys:

1. **Spread order.** Category slots draw raw entry `(i * SERIES_STRIDE) % 12`
   with `SERIES_STRIDE = 5` (coprime with 12): adjacent pie slices or bars
   never sit on adjacent palette entries. Ramps are never spread — ordered
   data must read low → high.
2. **Linear lightness, not linear contrast.** Ramps sweep HSL lightness
   between two contrast endpoints. WCAG contrast is a reciprocal of
   luminance, so equal contrast steps bunch every color at the dark end —
   a discrete consumer sampling the ramp then gets colors that all look
   alike. Endpoints keep the contrast contracts exactly (they are solved
   through `contrastColor`).
3. **One seed is enough.** Every derived color comes from `--accent` (hue +
   saturation) and `--bg-primary` (page polarity). A custom theme that sets
   only those two gets a coherent diagram palette; the other five tokens
   fill surfaces and inks.

Vega-Lite's `config.range` has five roles and the adapter fills all of them.
`category` is a bare array (ordinal scales hand nominal domains their slots
in order, which is what keeps the spread order). The other four carry a
**scheme object** (`{ scheme: <array> }`) so Vega interpolates the ramp — a
bare array would hand a short domain the ramp's first slots, its palest end.
Pinned by the ramp test in
`src/lib/extensions/vega-lite/__tests__/upgrade-contract.test.ts`.

## Custom-theme hooks (`#viewer-content`)

| Hook                                            | Meaning                                                                                                                                             |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--diagram-category-1` … `--diagram-category-8` | Explicit series colors. Win in **both** voices and **every** library. Gaps keep each band's derived colors (`fillCategorySlots`).                   |
| `--diagram-category-scheme`                     | A named Vega scheme (`tableau10`, `set2`, …) for Vega-Lite's `config.range.category`. Ignored when explicit slots are set. Vega-specific by nature. |
| `--vega-category-1` … `--vega-category-8`       | Deprecated per-slot alias for `--diagram-category-*`. Still read.                                                                                   |
| `--mermaid-main-bkg`                            | Pins Mermaid's node fill (the pre-base-theme escape hatch). Adaptive voices only.                                                                   |

## Export matrix

The ODT/DOCX dialog's **"Keep the document's diagram themes"** (per format,
default on) decides the whole matrix, identically for every diagram library:

| Output                       | Adaptive voices            | Fixed themes           |
| ---------------------------- | -------------------------- | ---------------------- |
| Viewer, HTML export          | the app theme              | as pinned              |
| PDF — "Theme" output style   | the app theme              | as pinned              |
| PDF — "Neutral" output style | the app theme's light form | as pinned              |
| ODT/DOCX — option on         | the app theme's light form | as pinned              |
| ODT/DOCX — option off        | the neutral light look     | the neutral light look |

The **light form** keeps the theme's color family (its `--accent` hue
travels to paper) on built-in light skin surfaces. A dark theme exports as
its light form, never dark boxes on white paper.

## File map

| File                                                                     | Role                                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `src/lib/utils/diagram-colors.ts`                                        | seed tokens, fixed theme catalog, bands, ramps, hooks                     |
| `src/lib/extensions/mermaid/theme.ts`                                    | Mermaid adapter + theme resolution (stock vs fixed vs scheme)             |
| `src/lib/extensions/vega-lite/theme-config.ts`                           | Vega adapter: `VegaThemeContext`, `chooseCategoryBand`, `buildVegaConfig` |
| `src/lib/extensions/vega-lite/schema.ts`                                 | `theme` option values and alias resolution                                |
| `src/lib/utils/__tests__/diagram-colors.test.ts`                         | palette contracts (contrast bands, ramps, hooks)                          |
| `src/lib/extensions/mermaid/__tests__/theme-palette-integration.test.ts` | the A/B tripwire and the polarity measurement                             |
