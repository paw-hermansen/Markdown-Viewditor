<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Math Formulas](https://paw-hermansen.github.io/Markdown-Viewditor/Math.html)
> — or open `Math.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

# Math Formulas

Markdown Viewditor renders math via [$\KaTeX$](https://katex.org). Formulas work in all view modes and export to HTML, ODT, and PDF.

## Delimiter Syntax

Math works with multiple delimiter styles so that content copied from AI chatbots renders correctly:

| Style   | Inline    | Block                             | Used by                         |
| ------- | --------- | --------------------------------- | ------------------------------- |
| Dollar  | `$...$`   | `$$...$$`                         | Copilot, GitHub, Gemini, Claude |
| Bracket | `\(...\)` | `\[`<br/> ... <br/> `\]`          | ChatGPT, Claude                 |
| Bare    | —         | `\begin{align}...\end{align}`     | LaTeX convention                |
| Fenced  | —         | ` ```math`<br/> ... <br/> ` ``` ` | Many                            |

All styles can be mixed freely in the same document.

### Dollar delimiters

Inline: `$a^2 + b^2 = c^2$` that becomes $a^2 + b^2 = c^2$ inside a text line.

Block:

```
$$
\frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$
```

$$
\frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$

Pandoc rules prevent false positives — an opening `$` must not be followed by a space, and a closing `$` must not be followed by a digit. Prices like `$5` and `$10` render as literal text.

### Bracket delimiters

Inline: `\( e^{i\pi} + 1 = 0 \)`that becomes \( e^{i\pi} + 1 = 0 \) inside a text line.

Block:

```
\[
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
\]
```

\[
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
\]

### Bare `\begin{}` blocks

Standard LaTeX environments work without wrapping delimiters:

```
\begin{align}
\nabla \times \vec{B} - \frac{1}{c} \frac{\partial \vec{E}}{\partial t}
  &= \frac{4\pi}{c} \vec{j} \\
\nabla \cdot \vec{E} &= 4 \pi \rho
\end{align}
```

\begin{align}
\nabla \times \vec{B} - \frac{1}{c} \frac{\partial \vec{E}}{\partial t}
&= \frac{4\pi}{c} \vec{j} \\
\nabla \cdot \vec{E} &= 4 \pi \rho
\end{align}

It only works for `\begin{...}` blocks on the outer level. Other
valid backslash commands (see [$\KaTeX$ docs](https://katex.org/docs/supported))
must be put inside math delimiters:

```
$$
\def\arraystretch{1.5}
\begin{array}{c:c:c}
   a & b & c \\ \hline
   d & e & f \\ \hdashline
   g & h & i
\end{array}
$$
```

$$
\def\arraystretch{1.5}
\begin{array}{c:c:c}
   a & b & c \\ \hline
   d & e & f \\ \hdashline
   g & h & i
\end{array}
$$

### Fenced math blocks

Use a fenced code block with the `math` language identifier:

````
```math
\sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6}
```
````

```math
\sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6}
```

A plain fenced block (without `math`) renders as code, not math.

Fenced math blocks also support per-block attributes in curly braces:

````
```math {leqno fontsize=1.5}
E = mc^2 \tag{3a}
```
````

```math {leqno fontsize=1.5}
E = mc^2 \tag{3a}
```

See [Math Attributes](#math-attributes) below.

## Math Attributes

$\KaTeX$ rendering can be customized per-block with fence attributes or per-document with HTML comment directives.

### Fence Attributes (per-block)

Fence attributes are placed in `{...}` after the `math` language identifier. They apply only to that block.

| Attribute  | Type    | Default  | Values                | Description                                          |
| ---------- | ------- | -------- | --------------------- | ---------------------------------------------------- |
| `align`    | string  | `center` | `left` `center` `right` | Display math alignment (same semantics as the diagram blocks) |
| `leqno`    | boolean | `false`  |                       | Place equation numbers on the left side              |
| `fleqn`    | boolean | `false`  |                       | Flush-left display math (alias for `align=left`)     |
| `fontsize` | number  | `1.0`    | 0.3 – 5.0             | Font size scaling factor (multiplies base size)      |

Alignment notes:

- `align=left` is an alias for `fleqn` — both flush the display math left,
  with no reserved indent. If `align` and `fleqn` disagree, a non-center
  `align` wins (`align=right` right-aligns even with `fleqn` set).
- Equation numbers reserve space only when a formula has one, with a 1em
  gap to the formula:
  - by default (and with `align=left`), the number sits at the right margin
    when the container has room;
  - with `align=right`, the number sits just after the formula at the right
    margin;
  - with `leqno`, the number is on the left — just before the formula for
    `align=left`, at the left margin otherwise.

  In tight containers (shrink-wrapped layout cells, very wide formulas) the
  number moves next to the formula instead of overlapping it: it joins the
  formula's line, and a centered formula centers with its number as one
  line.
- Formulas wider than the column scroll horizontally regardless of
  alignment; a numbered formula scrolls with its number after it.

Examples:

````
```math {leqno}
E = mc^2 \tag{1}
```
````

```math {leqno}
E = mc^2 \tag{1}
```

````
```math {fontsize=2.0}
\frac{x^2}{y^2}
```
````

```math {fontsize=2.0}
\frac{x^2}{y^2}
```

````
```math {fleqn leqno fontsize=1.5}
f(x) = \int_{-\infty}^\infty \hat{f}(\xi)\,e^{2 \pi i \xi x}\,d\xi \tag{2}
```
````

```math {fleqn leqno fontsize=1.5}
f(x) = \int_{-\infty}^\infty \hat{f}(\xi)\,e^{2 \pi i \xi x}\,d\xi \tag{2}
```

````
```math {align=right}
E = mc^2 \tag{3}
```
````

```math {align=right}
E = mc^2 \tag{3}
```

### HTML Comment Directives (document-level)

Directives set default values for all math in the document. They use the same attribute syntax as fence attributes and persist until changed by another directive.

```markdown
<!-- math: leqno -->
<!-- math: fontsize=1.5 -->
```

Directives affect all math syntax: `$...$`, `$$...$$`, `\(...\)`, `\[...\]`, `\begin{}`, and ` ```math ``` `.

To reset a boolean directive: `<!-- math: !leqno -->`
To reset a non-boolean directive back to its default: `<!-- math: !fontsize -->`

### Scoping

How directives and fence attributes interact:

- **Document directives** (`<!-- math: ... -->`) set defaults for the entire document.
- **Fence attributes** (` ```math {...} `) override directives for that block only.
- After a fenced block ends, the document reverts to the directive values.

#### Example

A document sets `leqno` globally, then one fenced block adds `fontsize`:

````markdown
<!-- math: leqno -->

$$
a^2 + b^2 = c^2 \tag{1}
$$

```math {fontsize=1.44}
\oint_V f(s) \,ds \tag{2}
```

$$
x + y = z \tag{3}
$$
````

**Result:**

<!-- math: leqno -->

$$
a^2 + b^2 = c^2 \tag{1}
$$

```math {fontsize=1.44}
\oint_V f(s) \,ds \tag{2}
```

$$
x + y = z \tag{3}
$$

| Equation | Attributes applied                   | Source                     |
| -------- | ------------------------------------ | -------------------------- |
| (1)      | `leqno`                              | Document directive         |
| (2)      | `leqno` (inherited) + `fontsize=2.0` | Directive + fence override |
| (3)      | `leqno`                              | Document directive         |

The fenced block does not affect surrounding math — it only adds to its own scope.

<!-- math: !leqno -->

## Common Constructs

### Fractions and roots

`$\frac{a}{b}$` → $\frac{a}{b}$

`$\sqrt{x}$` → $\sqrt{x}$

`$\sqrt[7]{x}$` → $\sqrt[7]{x}$

### Subscripts and superscripts

`$x_i$` → $x_i$

`$x^2$` → $x^2$

`$x_i^{2}$` → $x_i^{2}$

### Greek letters

`$\alpha$` → $\alpha$

`$\beta$` → $\beta$

`$\gamma$` → $\gamma$

`$\Delta$` → $\Delta$

`$\Sigma$` → $\Sigma$

`$\Omega$` → $\Omega$

### Matrices

```
$$
\begin{pmatrix}
a & b \\
c & d
\end{pmatrix}
\begin{pmatrix}
x \\
y
\end{pmatrix}
=
\begin{pmatrix}
ax + by \\
cx + dy
\end{pmatrix}
$$
```

$$
\begin{pmatrix}
a & b \\
c & d
\end{pmatrix}
\begin{pmatrix}
x \\
y
\end{pmatrix}
=
\begin{pmatrix}
ax + by \\
cx + dy
\end{pmatrix}
$$

### Piecewise functions (cases)

```
$$
f(x) = \begin{cases}
  \det\begin{bmatrix}2 & 3\\ 5 & 7\end{bmatrix} & \text{if } x < 0 \\
  x & \text{if } x = 0 \\
  -e^{i\pi} & \text{if } x > 0 \\
\end{cases}
$$
```

$$
f(x) = \begin{cases}
 \det\begin{bmatrix}2 & 3\\ 5 & 7\end{bmatrix} & \text{if } x < 0 \\
 x & \text{if } x = 0 \\
 -e^{i\pi} & \text{if } x > 0 \\
\end{cases}
$$

## Wide Equations

Block math that exceeds the viewer width scrolls horizontally — no content is clipped.

## Invalid LaTeX

Unrecognized commands render as a compact inline error message instead of crashing. This lets you view documents with partial math support:

`$$ \undefinedcommand $$`

## Showing the Source

Add the `{source}` attribute (or `{source=true}`) to a math fence to show the
formula **source** instead of typesetting it — highlighted as LaTeX:

```math {source}
e^{i\pi} + 1 = 0
```

Set it for every following math fence with `<!-- math: source=true -->`;
`<!-- math: !source -->` turns it off again. Without the attribute the same
fence typesets as usual. (The examples above use an older workaround — a
four-backtick outer fence — which also still works, as does tagging the block
` ```latex ` directly.)

### Download as PNG

Hover over a rendered block formula (or tap it on a touch screen) and use the download chip in its top-right corner to save a PNG. Choose a resolution (`1×`–`4×`) and whether to keep the background transparent; the default follows the selected app theme including its background, and the choices are remembered. This works for display math (`$$…$$`, `\[…\]`, bare `\begin{align}` environments and ` ```math ` fences) — inline math has no download button.

## $\KaTeX$ Reference

$\KaTeX$ supports most of $\LaTeX$'s math mode. For the full list of supported commands and symbols:

**[$\KaTeX$ Supported Functions](https://katex.org/docs/supported)**

## Math in Diagram Labels

Mermaid diagram labels use their own delimiter — `$$…$$` — and render as display-style math inside the diagram. See [Mermaid.md](Mermaid.md#mathematical-notation) for the syntax and its caveats.

## Chemistry in Math

Chemical formulas use the `\ce{...}` and `\pu{...}` commands inside any math delimiter. See [Chemistry.md](Chemistry.md) for details.
