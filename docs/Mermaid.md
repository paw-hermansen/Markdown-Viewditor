<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Mermaid Diagrams](https://paw-hermansen.github.io/Markdown-Viewditor/Mermaid.html)
> — or open `Mermaid.md` in Markdown Viewditor.
<!-- export: !skip -->

# Mermaid Diagrams

Markdown Viewditor renders diagrams via [Mermaid](https://mermaid.ai). Diagrams work in all view modes and export to every format (HTML, PDF, ODT, DOCX). Mermaid is loaded lazily — it only activates when your document contains a `mermaid` code block.

## Quick Start

Write a fenced code block with the `mermaid` language identifier:

````
```mermaid
graph LR
    A[Start] --> B[End]
```
````

```mermaid
graph LR
    A[Start] --> B[End]
```

## Diagram Types

Mermaid supports many diagram types. Here are some common ones:

### Flowchart

````
```mermaid
flowchart TD
    A[Input] --> B{Valid?}
    B -->|Yes| C[Process]
    B -->|No| D[Error]
    C --> E[Output]
```
````

```mermaid
flowchart TD
    A[Input] --> B{Valid?}
    B -->|Yes| C[Process]
    B -->|No| D[Error]
    C --> E[Output]
```

### Sequence Diagram

````
```mermaid
sequenceDiagram
    participant U as User
    participant S as Server
    U->>S: Request
    S-->>U: Response
```
````

```mermaid
sequenceDiagram
    participant U as User
    participant S as Server
    U->>S: Request
    S-->>U: Response
```

### Class Diagram

````
```mermaid
classDiagram
    class Animal {
        +String name
        +makeSound()
    }
    class Dog {
        +fetch()
    }
    Animal <|-- Dog
```
````

```mermaid
classDiagram
    class Animal {
        +String name
        +makeSound()
    }
    class Dog {
        +fetch()
    }
    Animal <|-- Dog
```

### State Diagram

````
```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Running: start
    Running --> Idle: stop
    Running --> [*]: exit
```
````

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Running: start
    Running --> Idle: stop
    Running --> [*]: exit
```

### Gantt Chart

````
```mermaid
gantt
    title Project Timeline
    section Design
    Sketch      :a1, 2024-01-01, 5d
    Prototype   :a2, after a1, 7d
    section Build
    Develop     :b1, after a2, 14d
```
````

```mermaid
gantt
    title Project Timeline
    section Design
    Sketch      :a1, 2024-01-01, 5d
    Prototype   :a2, after a1, 7d
    section Build
    Develop     :b1, after a2, 14d
```

### Pie Chart

````
```mermaid
pie title Languages
    "JavaScript" : 40
    "Python" : 30
    "Rust" : 20
    "Other" : 10
```
````

```mermaid
pie title Languages
    "JavaScript" : 40
    "Python" : 30
    "Rust" : 20
    "Other" : 10
```

For the full list of diagram types and their syntax, see the [Mermaid documentation](https://mermaid.ai/open-source/intro/).

## Mathematical Notation

Node and edge labels can contain $\KaTeX$ formulas wrapped in **double dollars** (`$$…$$`) — Mermaid's own math delimiter. Single dollars are ordinary text, and the label must be quoted so the formula is not read as diagram syntax:

````
```mermaid
graph LR
    A["$$x^2$$"] --> B["$$\frac{a}{b}$$"]
```
````

```mermaid
graph LR
    A["$$x^2$$"] --> B["$$\frac{a}{b}$$"]
```

````
```mermaid
sequenceDiagram
    Alice->>Bob: $$E = mc^2$$
```
````

```mermaid
sequenceDiagram
    Alice->>Bob: $$E = mc^2$$
```

Math labels work in **flowchart, sequence, state, class, and ER** diagrams. The formula renders as display-style math (Mermaid has no inline form), and titles — gantt, pie, journey — show the dollars literally.

Two caveats:

- **Quote the label.** `$$x^2$$ --> Y` on its own is a parse error: `$` and `^` are not valid in an unquoted node name. Write `A["$$x^2$$"] --> Y`.
- **A LaTeX error fails the whole diagram.** Mermaid renders label math with error reporting on, so a typo shows the "Mermaid rendering failed" block instead of an inline error — unlike math in prose, which degrades gracefully (see [Math.md](Math.md)).

Formulas in diagrams are drawn as high-resolution images, so they paint identically in every web engine and survive all exports (HTML, PDF, ODT). Math in prose stays live, selectable HTML.

## Settings

Mermaid rendering has two separate configuration layers:

- **Viewditor host options** control the outer diagram host and the diagram theme: alignment, maximum width, width fitting, and theme selection.
- **Mermaid YAML frontmatter** controls Mermaid's native diagram configuration, including theme variables, layout, spacing, and font sizes. A `config.theme` pin in frontmatter (or an `%%{init: …}%%` directive) selects the diagram's theme and wins over the Viewditor `theme` option — see [Themes](#themes).

Viewditor host options can be set per block with fence attributes or positionally with standalone HTML comment directives.

### Fence Attributes (per-block)

Fence attributes are placed in `{...}` after the `mermaid` language identifier. They apply only to that block.

| Attribute    | Type    | Default  | Values                    | Description                                                      |
| ------------ | ------- | -------- | ------------------------- | ---------------------------------------------------------------- |
| `align`      | string  | `center` | `left`, `center`, `right` | Horizontal alignment when the host is narrower than the content  |
| `maxWidth`   | number  | `800`    | 200-2000                  | Maximum outer host width in pixels                               |
| `fitToWidth` | boolean | `true`   | `true`, `false`           | Scale the diagram to the host width (`false` keeps natural size) |
| `theme`      | string  | `quiet`  | `quiet`, `tinted`, or a built-in Mermaid theme name (see [Themes](#themes)) | Diagram theme |

Examples:

````
```mermaid {align=left maxWidth=600}
flowchart LR
    A[Start] --> B[End]
```
````

```mermaid {align=left maxWidth=600}
flowchart LR
    A[Start] --> B[End]
```

````
```mermaid {maxWidth=400}
flowchart LR
    A[Start] --> B[End]
```
````

```mermaid {maxWidth=400}
flowchart LR
    A[Start] --> B[End]
```

````
```mermaid {maxWidth=300 align=right}
flowchart LR
    A[Start] --> B[Middle] --> C[End]
```
````

```mermaid {maxWidth=300 align=right}
flowchart LR
    A[Start] --> B[Middle] --> C[End]
```

### HTML Comment Directives (document-level)

Directives are standalone HTML comments placed on their own line. Their settings become effective from that position forward, until changed by another directive or the end of the file. Each directive changes only the keys it names; omitted keys keep their previous values.

```markdown
<!-- mermaid: align=left maxWidth=600 -->
<!-- mermaid: fitToWidth=false -->
```

The second directive changes only `fitToWidth`; `align` and `maxWidth` remain in effect.

### Scoping

How directives and fence attributes interact:

- **Document directives** (`<!-- mermaid: ... -->`) apply to Mermaid fences after their position.
- **Fence attributes** (` ```mermaid {...} `) override the effective directive values for that block only.
- A fence override does not change the directive state used by later blocks.

#### Example

A document sets `align=left` and `maxWidth=600`, then one block overrides only `align`. A later directive changes only `maxWidth`, so `align=left` persists:

````markdown
```mermaid
graph LR
    A[First] --> B[Second]
```
````

```mermaid
graph LR
    A[First] --> B[Second]
```

````markdown
<!-- mermaid: align=left maxWidth=600 -->

```mermaid
graph LR
    A[First] --> B[Second]
```
````

<!-- mermaid: align=left maxWidth=600 -->

```mermaid
graph LR
    A[First] --> B[Second]
```

````markdown
```mermaid {align=right}
graph LR
    C[Third] --> D[Fourth]
```
````

```mermaid {align=right}
graph LR
    C[Third] --> D[Fourth]
```

````markdown
<!-- mermaid: maxWidth=200 -->

```mermaid
graph LR
    E[Fifth] --> F[Sixth]
```
````

<!-- mermaid: maxWidth=200 -->

```mermaid
graph LR
    E[Fifth] --> F[Sixth]
```

Set back to default values for later diagrams:

```markdown
<!-- mermaid: !maxWidth !align -->
```

<!-- mermaid: !maxWidth !align -->

| Diagram | Effective host options                            | Source                            |
| ------- | ------------------------------------------------- | --------------------------------- |
| First   | `align=center`, `maxWidth=800`, `fitToWidth=true` | Default                           |
| Second  | `align=left`, `maxWidth=600`, `fitToWidth=true`   | First directive                   |
| Third   | `align=right`, `maxWidth=600`, `fitToWidth=true`  | Directive + fence override        |
| Fourth  | `align=left`, `maxWidth=200`, `fitToWidth=true`   | Later directive; `align` persists |

The fenced block does not affect surrounding diagrams; it overrides only its own block.

## Themes

Mermaid ships built-in color themes (`default`, `forest`, `neo-dark`, …).
Markdown Viewditor adds two more — `quiet` (default) and `tinted` — whose
colors are created from the selected app theme. Every diagram family and
every settable color — box fills and borders included — follows the theme,
so built-in and custom app themes alike give matching diagrams.

### How a diagram's theme is chosen

The `theme` value is `quiet`, `tinted`, or one of Mermaid's built-in theme
names. Three places can set it; the first that applies wins:

1. **A native Mermaid pin in the diagram's own source** — `config.theme` in
   YAML frontmatter or `theme` in an `%%{init: …}%%` directive. Mermaid
   applies a diagram's own config last, so a pin always wins over the two
   below.
2. **The Viewditor `theme` option** — a `{theme=…}` fence attribute or a
   `<!-- mermaid: theme=… -->` directive.
3. **The default** — `quiet`, following the app theme.

Fence attribute, one block:

````
```mermaid {theme=tinted}
flowchart LR
    A --> B
```
````

HTML comment directive, from that line to the end of the document (a fence
attribute still overrides it per block):

````
<!-- mermaid: theme=tinted -->
````

`<!-- mermaid: !theme -->` reverts to the default.

Native pin in the diagram's own frontmatter — wins over both of the above:

````
```mermaid
---
config:
  theme: tinted
---
graph LR
    A[Styled] --> B[Node]
```
````

```mermaid
---
config:
  theme: tinted
---
graph LR
    A[Styled] --> B[Node]
```

An unrecognized theme value degrades to `quiet`. `config.theme: default`
means Mermaid's built-in default theme; it does not mean "follow the app".

### quiet vs tinted

The two added schemes are two voices for the same theme:

|                                | `quiet` (default)                            | `tinted`                                    |
| ------------------------------ | -------------------------------------------- | ------------------------------------------- |
| Boxes (flowchart/state/class nodes, C4 internal roles) | the theme's grays                | one muted accent-family fill                |
| Series (pie slices, mindmap boxes, git branches, sankey nodes, journey bars) | theme-tinted grays             | muted hue tints (shared family with Vega-Lite charts) |
| Chart marks (xychart bars/lines) | mid-contrast grays                         | the muted categorical wheel                 |
| C4 external roles              | grays (both — C4's own visual grammar)       | grays                                       |
| Text, lines, page background   | theme tokens (both)                          | theme tokens (both)                         |

Series colors in `tinted` can be steered per app theme with
`--vega-category-1` … `--vega-category-8`
(see [CustomThemes.md](CustomThemes.md#chart-series-colors)); `quiet` stays
gray on purpose.

### Mermaid's built-in themes

A diagram pinned to one of Mermaid's built-in theme names — `default`,
`dark`, `forest`, `neutral`, `neo`, `neo-dark`, `redux`, `redux-dark`,
`redux-color`, `redux-dark-color` — renders that theme exactly as Mermaid
ships it: unmodified, regardless of the app theme.

````
```mermaid
---
config:
  theme: forest
---
graph LR
    A[Styled] --> B[Node]
```
````

```mermaid
---
config:
  theme: forest
---
graph LR
    A[Styled] --> B[Node]
```

### Themes in exports

What a diagram looks like in an export depends on its theme and the output
format:

| Output | `quiet` / `tinted` diagrams | Diagrams pinned to a built-in theme |
| ------ | --------------------------- | ----------------------------------- |
| Viewer | the selected app theme (as shown) | as Mermaid ships it |
| HTML export | same as the viewer | as Mermaid ships it |
| PDF — "Theme" output style | follows the app theme (dark themes get dark diagrams) | as Mermaid ships it |
| PDF — "Neutral" output style | fixed printer-friendly light palette | as Mermaid ships it |
| ODT / DOCX — "Mermaid diagram themes" on (default) | fixed printer-friendly light palette | as Mermaid ships it |
| ODT / DOCX — "Mermaid diagram themes" off | Mermaid's light `default` | Mermaid's light `default` |

The fixed light palette is the same on every machine: exports are
deterministic and printer-friendly — a dark-editor export prints exactly
like a light-editor one. The ODT and DOCX export dialogs carry the
"Mermaid diagram themes" toggle; untick it for a fully neutral document
where every diagram, pinned or not, renders in Mermaid's light `default`
theme. The choice is remembered per format.

A few of Mermaid's more exotic diagram families keep small fixed accents
upstream (wardley's annotation look, gantt's today-line red, architecture's
icon tiles); those are listed in the diagram-family notes of the developer
guides.

## Scaling vs Scrolling

The outer host width is the smaller of `maxWidth` and the available content width. When `maxWidth` is less than the content width, `align=left`, `align=center`, or `align=right` positions that narrower host. If `maxWidth` is at least the content width, the host fills the available width and alignment has no visible effect.

- **`fitToWidth=true`** (default) - the diagram scales to fit the host width. Content is not clipped, but very large diagrams may become small.
- **`fitToWidth=false`** - the diagram renders at its natural size and uses horizontal scrolling when it exceeds the host width. There is no vertical scrolling and no `maxHeight` option; tall diagrams expand vertically.

Print and PDF export have no scrolling: every diagram wider than the page content width is scaled down to fit it (even with `fitToWidth=false`), while diagrams that already fit the page — at natural size or already fit-scaled — print as they are. Diagrams are never split across pages.

On macOS, diagram labels are drawn as SVG text rather than HTML labels (identical sizing, slightly different label typography). From macOS 15 the PDF goes through the system print dialog and paginates like the Windows/Linux output; on older macOS it is captured at A4 width as one long page. In both cases its scale matches the Windows/Linux PDF at 100% zoom in a PDF viewer.

### Scaling

````
```mermaid {fitToWidth=true}
flowchart LR
    A[Step 1] --> B[Step 2] --> C[Step 3] --> D[Step 4] --> E[Step 5] --> F[Step 6]
```
````

```mermaid {fitToWidth=true}
flowchart LR
    A[Step 1] --> B[Step 2] --> C[Step 3] --> D[Step 4] --> E[Step 5] --> F[Step 6]
```

### Scrollbar

````
```mermaid {fitToWidth=false}
flowchart LR
    A[Step 1] --> B[Step 2] --> C[Step 3] --> D[Step 4] --> E[Step 5] --> F[Step 6]
```
````

```mermaid {fitToWidth=false}
flowchart LR
    A[Step 1] --> B[Step 2] --> C[Step 3] --> D[Step 4] --> E[Step 5] --> F[Step 6]
```

## Per-Diagram Frontmatter

Mermaid also supports YAML frontmatter at the top of a diagram for native configuration such as themes, node spacing, font sizes, and more. Frontmatter controls the Mermaid diagram itself; Viewditor options control the outer host layout.

A `config.theme` pin there selects the diagram's theme — see
[How a diagram's theme is chosen](#how-a-diagrams-theme-is-chosen). For
completely custom colors, `theme: base` with `themeVariables` paints one
diagram in colors of its own:

````
```mermaid
---
config:
  theme: base
  themeVariables:
    primaryColor: '#ffeecc'
    lineColor: '#ffbb33'
---
graph LR
    A[Styled] --> B[Node]
```
````

```mermaid
---
config:
  theme: base
  themeVariables:
    primaryColor: '#ffeecc'
    lineColor: '#ffbb33'
---
graph LR
    A[Styled] --> B[Node]
```

See [Mermaid configuration](https://mermaid.ai/open-source/config/configuration.html) for all available frontmatter options.

## Invalid Diagrams

Unrecognized or malformed diagram syntax renders as the source code with an error message instead of crashing. This lets you view documents with partial Mermaid support.

````
```mermaid
nonsense
    A --> B
```
````

```mermaid
nonsense
    A --> B
```

## Export

| Format | Behavior                                                                                                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HTML   | Diagrams are inline SVG — fully self-contained                                                                                                                                             |
| PDF    | Vector SVG — prints cleanly at any resolution. Diagrams wider than the page content width are scaled down to fit it, including `fitToWidth=false` ones                                     |
| ODT    | Diagrams embedded as vector SVG; the shared "SVG images & Mermaid diagrams" → "Rasterize as PNG images" option converts them to PNG. On render failure the source is kept as a code block. |
| DOCX   | Diagrams embedded as PNG by default ("Rasterize as PNG images" off: SVG with a PNG fallback).                                                                                              |

Diagram colors in each format are covered in
[Themes in exports](#themes-in-exports).

In PDF and print, `fitToWidth=false` keeps the diagram at its natural
size when it fits the page content width, and is scaled down to that
width when it does not (there is no scroll container on paper).

In ODT export, diagram widths map proportionally from the 800 px Viewer
column to the ODT text column, so `maxWidth` and `align` produce the same
layout as in the Viewer (e.g. `maxWidth=300` → at most 300/800 of the page
width). `fitToWidth=false` keeps the diagram at its natural size, but is
still clamped to the page width since ODF has no scroll container.

## Custom Themes

Diagram labels are measured before a [custom theme's](CustomThemes.md) styles apply and painted afterwards, so theme rules that change text metrics (font family, line height, font sizes) can cut off label text. See [Mermaid Diagrams: Cut-Off Text](CustomThemes.md#mermaid-diagrams-cut-off-text) for the details and a safe reset pattern.

## Mermaid Reference

Mermaid supports dozens of diagram types including flowcharts, sequence diagrams, class diagrams, state diagrams, ER diagrams, Gantt charts, pie charts, mind maps, and more.

**[Mermaid documentation](https://mermaid.ai/open-source/intro/)** — full syntax reference for all diagram types
