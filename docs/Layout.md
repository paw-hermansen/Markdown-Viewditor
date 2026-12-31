<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Layout Blocks](https://paw-hermansen.github.io/Markdown-Viewditor/Layout.html)
> — or open `Layout.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

# Layout Blocks

Markdown Viewditor arranges content side by side with layout blocks. A layout
container opens and closes with a line of `:::`, and `|||` lines divide it into
cells. A cell holds anything a document can hold — paragraphs, lists, tables,
code, math, SMILES structures, Mermaid diagrams, Vega-Lite charts — and every
cell can carry its own settings. Layouts work in all view modes and export to
HTML, PDF, ODT, and DOCX with the same geometry as the screen. Layout
rendering is loaded lazily — it only activates when your document contains a
`:::` block.

Layout blocks are an Advanced-level feature; the status bar warns about them
when you target the Basic or GitHub compatibility level.

## Quick Start

A container with one `|||` divider is a two-column row. The `border` option
draws the grid, so the cells show:

````
::: {cols=2 border}
Left column
|||
Right column
:::
````

::: {cols=2 border}
Left column
|||
Right column
:::

Everything between two dividers is one cell. With no `cols` option the cells
share the row in equal columns; `border` here only draws the grid around them
(see Borders below).

## Rows and Grids

### Content-Sized Rows (`cols=auto`)

`cols=auto` sizes each cell to its content instead of stretching columns to
equal widths — what a chemical equation wants. Combine it with `valign` and
`align` to center the row:

````
::: {cols=auto valign=center align=center gap=12}
```smiles
CC(=O)O
```
|||
$$+$$
|||
```smiles
OCC
```
|||
$$\rightleftharpoons$$
|||
```smiles
CC(=O)OCC
```
:::
````

::: {cols=auto valign=center align=center gap=12}
```smiles
CC(=O)O
```
|||
$$+$$
|||
```smiles
OCC
```
|||
$$\rightleftharpoons$$
|||
```smiles
CC(=O)OCC
```
:::

### Multi-Row Grids (`cols=2`, `cols=3`)

With `cols=N` the cells fill a grid of `N` columns and wrap into as many rows
as needed. This grid of five cells becomes three rows:

````
::: {cols=2 border}
First cell
|||
Second cell
|||
Third cell
|||
Fourth cell
|||
Fifth cell
:::
````

::: {cols=2 border}
First cell
|||
Second cell
|||
Third cell
|||
Fourth cell
|||
Fifth cell
:::

### Spanning Columns (`span`)

`span` merges cells across columns. A `span=2` cell in a two-column grid takes
the whole row:

````
::: {cols=2 border}
||| {span=2}
A header row spanning both columns
|||
Left
|||
Right
:::
````

::: {cols=2 border}
||| {span=2}
A header row spanning both columns
|||
Left
|||
Right
:::

A cell that does not fit in the remaining columns wraps to the next row.

## Column Widths

Columns share the row equally by default. Three ways to change that:

**`widths` sets them left to right** — weights that split the whole row:

````
::: {widths="60,40" border}
Wider left column
|||
Narrower right column
:::
````

::: {widths="60,40" border}
Wider left column
|||
Narrower right column
:::

**`colN` sets one column**, with any other column setting (here `align`):

````
::: {cols=2 border col2="width=30 align=right"}
Left column takes the remaining width
|||
Right column, 30% wide
:::
````

::: {cols=2 border col2="width=30 align=right"}
Left column takes the remaining width
|||
Right column, 30% wide
:::

**`width=auto` shrinks one column to its content** — useful for a narrow
operator between two structures:

````
::: {cols=3 border col2="width=auto" valign=center}
```smiles
CC(=O)O
```
|||
$$+$$
|||
```smiles
OCC
```
:::
````

::: {cols=3 border col2="width=auto" valign=center}
```smiles
CC(=O)O
```
|||
$$+$$
|||
```smiles
OCC
```
:::

Weights may be any numbers — `widths="3,2"` splits the row in the same ratio as
`widths="60,40"`. An unspecified column takes the width the others leave.

## Borders

`border` is a setting at all three levels. On the container it draws the whole
grid — the look of a table or a math array, with single lines between cells:

````
::: {cols=2 border}
Grid cell
||| {border=false}
A hole in the grid
:::
````

::: {cols=2 border}
Grid cell
||| {border=false}
A hole in the grid
:::

On one cell it draws an emphasis box; on a column it boxes the whole column:

````
::: {cols=2}
||| {border align=center}
Boxed result
|||
Plain cell
:::
````

::: {cols=2}
||| {border align=center}
Boxed result
|||
Plain cell
:::

Settings inherit — container to column to cell — so `border=false` on a cell
punches a hole in a container grid, as in the first example.

## Content Scale (`scale`)

`scale` multiplies everything in a cell — text, math, and diagrams — from
`0.25` to `4`. It inherits like every other setting, so a container can scale
the whole layout while individual cells go their own way:

````
::: {cols=2 border scale=0.75}
||| {scale=1.5}
This cell renders at 150%: $E = mc^2$
|||
This cell renders at 75%: $E = mc^2$
:::
````

::: {cols=2 border scale=0.75}
||| {scale=1.5}
This cell renders at 150%: $E = mc^2$
|||
This cell renders at 75%: $E = mc^2$
:::

A diagram fence has its own `scale` (see [Molecular Structures](Smiles.md));
the two multiply. Scale the cell instead of the fence to enlarge a structure,
its labels, and its neighboring text together.

## Wide Content (`overflow`)

By default wide content shrinks to fit its cell (`overflow=fit`). With
`overflow=scroll` a diagram keeps its size and the cell scrolls — a large
structure in a narrow column stays readable instead of shrinking:

````
::: {cols=2 border}
||| {overflow=scroll}
```smiles {scale=2}
CC(=O)Oc1ccccc1C(=O)O
```
|||
The structure to the left keeps its size and scrolls horizontally.
:::
````

::: {cols=2 border}
||| {overflow=scroll}
```smiles {scale=2}
CC(=O)Oc1ccccc1C(=O)O
```
|||
The structure to the left keeps its size and scrolls horizontally.
:::

The fence's own `fitToWidth` option wins when set; `overflow` is the default
for the fences in the cell. `overflow=wrap` on a `cols=auto` container lets
rows of cells wrap to the next line instead of scrolling.

## Options

Options are written in braces: `::: {cols=2 gap=20}` opens a container,
`col2="width=30 align=right"` configures the second column, and
`||| {span=2}` configures one cell. The first cell takes its settings from a
leading `||| {...}` line right after the container opener.

### Container options

| Option    | Values                              | Default | Description                                            |
| --------- | ----------------------------------- | ------- | ------------------------------------------------------ |
| `cols`    | `row`, `auto`, `1`..`12`            | `row`   | `row` = one row sized by the cells, `auto` = content-sized row, `N` = grid of N columns |
| `gap`     | `0`..`64`                           | `16`    | Space between cells, in CSS px                         |
| `widths`  | e.g. `"60,40"`                      | —       | Column weights left to right; implies `cols`           |
| `align`   | `left`, `center`, `right`           | `left`  | Horizontal alignment for all cells                     |
| `valign`  | `top`, `center`, `bottom`           | `top`   | Vertical alignment for all cells                       |
| `overflow`| `fit`, `scroll`, `wrap`             | `fit`   | Wide content: shrink, scroll, or wrap rows (`cols=auto`) |
| `border`  | `true`, `false`                     | `false` | The array/table grid around all cells                  |
| `scale`   | `0.25`..`4`                         | `1`     | Content scale for all cells                            |
| `col1`..`col12` | column option string, e.g. `"width=30 align=right"` | — | Per-column settings (below)                |
| `#id`     | e.g. `#demo-grid`                       | —       | HTML id for the grid's top-level div (see Grid ids below)              |

### Column options (`colN="..."`)

| Option     | Values                    | Default   | Description                                  |
| ---------- | ------------------------- | --------- | -------------------------------------------- |
| `width`    | `auto`, weight `1`..`100` | `equal`   | Column weight, or content-sized with `auto`  |
| `align`    | `left`, `center`, `right` | inherited | Horizontal alignment for the column's cells  |
| `valign`   | `top`, `center`, `bottom` | inherited | Vertical alignment for the column's cells    |
| `overflow` | `fit`, `scroll`           | inherited | Wide-content default for the column's cells  |
| `border`   | `true`, `false`           | inherited | Boxes the column's cells                     |
| `scale`    | `0.25`..`4`               | inherited | Content scale for the column's cells         |

### Cell options (`||| {...}`)

| Option     | Values                    | Default   | Description                            |
| ---------- | ------------------------- | --------- | -------------------------------------- |
| `span`     | `1`..`12`                 | `1`       | Columns this cell spans                |
| `align`    | `left`, `center`, `right` | inherited | Horizontal alignment                   |
| `valign`   | `top`, `center`, `bottom` | inherited | Vertical alignment                     |
| `overflow` | `fit`, `scroll`           | inherited | Wide content: shrink or scroll         |
| `border`   | `true`, `false`           | inherited | An emphasis box around the cell        |
| `scale`    | `0.25`..`4`               | inherited | Content scale                          |

Every setting inherits from the container through the column to the cell; the
closest value wins.

### Grid ids (`#id`)

A `#name` token in the container's braces gives the grid an HTML `id` — the
same id syntax as `{#custom-id}` on a heading. The id lands on the top-level
`div` of the layout block, which makes that grid styleable from a `<style>`
block or a custom theme. This is how the live demos in
[Custom Themes](CustomThemes.md) keep their CSS out of the rest of the page:

````
::: {cols=2 border #demo-bullets}
- a markdown list
- styled only inside this grid
|||
```css
#demo-bullets ul > li::before {
  content: "🌸 ";
}
```
:::
````

Ids are identity, not settings: they never inherit. `#id` on a
`<!-- layout: ... -->` directive or a `||| {...}` cell is ignored (an
inherited id would duplicate across grids), and `!id` is accepted as a
no-op. Ids must be unique in a document, exactly like heading ids.

### Document-wide defaults

HTML comment directives set the same options for every layout block that
follows, so a document does not repeat them:

````
<!-- layout: cols=2 gap=20 -->
````

An option on the container still overrides the directive. `!` resets one:
`::: {!gap}` returns the gap to its default, and `<!-- layout: !cols -->`
clears the directive's value.

## Export Behavior

Layouts export everywhere with the same grid geometry as the screen:

- **HTML** (single file and bundle) renders exactly like the screen, styles
  included.
- **PDF, ODT, and DOCX** render the grid as a table with the same column
  widths. Borders draw as single lines between cells; content-sized columns
  (`width=auto`) measure their content; text and diagrams in a scaled cell
  come out scaled (ODT and DOCX round text sizes to half-points).
- Diagrams and math clamp to their cell's width in every export, so a
  structure in a 40% column stays inside that column on the page.

### Download as PNG

Block visuals inside layout cells (math, Mermaid diagrams, Vega-Lite charts
and SMILES structures) get the same hover/tap download chip as they do
outside a layout, so each cell's visual can be saved as a PNG. The layout
container itself has no download chip.
