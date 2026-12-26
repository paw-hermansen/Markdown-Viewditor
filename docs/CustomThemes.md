<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Custom Themes](https://paw-hermansen.github.io/Markdown-Viewditor/CustomThemes.html)
> — or open `CustomThemes.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

# Custom Themes

A custom theme is a CSS file that styles the rendered markdown and the code
highlighting in Markdown Viewditor. Themes can be a quiet palette swap or a
fully designed page: color, type, texture, depth and motion.

## Installation

Place `.css` files in the themes directory:

| Platform | Path                                                                               |
| -------- | ---------------------------------------------------------------------------------- |
| Linux    | `~/.local/share/io.github.paw-hermansen.markdown-viewditor/themes/`                |
| macOS    | `~/Library/Application Support/io.github.paw-hermansen.markdown-viewditor/themes/` |
| Windows  | `%APPDATA%\io.github.paw-hermansen.markdown-viewditor\themes`                     |

Theme files are detected on startup and appear in the theme drop-down. A restart is required after adding or removing files.

The theme type (dark or light) is auto-detected from the CSS content and also controls the app chrome (toolbar, editor background, etc.).

### How the theme type is detected

Detection is a keyword scan over the whole file — comments included. Each
keyword counts once:

| Type  | Keywords                                                     |
| ----- | ------------------------------------------------------------ |
| light | `light`, `white`, `#fff`, `#fafafa`, `#f5f5f5`               |
| dark  | `dark`, `#1e1e2e`, `#282c34`, `#272822`, `#0d1117`           |

A tie resolves to dark. Word keywords are plain substring tests, so words like
`highlighting` or `white-space` still score as pale. Hex keywords match a whole
color literal only: `#fff` scores `#fff` and `#ffffff`, but never the `#fff`
inside `#fff5f7` or `#ffff00`. The reliable fix is to say it outright in your
header comment — `A dark theme…` or `…a light theme…` — and to name your base
color if it is one of the dark keywords. (Compare the header comments of
[Fall.css](themes/Fall.css) and [Winter.css](themes/Winter.css).)

### Authoring workflow

Theme files are read at startup, so editing a theme file means a restart to see
the change. For fast iteration, test rules in any open document with a raw
`<style>` block above the content you want to restyle — the effect updates as
you type — and move the finished rules into the theme file. Keep a scratch
document with one of everything (headings, a table, code, a quote, a task list)
to check your theme against.

## Example Themes

Six example themes live in [`docs/themes/`](themes/). Copy one into the themes
directory to install it.

| Theme                                                 | Type  | Shows off                                                               |
| ----------------------------------------------------- | ----- | ----------------------------------------------------------------------- |
| [Winter.css](themes/Winter.css)                       | light | Frost-gradient shimmer, frosted-glass surfaces, snowflake bullets       |
| [Spring.css](themes/Spring.css)                       | light | Gradient headings, growing link underlines, blossom bullets, soft cards |
| [Summer.css](themes/Summer.css)                       | light | Sunset gradient headings, glowing links, glossy keycaps                 |
| [Fall.css](themes/Fall.css)                           | dark  | Drifting ember bars, warm glow, falling-leaf bullets, paper grain      |
| [theme-bubblegum.css](themes/theme-bubblegum.css)     | light | A full palette-only theme: pink pastels, no effects                    |
| [theme-kaleidoscope.css](themes/theme-kaleidoscope.css) | dark | Every token class in its own color — a completeness check              |

Each seasonal theme has a sample essay rendered with it: [Winter](Examples/Winter-Essay.html),
[Spring](Examples/Spring-Essay.html), [Summer](Examples/Summer-Essay.html) and
[Fall](Examples/Fall-Essay.html).

## Anatomy of a Theme

You do not have to style everything: anything you leave out keeps the app's
default look. A complete minimal theme is about twenty lines.

```css
/* A palette: one background, one ink, one accent. */
#viewer-content {
  background: #10221c;
  color: #cfe8dd;
}
#viewer-content h1,
#viewer-content h2 {
  color: #7fd4a8;
}
#viewer-content a {
  color: #7fd4a8;
}

/* Code blocks: set the background on `pre`, clear it on `pre code`, so the
   background covers the whole block instead of every line. */
#viewer-content pre {
  background: #0b1a15;
}
#viewer-content pre code {
  background: transparent;
}

/* A touch of color for code tokens. */
.hljs-keyword,
.hljs-title {
  color: #7fd4a8;
}
.hljs-string {
  color: #d4c37f;
}
.hljs-comment {
  color: #5c7a6d;
  font-style: italic;
}
```

Three conventions do most of the work:

- **Viewer elements get `#viewer-content` selectors** so they override the app's
  default styles. The theme stylesheet is injected globally, so the prefix also
  keeps your rules away from the app chrome (toolbar, tabs, menus).
- **Code tokens get the bare `.hljs-*` classes** — they only exist inside code
  blocks. Set block-wide colors on `.hljs` itself.
- **Set a real background color.** The app copies the computed background
  *color* of `#viewer-content` into `--viewer-bg`, the pane color painted behind
  your document in the editor — that is what makes the page feel seamless. A
  gradient alone leaves it transparent, so layer decorative gradients in
  `background-image` on top of a solid `background`.

## Color, Type & Space

### A palette in one page

Most memorable themes are three colors and one wildcard: a background, an ink,
an accent, and one color reserved for effects. Let the accent carry links,
heading details, list markers and table headers, and derive soft tints by
transparency rather than new hues:

```css
#viewer-content {
  --my-ink: #27485f;
  --my-accent: #2b7fbf;
}
#viewer-content mark {
  background: rgba(43, 127, 191, 0.25); /* the accent at 25% */
  color: var(--my-ink);
}
```

Keep body text comfortably above 4.5:1 contrast against the background; effect
colors (glows, gradients, bars) can be as loud as you like because no one reads
them.

### CSS Variables

Themes are ordinary CSS, so custom properties work as usual, in two directions.

**Your own variables.** Define them on `#viewer-content` and they cascade into
every element you style. The season themes keep their whole palettes in one
token block this way:

```css
#viewer-content {
  --frost-bg: #f2f8fb;
  --frost-ink: #27485f;
  --frost-accent: #2b7fbf;
}
#viewer-content a {
  color: var(--frost-accent);
}
```

**The app's variables.** The app defines design tokens your theme can read with
`var(...)`. Handy when your theme should sit comfortably next to the app chrome
instead of fighting it:

| Variable                             | What it is                                                     |
| ------------------------------------ | -------------------------------------------------------------- |
| `--font-sans`                        | The app's UI font — also the font Mermaid labels are measured with |
| `--font-mono`                        | The app's monospace font (the default for `code`)              |
| `--accent`, `--accent-tint`          | The chrome accent color and its tint                           |
| `--accent-strong`, `--accent-strong-hover` | The filled accent surface (behind white text) and its hover — use it whenever text sits ON the accent |
| `--text-primary`, `--text-secondary`, `--text-muted` | Chrome text colors                       |
| `--bg-primary`, `--bg-secondary`, `--bg-tertiary`, `--bg-hover` | Chrome surfaces               |
| `--border`                           | The default border color                                       |
| `--radius-2xs` … `--radius-full`     | Corner-radius scale                                            |
| `--space-1` … `--space-6`            | Spacing scale                                                  |
| `--shadow-sm` … `--shadow-xl`        | Shadow scale                                                   |

Seven of these are also **yours to define**. `--accent`, `--bg-primary`,
`--bg-secondary`, `--bg-tertiary`, `--text-primary`, `--text-secondary` and
`--border` are the app's picture of your theme: set them on `#viewer-content`
and everything the app derives from your theme follows — first and foremost
the `quiet`/`tinted` Mermaid schemes and the Vega-Lite series colors (see
[Mermaid Diagram Colors](#mermaid-diagram-colors)). They are ordinary custom
properties, so you can map your own palette onto them, as the season themes
do. Whatever you leave undefined falls back to the built-in skin of your
theme's detected type.

These tokens follow the chrome's dark/light mode, which follows your theme's
detected type — `var(--accent)` resolves to a different color in a light theme
than in a dark one. The `--accent-strong` pair is the exception: it is derived
to keep white text above 4.5:1 contrast, which only depends on the fill, not
the skin, so it has one value in both modes.

Inside `#viewer-content` the app maps `--accent-strong` to `var(--accent)`, so
a theme that overrides `--accent` also recolors the document's text-selection
highlight. Want selection to differ from your accent? Set `--accent-strong`
yourself on `#viewer-content`.

Two variables are hooks rather than tokens:

| Variable                  | What it is                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `--viewer-bg`             | The pane color behind the document. Derived automatically from the `#viewer-content` background — set the background, not this variable. |
| `--mermaid-main-bkg`      | Mermaid node fill color — the escape hatch when the derived fill (see [Mermaid Diagram Colors](#mermaid-diagram-colors)) does not fit. |

The diagram series colors are steered through three more hooks, covered with
the palettes they feed in [Chart series colors](#chart-series-colors):
`--diagram-category-1` … `--diagram-category-8` (explicit series colors),
`--diagram-category-scheme` (a named Vega scheme for Vega-Lite charts), and
the deprecated `--vega-category-1` … `--vega-category-8` alias.

### Fonts

The webview's security policy blocks remote fonts and `@import`, so themes use
local fonts only: system stacks (`Georgia`, `Segoe UI`, `Menlo`, …) or a font
embedded as a base64 `data:` URI (allowed, but it weighs down your CSS).

Font *family* changes how text measures, which Mermaid diagrams care about (see
[Mermaid Diagrams](#mermaid-diagrams-cut-off-text)). The safe route is to set
type on elements diagram labels never contain — `h1`–`h6`, `li`, `blockquote`,
`td`, `th`, `dt`, `dd`, `summary`:

```css
#viewer-content h1,
#viewer-content li,
#viewer-content blockquote,
#viewer-content td {
  font-family: Georgia, "Times New Roman", serif;
}
```

…or set the font document-wide and reset the metrics inside diagrams:

```css
#viewer-content {
  font-family: Georgia, "Times New Roman", serif;
}
#viewer-content .mermaid-block {
  font-family: var(--font-sans);
}
#viewer-content .mermaid-block p {
  line-height: 1.5;
}
```

### Size & rhythm

The document column is `max-width: 800px` — `#viewer-content { max-width: 65ch }`
gives a narrower measure. Beyond that, rhythm is mostly line-height, heading
sizes and the space around block elements:

```css
#viewer-content h1 {
  font-size: 2.4em;
}
#viewer-content li,
#viewer-content blockquote,
#viewer-content td {
  line-height: 1.8;
}
#viewer-content pre {
  margin: 1.5em 0;
}
```

`font-size`, `line-height` and `letter-spacing` on `p`, `strong`, `em`, `code`,
`a` and `span` change text metrics — diagrams notice. Scope them to the safe
elements above and life stays easy.

### Surfaces

Corners, edges and depth do more for a theme's mood than any hue:

```css
#viewer-content pre,
#viewer-content blockquote,
#viewer-content img {
  border-radius: 12px;
}
#viewer-content img {
  box-shadow: 0 8px 24px rgba(43, 127, 191, 0.25);
}
#viewer-content blockquote {
  background: rgba(255, 255, 255, 0.55);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
```

Images render with square corners by default — `border-radius` on `img` rounds
them (`border-radius: 50%` for circular avatars). HTML exports share the
viewer's styles exactly; the typeset PDF samples the radius too (rounded
corners survive into PDF — shadows do not, see
[Theme fidelity in exports](#theme-fidelity-in-exports)).

One trap: math inside Mermaid diagrams is rasterized to `<img>` (see
[Mermaid.md](Mermaid.md)), and those formula images sit inside
`#viewer-content` too — so the rule above paints rounded, shadowed blocks
around every formula in a diagram. Reset image decoration inside diagrams:

```css
#viewer-content .mermaid-block img {
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
```

Keep the `border` reset even if your theme never sets one on `img`: a border
is the one decoration that changes metrics, growing the formula image past
the label box Mermaid measured (see
[Mermaid Diagrams: Cut-Off Text](#mermaid-diagrams-cut-off-text)).

Textures come from layered gradients — a paper grain is two repeating lines:

```css
#viewer-content {
  background: #241a13;
  background-image:
    repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.015) 0 1px, transparent 1px 3px),
    repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.012) 0 1px, transparent 1px 3px);
}
```

## Effects & Motion

Transitions, hover states, keyframes and pseudo-elements all work — the viewer
is a webview, so CSS animation is real animation. A few habits keep it classy:

- **Animate slowly, and mostly on hover.** Ambient loops in the 5–10 second
  range read as atmosphere; anything faster reads as a slot machine.
- **Respect reduced motion.** Wrap animations so they stop when the reader
  asks:

  ```css
  @media (prefers-reduced-motion: reduce) {
    #viewer-content h1,
    #viewer-content hr {
      animation: none;
    }
  }
  ```

- **Exports capture states, not shows.** Exported HTML keeps your effects, but
  the PDF is a static re-typeset: animated gradients render as their first
  frame and keyframe motion does not render at all — design the un-animated
  state to be the final state.
- **Colors are safe with Mermaid; text metrics are not.** Glows
  (`text-shadow`), gradients, shadows, borders and `transform` never clip
  diagram labels. Font, size, spacing and padding changes on `p`, `strong`,
  `em`, `code`, `a`, `span` do — the drop cap in the cookbook below is the
  classic trap, annotated in place.

## Theme fidelity in exports

Exports do not all render CSS. HTML and the HTML Bundle embed your theme
stylesheet, so they reproduce the app exactly. ODT and DOCX always use the
neutral printer-friendly look regardless of the selected theme — with one
exception: diagrams follow the document's diagram themes (Mermaid diagrams
and Vega-Lite charts, in the app theme's light form — its color family on a
fixed light page) when the "Diagram themes" export option is on, which it
is by default. The PDF is
a **re-typeset through Typst** (a typesetting engine, not a browser): the
exporter samples a fixed vocabulary of computed styles from the viewer and
translates those into typesetting rules — everything outside the vocabulary
is dropped.

| Theme styling                                            | HTML / Bundle | PDF (typeset)                      |
| -------------------------------------------------------- | ------------- | ---------------------------------- |
| Page/text/link/heading colors, heading sizes              | exact         | ✓                                  |
| Fonts (body, code, headings) and heading letter-spacing   | exact         | ✓                                  |
| Heading underlines (border rules, gradient bars)          | exact         | ✓ (gradients as their first frame) |
| Quote cards: fill, border, left rule, radius, padding     | exact         | ✓                                  |
| Code panes: fill, border, radius, padding                 | exact         | ✓                                  |
| hljs token colors, `<mark>` colors, table rules           | exact         | ✓                                  |
| Custom bullets (`::before` content)                       | exact         | ✓                                  |
| `strong`/`em` accent inks, `li` item spacing              | exact         | ✓                                  |
| `img` border-radius                                      | exact         | ✓ (clipped corners)                |
| `hr` gradient dividers                                    | exact         | ✓ (first frame)                    |
| `backdrop-filter`, `box-shadow`, `text-shadow`            | exact         | ✗                                  |
| Transitions, `:hover`, keyframes, page textures/gradients | exact         | ✗ (static page, solid fill)        |

Translucent fills survive (a `rgba(255, 255, 255, 0.55)` card really is
half-translucent over the page fill). Task lists keep their `☐`/`☑` glyphs
in the PDF; a list that is all tasks shows no bullet at all (like the app),
while a list mixing task and plain items keeps its bullets on every row.
For pixel-exact theme output, export HTML and print from a browser.

## Snippet Cookbook

Small rules with a big payoff. Each one renders live in this document; the
left cell is theme-ready CSS, the right cell is the effect — plain markdown.

The demo styles here are scoped under a `#demo-*` id on the grid, the `#id`
layout syntax from [Layout Blocks](Layout.md), so they neither restyle this
page nor lose to whatever theme you are reading with — your theme file uses
plain `#viewer-content` selectors, as shown in the demo source cells.

### Gradient headings

Paint the background through the glyphs. One rule turns any heading into a
color event — pick two or three of your palette's hues.

<style>
#demo-grad h2 {
  background-image: linear-gradient(90deg, #f4712b, #ffb703, #2b9d8f);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  border-bottom: none;
  width: fit-content;
  max-width: 100%;
}
</style>

::: {cols=2 border #demo-grad}
```css
#viewer-content h2 {
  background-image: linear-gradient(90deg, #f4712b, #ffb703, #2b9d8f);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  border-bottom: none;
  width: fit-content; /* map the gradient to the text, not the full width */
}
```
|||
```text
## Sunset over the document
```
## Sunset over the document
:::

### Links that lean in

An underline that grows on hover. Backgrounds never change text metrics, so
this one is even safe inside diagram labels.

<style>
#demo-grow a {
  color: #c2527a;
  text-decoration: none;
  background-image: linear-gradient(#c2527a, #c2527a);
  background-repeat: no-repeat;
  background-position: 0 100%;
  background-size: 0 2px;
  transition: background-size 0.25s ease;
}
#demo-grow a:hover {
  background-size: 100% 2px;
}
</style>

::: {cols=2 border #demo-grow}
```css
#viewer-content a {
  text-decoration: none;
  background-image: linear-gradient(#c2527a, #c2527a);
  background-repeat: no-repeat;
  background-position: 0 100%;
  background-size: 0 2px;
  transition: background-size 0.25s ease;
}
#viewer-content a:hover {
  background-size: 100% 2px;
}
```
|||
```text
[Hover me](#links-that-lean-in) and the underline grows in.
```
[Hover me](#links-that-lean-in) and the underline grows in.
:::

### Emoji bullets

`li::before` turns every list marker into decoration. Hang the icon in the
marker area like an `ol` number — `display: inline-block` with an equal
negative `margin-left` — so item text lines up with ordered and task rows at
every nesting level. Task lists carry checkboxes, so give them their marker
back.

<style>
#demo-bullets ul {
  list-style: none;
}
#demo-bullets ul > li::before {
  content: "🌸";
  display: inline-block;
  width: 1.5em;
  margin-left: -1.5em;
}
#demo-bullets ul > li.task-list-item::before {
  content: none;
}
</style>

::: {cols=2 border #demo-bullets}
```css
#viewer-content ul {
  list-style: none;
}
#viewer-content ul > li::before {
  content: "🌸";
  display: inline-block;
  width: 1.5em;
  margin-left: -1.5em;
}
#viewer-content ul > li.task-list-item::before {
  content: none;
}
```
|||
```text
- pick an emoji that fits the season
- one marker for all lists, or one per level
```
- pick an emoji that fits the season
- one marker for all lists, or one per level
:::

### Glossy keycaps

`<kbd>` is the funniest element in the document — dress it like a real key:
gradient top face, thick bottom edge, lazy hover tilt.

<style>
#demo-kbd kbd {
  display: inline-block;
  background: linear-gradient(180deg, #ffd166, #ffb703);
  color: #6b3f0a;
  border: 1px solid #e09a1f;
  border-bottom-width: 3px;
  border-radius: 8px;
  padding: 2px 9px;
  box-shadow: 0 2px 6px rgba(255, 183, 3, 0.4);
  transition: transform 0.12s ease;
}
#demo-kbd kbd:hover {
  transform: translateY(-1px) rotate(-1.5deg);
}
</style>

::: {cols=2 border #demo-kbd}
```css
#viewer-content kbd {
  display: inline-block;
  background: linear-gradient(180deg, #ffd166, #ffb703);
  color: #6b3f0a;
  border: 1px solid #e09a1f;
  border-bottom-width: 3px;
  border-radius: 8px;
  padding: 2px 9px;
  transition: transform 0.12s ease;
}
#viewer-content kbd:hover {
  transform: translateY(-1px) rotate(-1.5deg);
}
```
|||
```text
Press <kbd>Ctrl</kbd> + <kbd>K</kbd> — go on, hover the keys.
```
Press <kbd>Ctrl</kbd> + <kbd>K</kbd> — go on, hover the keys.
:::

### A shimmering rule

`hr` is the laziest element to animate: a gradient wider than the line, drifting
through `background-position`.

<style>
@keyframes demo-shimmer {
  from {
    background-position: 0 0;
  }
  to {
    background-position: 100% 0;
  }
}
#demo-shimmer hr {
  border: none;
  height: 3px;
  background-image: linear-gradient(90deg, #8fd3e8, #2b7fbf, #b7c4ef, #2b7fbf, #8fd3e8);
  background-size: 200% 3px;
  animation: demo-shimmer 7s ease-in-out infinite alternate;
}
@media (prefers-reduced-motion: reduce) {
  #demo-shimmer hr {
    animation: none;
    background-position: 0 0;
  }
}
</style>

::: {cols=2 border #demo-shimmer}
```css
@keyframes shimmer {
  from {
    background-position: 0 0;
  }
  to {
    background-position: 100% 0;
  }
}
#viewer-content hr {
  border: none;
  height: 3px;
  /* 2x the line width, so 0% ↔ 100% keeps it covered while colors drift */
  background-image: linear-gradient(
    90deg, #8fd3e8, #2b7fbf, #b7c4ef, #2b7fbf, #8fd3e8
  );
  background-size: 200% 3px;
  animation: shimmer 7s ease-in-out infinite alternate;
}
```
|||
```text
---
```
---
:::

### Frosted glass

Translucency plus `backdrop-filter` frosts whatever sits behind the block — over
a flat page it is subtle; over a gradient or an image it is a real material.
(This demo paints its gradient backdrop on the effect cell itself: a layout
cell is addressable as `#demo-frost .md-layout-cell[data-col="2"]`.)

<style>
#demo-frost .md-layout-cell[data-col="2"] {
  background-image: linear-gradient(120deg, #f9c5d1, #c2e9fb);
  border-radius: 12px;
  padding: 12px;
}
#demo-frost blockquote {
  background: rgba(255, 255, 255, 0.55);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-left: 4px solid #ffffff;
  border-radius: 10px;
  margin: 0;
}
</style>

::: {cols=2 #demo-frost}
```css
#viewer-content blockquote {
  background: rgba(255, 255, 255, 0.55);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 10px;
}
```
|||
```text
> The blur samples the gradient behind this quote.
```
> The blur samples the gradient behind this quote.
:::

### Drop caps

The most editorial one-letter change there is — and the classic trap.

<style>
#demo-dropcap p:first-of-type::first-letter {
  font-size: 3.2em;
  float: left;
  line-height: 0.85;
  padding-right: 8px;
  padding-top: 4px;
  color: #2b7fbf;
  font-family: Georgia, "Times New Roman", serif;
}
</style>

::: {cols=2 border #demo-dropcap}
```css
/* The child combinator is load-bearing: labels in Mermaid diagrams wrap
   their text in a <p>, so a plain `p::first-letter` paints giant initials
   inside diagrams. Direct children of #viewer-content are never labels. */
#viewer-content > p:first-of-type::first-letter {
  font-size: 3.2em;
  float: left;
  line-height: 0.85;
  padding-right: 8px;
}
```
|||
```text
It was the best of paragraphs, it was the worst of paragraphs, it was the age of information, 
it was the age of fake news — but the first letter here, at least, was a charismatic character.
```
It was the best of paragraphs, it was the worst of paragraphs, it was the age of
information, it was the age of fake news — but the first letter here, at least, was a 
charismatic character.
:::

**Why the combinator?** `::first-letter` changes how text paints, and every
Mermaid label wraps its text in a `p`. A bare `#viewer-content p::first-letter`
plants drop caps inside your diagrams; `#viewer-content > p:first-of-type`
matches only top-level paragraphs. This is the "text metrics" hazard from
[Mermaid Diagrams](#mermaid-diagrams-cut-off-text) wearing a fancy hat.

### The undo button

The most optimistic hover state in CSS: strikethrough that reverses itself.

<style>
#demo-undo del {
  color: #8a7280;
  text-decoration: line-through;
  transition: color 0.15s ease;
}
#demo-undo s:hover {
  text-decoration: none;
  color: #2e8f7c;
}
</style>

::: {cols=2 border #demo-undo}
```css
#viewer-content s:hover {
  text-decoration: none;
  color: #2e8f7c;
}
```
|||
```text
We never make ~~mistakes~~ typos here. *(hover the strikethrough)*
```
We never make ~~mistakes~~ typos here. *(hover the strikethrough)*
:::

### Pop-scale checkboxes

Checkboxes are the only interactive thing in a rendered document — give them a
pulse. **This one ships with the app** (in `markdown.css`): checkboxes pick up
the theme's accent and pop on hover or keyboard focus. The pop is scoped to
enabled checkboxes, so exports and print — where checkboxes stay disabled —
never carry a dead hover. The demo below shows the raw technique, handy for
tuning the treatment in your theme (a different accent, a bigger scale) or
switching it off.

<style>
#demo-task input[type="checkbox"] {
  accent-color: #d9698a;
  transition: transform 0.15s ease;
}
#demo-task input[type="checkbox"]:hover {
  transform: scale(1.2);
}
@media (prefers-reduced-motion: reduce) {
  #demo-task input[type="checkbox"] {
    transition: none;
  }
}
</style>

::: {cols=2 border #demo-task}
```css
#viewer-content .task-list-item input[type="checkbox"] {
  accent-color: #d9698a;
  transition: transform 0.15s ease;
}
#viewer-content .task-list-item input[type="checkbox"]:hover {
  transform: scale(1.2);
}
```
|||
```text
- [x] shipped
- [ ] still growing
```
- [x] shipped
- [ ] still growing
:::

Prefer plain boxes? A theme rule with `#viewer-content` selectors overrides the
default (the id beats the default's class rules) — this is exactly how the
built-in Printer Friendly / Neutral theme stays plain:

```css
#viewer-content .task-list-item input[type="checkbox"] {
  accent-color: auto;
  transition: none;
}
#viewer-content .task-list-item input[type="checkbox"]:not(:disabled):hover,
#viewer-content .task-list-item input[type="checkbox"]:not(:disabled):focus-visible {
  transform: none;
}
```

## Code Highlighting

Code blocks render as `<pre><code class="hljs">` and every token span carries a
`.hljs-*` class (see the [token reference](#highlightjs-token-reference) for the
full list). Set the block background on `pre` and clear it on `pre code` so the
background covers the whole block instead of every line, then give the handful
of token families their colors — ten lines cover most of the look:

```css
#viewer-content pre {
  background: #0b1a15;
}
#viewer-content pre code {
  background: transparent;
}
#viewer-content .hljs {
  color: #cfe8dd;
}
.hljs-keyword,
.hljs-title {
  color: #7fd4a8;
}
.hljs-string {
  color: #d4c37f;
}
.hljs-number {
  color: #e0a458;
}
.hljs-comment {
  color: #5c7a6d;
  font-style: italic;
}
```

The season themes carry complete token palettes if you want a starting point,
and [theme-kaleidoscope.css](themes/theme-kaleidoscope.css) shows every class in
its own color.

## Mermaid Diagram Colors

Mermaid diagrams follow your theme automatically: node fills, text, lines and
borders are derived from the theme tokens on `#viewer-content` — the same ones
the rest of the document uses:

| Mermaid paint                        | Derived from                                 |
| ------------------------------------ | -------------------------------------------- |
| Page background                      | `--bg-primary`                               |
| Node / actor fills                   | `--mermaid-main-bkg` → `--bg-secondary`      |
| Cluster and note fills, edge labels  | `--bg-tertiary`                              |
| Text and labels                      | `--text-primary`                             |
| Lines and arrowheads                 | `--text-secondary`                           |
| Node and cluster borders             | `--border`                                   |
| Pie / mindmap / git / chart series   | the scheme palette — see [Chart series colors](#chart-series-colors) |

The derivation reads exactly seven tokens — `--accent`, `--bg-primary`,
`--bg-secondary`, `--bg-tertiary`, `--text-primary`, `--text-secondary` and
`--border` — plus the `--mermaid-main-bkg` hook (see [CSS Variables](#css-variables)).
If your theme keeps its palette in private variables, like the season themes'
`--frost-*`, map them onto the seven in the same token block — otherwise the
diagrams derive from the built-in skin instead of your palette:

```css
#viewer-content {
  --frost-bg: #f2f8fb;
  --frost-panel: #e7f2f8;
  --frost-code-bg: #e9f3f8;
  --frost-ink: #27485f;
  --frost-muted: #5a7b92;
  --frost-accent: #2b7fbf;
  --frost-border: #cfe4ef;

  --accent: var(--frost-accent);
  --bg-primary: var(--frost-bg);
  --bg-secondary: var(--frost-panel);
  --bg-tertiary: var(--frost-code-bg);
  --text-primary: var(--frost-ink);
  --text-secondary: var(--frost-muted);
  --border: var(--frost-border);
}
```

Anything a theme does not set falls back to the built-in skin colors, so a
partial palette still renders coherently. Defining the seven also recolors the
two derived details inside the document: the text-selection highlight
(`--accent-strong` follows `--accent`, see [CSS Variables](#css-variables)) and
the viewer scrollbar thumb (follows the text tokens).

### Chart series colors

Series and box colors come from one of two palettes derived from your
theme's tokens, depending on the scheme the document picks (see
[Mermaid.md](Mermaid.md#themes)). Both are built to two rules the
color-guidance literature agrees on: large areas follow the **page's
polarity** (light fills on light themes, dark fills on dark ones, sitting
1.15–2.5:1 off the page) so text on them stays readable, and colors that
share a role are drawn in a **spread order** so two neighboring pie slices
never look the same.

- **quiet** (default) — theme-tinted grays across that band. The
  grays-first treatment is Tufte's rule applied to diagrams: "don't
  separate two categories with red vs blue when light gray vs dark gray
  does the job."
- **tinted** — muted hue tints around your `--accent`, alternating
  slightly for color-vision-deficiency separation. Saturation stays in the
  28–45% band the chart-color guidance calls for (Wong's CVD-safe
  qualitative palette, Cynthia Brewer's ColorBrewer sets).

Data **marks** with no text on them — chart bars and lines — take
middle-contrast colors of the same family (a line chart naturally looks
lighter than a bar chart of the same color, because of the painted area).

Both palettes share their hue wheel with the Vega-Lite charts' series
colors, so a pie chart and a bar chart show the same category color family.
Vega-Lite's sequential, ordinal and diverging encodings ride the same seed:
`quiet` gives them theme-tinted gray ramps, `tinted` accent-anchored ones.

The whole model derives from two of the seven tokens — `--accent` (the hue
every derived color stays in family with) and `--bg-primary` (the page every
contrast is solved against). A theme that sets only those two gets a
coherent diagram palette; the rest fill surfaces and inks.

To steer the series colors explicitly, declare the hooks on
`#viewer-content`:

```css
#viewer-content {
  /* Explicit series colors — win in both schemes, in every diagram
     library. Slots you leave unset keep the derived palette. */
  --diagram-category-1: #2b7fbf;
  --diagram-category-2: #d95f02;

  /* Or hand Vega-Lite a named Vega scheme instead (category10, tableau10,
     set2, dark2, …). Ignored when any explicit slot above is set. */
  --diagram-category-scheme: tableau10;
}
```

These steer the series slots in **both** the `quiet` and the `tinted`
scheme and in **every** diagram library — that is what makes them a
document-level choice rather than a Mermaid one. You take responsibility
for their contrast when you set them (the derived slots are solved against
your page background; yours are used as written). The older
`--vega-category-1` … `--vega-category-8` names still work as per-slot
aliases.

### Stock Mermaid themes

Prefer one of Mermaid's own looks? Pin it. Pinned diagrams render the stock
theme exactly as Mermaid ships it — the derived palette never bleeds in — and
the pin is honored in every export (what each format does per theme:
[Mermaid.md — Themes in exports](Mermaid.md#themes-in-exports)):

````markdown
<!-- mermaid: theme=forest --> everything below renders in Mermaid's forest theme

<!-- mermaid: !theme --> back to the theme-derived palette

```mermaid {theme=neo-dark}
flowchart LR
    A --> B
```
````

The value is one of Mermaid's stock themes: `default`, `dark`, `forest`,
`neutral`, `neo`, `neo-dark`, `redux`, `redux-dark`, `redux-color`,
`redux-dark-color`. The comment directive applies to the rest of the document
(until another `<!-- mermaid: … -->` changes it — `!theme` reverts to the
default), the `{theme=…}` attribute pins a single diagram. Mermaid's own pins
(`config.theme` in YAML frontmatter, `theme` in an `%%{init: …}%%` directive)
work too and win over both.

## Mermaid Diagrams: Cut-Off Text

Mermaid diagrams render their labels as HTML and **measure each label once** to
draw the box around it — in a temporary container outside `#viewer-content`,
where your theme does **not** apply. The finished diagram is displayed inside
`#viewer-content`, where your theme **does** apply. The app pins the label font
size across both steps, but it cannot pin your font family or line height.

If a rule changes how text measures, the painted label is bigger than the
reserved box and characters get cut off (typically the right edge of flowchart
node labels). **Colors are safe; text metrics are not.** Label text always
paints in the diagram's own ink — including pinned stock themes like
`config.theme: forest` — so a `color` rule on `p`, `code`, `strong`, `em` or
`a` cannot repaint labels (the label ink floor pins it; see the developer
guides).

| Rule                                                                                                                                 | Why it clips labels                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `font-family` on `#viewer-content`                                                                                                   | Labels are measured with the app's default sans font and painted with yours; a wider font (e.g. a serif) clips the right edge. |
| `line-height` on `p`                                                                                                                 | Every label wraps its text in a `<p>`, so `#viewer-content p { line-height: 1.8 }` makes labels taller than measured.          |
| `font-size`, `font-weight`, `font-style`, `letter-spacing`, `word-spacing` on `p`, `strong`, `em`, `code`, `a`, `span`, `sub`, `sup` | Labels may contain these elements (bold, italics, links in label text).                                                        |
| `padding`, `border` on inline elements (`code`, `img`, …)                                                                            | Adds size the measurement did not see.                                                                                         |

Affected diagram types are those with HTML labels: flowchart, class, state,
sequence, journey, mindmap and block. HTML and PDF exports reuse the viewer
styles, so the same rules carry over. Diagram *colors* are safe to theme —
see [Mermaid Diagram Colors](#mermaid-diagram-colors).

### Keeping Text Metrics Out of Diagrams

Either scope text-metric properties to elements that never appear in diagram
labels — `h1`–`h6`, `li`, `blockquote`, `td`, `th`, `dt`, `dd`, `summary` —
instead of `#viewer-content` itself or `p` / `strong` / `em` / `code` / `a` /
inline elements:

```css
#viewer-content h1,
#viewer-content li,
#viewer-content blockquote {
  font-family: Georgia, serif;
}
```

…or, if your design needs a document-wide font, reset the metrics inside
diagrams so labels still measure like the app default (`var(--font-sans)`, the
font the app measures with):

```css
#viewer-content .mermaid-block {
  font-family: var(--font-sans);
}
#viewer-content .mermaid-block p {
  line-height: 1.5;
}
```

Apply the same reset to any other text-metric rule your theme sets on label
elements. Image decoration is the paint-side twin of this trap: label math is
rasterized to `<img>`, so `border-radius`, `box-shadow` or `border` on `img`
paints decorated blocks around formulas inside diagrams — and `border` also
grows the image past the measured label box. Reset it the same way (see
[Surfaces](#surfaces)):

```css
#viewer-content .mermaid-block img {
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
```

This keeps ordinary font and line-height theming safe; rules that
deliberately target diagram internals (e.g. `#viewer-content svg text`,
`.mermaid-block svg foreignObject > div`) can still break diagram layout —
there is no way to fully prevent that.

## Reference

### Highlight.js Token Reference

Every fenced code block renders as `<pre><code class="hljs">` and each syntax
token carries one of the `.hljs-*` classes below. The app registers more than
100 languages ([Highlighted Languages](HighlightedLanguages.md) lists every
fence ID);
which classes a language emits
varies, so the table lists token *kinds* with representative languages rather
than every combination.

The export palettes key these same classes — `HLJS_COLORS` in
`src/lib/export/highlight.ts` is the authoritative list, and the grammar
contract test (`src/lib/highlight/__tests__/grammars-contract.test.ts`)
guarantees every class any registered language emits is covered there. Style a
class from this table and it works in the viewer *and* in the exports.

| Class                            | Token                     | Emitted by (representative)                           |
| -------------------------------- | ------------------------- | ----------------------------------------------------- |
| `.hljs`                          | Base class on every code block | —                                                |
| `.hljs-keyword`                  | Keywords and commands     | most languages                                        |
| `.hljs-built_in`                 | Built-in functions/types  | JS/TS, Python, CSS, SQL                               |
| `.hljs-type`                     | Type names                | JS/TS, Python, Java, Haskell                          |
| `.hljs-literal`                  | `true`, `false`, `null`   | JSON, JS, Markdown                                    |
| `.hljs-number`                   | Numeric literals          | most languages                                        |
| `.hljs-string`                   | String literals           | most languages                                        |
| `.hljs-regexp`                   | Regex literals            | JS/TS, Ruby                                           |
| `.hljs-comment`                  | Comments                  | most languages                                        |
| `.hljs-doctag`                   | `@tags` in doc comments   | JS/TS (JSDoc)                                         |
| `.hljs-meta`                     | Preprocessor/directive lines, shebangs | C/C++, Python, XML, PHP               |
| `.hljs-subst`                    | Template/f-string interpolation | JS/TS, Python, Ruby                           |
| `.hljs-variable`                 | Identifiers               | JS/TS, Python, Bash, SQL                              |
| `.hljs-variable.language_`       | `this`, `self`            | JS/TS, Python                                         |
| `.hljs-variable.constant_`       | SCREAMING_CASE constants  | JS/TS                                                 |
| `.hljs-params`                   | Function parameter lists  | JS/TS, Python, C, Java                                |
| `.hljs-property`                 | Object properties         | JS/TS                                                 |
| `.hljs-function`                 | Function names at calls/definitions | C, C++, Go, PHP, Kotlin                   |
| `.hljs-class`                    | Class declarations        | Dart, Kotlin                                          |
| `.hljs-title`                    | Declared names            | Bash, Python, LaTeX                                   |
| `.hljs-title.function_`          | Function declarations     | JS/TS, Python, Bash                                   |
| `.hljs-title.class_`             | Class declarations        | JS/TS                                                 |
| `.hljs-title.class_.inherited__` | Superclass names          | JS/TS                                                 |
| `.hljs-attr`                     | Attribute/field names     | XML, JSON, CSS                                        |
| `.hljs-attribute`                | CSS properties, media features | CSS                                             |
| `.hljs-tag`                      | Markup tags and brackets  | XML                                                   |
| `.hljs-name`                     | Tag names                 | XML                                                   |
| `.hljs-symbol`                   | Entities, symbolic names  | XML, Smalltalk                                        |
| `.hljs-selector-tag`             | Type selectors            | CSS                                                   |
| `.hljs-selector-id`              | ID selectors              | CSS                                                   |
| `.hljs-selector-class`           | Class selectors            | CSS                                                   |
| `.hljs-selector-attr`            | Attribute selectors        | CSS                                                   |
| `.hljs-selector-pseudo`          | Pseudo-classes             | CSS                                                   |
| `.hljs-operator`                 | Operators                 | SQL, Rust                                             |
| `.hljs-punctuation`              | Structural punctuation    | JSON, Rust, most grammars                             |
| `.hljs-section`                  | Headings and sections     | Markdown, x86asm, LaTeX                               |
| `.hljs-bullet`                   | List markers              | Markdown                                              |
| `.hljs-quote`                    | Blockquote text           | Markdown                                              |
| `.hljs-link`                     | Link text and URLs        | Markdown                                              |
| `.hljs-strong`                   | Bold                      | Markdown                                              |
| `.hljs-emphasis`                 | Italic                    | Markdown                                              |
| `.hljs-code`                     | Inline code               | Markdown                                              |
| `.hljs-formula`                  | Math spans                | Markdown                                              |
| `.hljs-addition`                 | Added lines               | Diff                                                  |
| `.hljs-deletion`                 | Removed lines             | Diff                                                  |
| `.hljs-sorry`                    | Attention markers (`sorry`, `admit`) | Lean 4 (third-party grammar)             |
| `.hljs-template-tag`             | Template-language tags    | Handlebars, Twig, Django                              |
| `.hljs-template-variable`        | Template-language variables | Handlebars, Twig, Django                            |

Tiered scopes like `title.class` become `.hljs-title.class_` (first part gets
`hljs-` prefix, subsequent parts get trailing underscores). Compound scopes
are styled with the dotted selector (`.hljs-title.function_`); `.hljs-meta
.hljs-string` (with a space) targets strings nested inside meta spans.

### Markdown Element Reference

Markdown syntax is converted to HTML elements inside the viewer:

| Markdown       | HTML Element                            |
| -------------- | --------------------------------------- |
| `# text`       | `h1` – `h6`                             |
| `paragraph`    | `p`                                     |
| `**bold**`     | `strong`                                |
| `*italic*`     | `em`                                    |
| `` `code` ``   | `code`                                  |
| ` ```code``` ` | `pre > code`                            |
| `> quote`      | `blockquote`                            |
| `- item`       | `ul > li`                               |
| `1. item`      | `ol > li`                               |
| `- [ ] task`   | `li.task-list-item`                     |
| `\| col \|`    | `table`, `th`, `td`                     |
| `[text](url)`  | `a`                                     |
| `![alt](src)`  | `img`                                   |
| `~~text~~`     | `del`                                   |
| `---`          | `hr`                                    |
| `[^1]`         | `sup.footnote-ref`, `section.footnotes` |

### Raw HTML Elements

The following HTML elements can be used directly in markdown (with raw HTML
enabled) and styled with custom themes:

| HTML                                                | Element              |
| --------------------------------------------------- | -------------------- |
| `<details><summary>text</summary>content</details>` | `details`, `summary` |
| `<kbd>key</kbd>`                                    | `kbd`                |
| `<sub>text</sub>`                                   | `sub`                |
| `<sup>text</sup>`                                   | `sup`                |
| `<ins>text</ins>`                                   | `ins`                |
| `<mark>text</mark>`                                 | `mark`               |

### YAML Frontmatter Styling

When a markdown file has YAML frontmatter, it is rendered as a card above the
content. Skill files (with `name` and `description`) get special treatment:

| Class                | Description                          |
| -------------------- | ------------------------------------ |
| `.frontmatter-card`  | Card container for all frontmatter   |
| `.skill-badge`       | "Skill" badge (skill files only)     |
| `.skill-name`        | Skill name (skill files only)        |
| `.skill-description` | Skill description (skill files only) |
| `.skill-meta dt`     | Metadata key labels                  |
| `.skill-meta dd`     | Metadata values                      |

### Additional Styling Selectors

These CSS selectors can be used for more granular control over viewer elements:

| Selector                                 | Description                          |
| ---------------------------------------- | ------------------------------------ |
| `a:hover`                                | Link hover state                     |
| `li::marker`                             | List item markers (bullets, numbers) |
| `tr:nth-child(even) td`                  | Table zebra stripes                  |
| `.footnotes-sep`                         | Footnote separator line              |
| `.footnotes ol`                          | Footnote list                        |
| `.footnote-backref`                      | Footnote back reference link         |
| `.task-list-item input[type="checkbox"]` | Task list checkbox styling           |
