let injected = false;

/**
 * Layout block CSS (plan §6.2). Grid mode uses CSS Grid with `fr` tracks (the
 * `--layout-cols` value comes from the resolver's track widths); `cols=auto`
 * is a natural-width flex row. Per-cell `--cell-scale` is a logical-px /
 * font-size multiplier (§6.4) — never `transform: scale()`/`zoom`: those
 * mis-scale inline SVG resources (SMILES mask knockouts) and drift under
 * WebKit page zoom, and `transform` does not shrink the layout box.
 */
export const LAYOUT_STYLES = `
      .viewer-content .md-layout {
        box-sizing: border-box;
        width: 100%;
        margin: 1em 0;
        gap: var(--layout-gap, 16px);
      }

      /* Grid mode (default & cols=1..12) */
      .viewer-content .md-layout-grid {
        display: grid;
        grid-template-columns: var(--layout-cols, repeat(2, minmax(0, 1fr)));
      }

      /* Auto / natural-width flow mode (cols=auto) */
      .viewer-content .md-layout-auto {
        display: flex;
        flex-wrap: nowrap;
        align-items: flex-start; /* default valign=top; the [data-valign]
                                    rules below override per container */
      }
      .viewer-content .md-layout-auto[data-align="left"] {
        justify-content: flex-start;
      }
      .viewer-content .md-layout-auto[data-align="center"] {
        justify-content: center;
      }
      .viewer-content .md-layout-auto[data-align="right"] {
        justify-content: flex-end;
      }
      .viewer-content .md-layout-auto[data-overflow="wrap"] {
        flex-wrap: wrap;
      }
      .viewer-content .md-layout[data-overflow="scroll"] {
        overflow-x: auto;
        overflow-y: hidden;
      }

      /* Cells */
      .viewer-content .md-layout-cell {
        box-sizing: border-box;
        min-width: 0; /* critical so grid/flex children don't blow out track width */
        /* Per-cell content scale (§6.4): text/inline content (incl. KaTeX's
           em-relative sizes) scales via font-size; diagram blocks multiply
           their rendered px dims by the same factor */
        font-size: calc(1em * var(--cell-scale, 1));
      }
      .viewer-content .md-layout-auto > .md-layout-cell {
        flex: 0 1 auto;
        width: auto;
      }
      .viewer-content .md-layout[data-overflow="scroll"] > .md-layout-cell,
      .viewer-content .md-layout-cell[data-overflow="scroll"] {
        flex: 0 0 auto;
      }
      .viewer-content .md-layout-cell[data-overflow="scroll"] {
        overflow-x: auto;
        overflow-y: hidden;
      }

      /* Remove excess top/bottom margins on first/last children inside a cell
         so vertical alignment (especially valign=center on SMILES + KaTeX) is exact */
      .viewer-content .md-layout-cell > :first-child {
        margin-top: 0;
      }
      .viewer-content .md-layout-cell > :last-child {
        margin-bottom: 0;
      }

      /* In cols=auto mode or width=auto columns, let diagram/math wrappers hug their content
         instead of claiming width: 100% */
      .viewer-content .md-layout-auto .smiles-block,
      .viewer-content .md-layout-auto .mermaid-block,
      .viewer-content .md-layout-auto .vega-lite-block,
      .viewer-content .md-layout-auto .katex-block,
      .viewer-content .md-layout-cell[data-col-width="auto"] .smiles-block,
      .viewer-content .md-layout-cell[data-col-width="auto"] .mermaid-block,
      .viewer-content .md-layout-cell[data-col-width="auto"] .vega-lite-block,
      .viewer-content .md-layout-cell[data-col-width="auto"] .katex-block {
        width: auto;
      }

      /* Vertical alignment — two regimes (§3 valign semantics):
         - grid mode: rows are uniform. Cells stretch to the tallest cell of
           their row (array geometry — the exports' table rows do the same),
           so borders form clean rectangles. valign positions the *content*
           inside the stretched cell: auto margins absorb the free space and
           resolve to zero on overflow (the SMILES scroll trick — content
           stays reachable, never clipped at the top). Top keeps plain block
           flow so inter-block margins collapse normally.
         - cols=auto: cells stay content-sized units and valign positions
           the cell in the flow row (the SMILES + = + SMILES behavior). */
      .viewer-content .md-layout-grid > .md-layout-cell {
        align-self: stretch;
      }
      .viewer-content
        .md-layout-grid
        > .md-layout-cell[data-valign="center"],
      .viewer-content
        .md-layout-grid
        > .md-layout-cell[data-valign="bottom"] {
        display: flex;
        flex-direction: column;
      }
      .viewer-content
        .md-layout-grid
        > .md-layout-cell[data-valign="center"]
        > :first-child {
        margin-top: auto;
      }
      .viewer-content
        .md-layout-grid
        > .md-layout-cell[data-valign="center"]
        > :last-child {
        margin-bottom: auto;
      }
      .viewer-content
        .md-layout-grid
        > .md-layout-cell[data-valign="bottom"]
        > :first-child {
        margin-top: auto;
      }
      .viewer-content .md-layout-auto[data-valign="top"] {
        align-items: flex-start;
      }
      .viewer-content .md-layout-auto[data-valign="center"] {
        align-items: center;
      }
      .viewer-content .md-layout-auto[data-valign="bottom"] {
        align-items: flex-end;
      }
      .viewer-content
        .md-layout-auto
        > .md-layout-cell[data-valign="top"] {
        align-self: flex-start;
      }
      .viewer-content
        .md-layout-auto
        > .md-layout-cell[data-valign="center"] {
        align-self: center;
      }
      .viewer-content
        .md-layout-auto
        > .md-layout-cell[data-valign="bottom"] {
        align-self: flex-end;
      }

      /* Horizontal alignment per cell (propagates to text and diagram wrappers
         unless a diagram fence explicitly set its own align) */
      .viewer-content .md-layout-cell[data-align="left"] {
        text-align: left;
      }
      .viewer-content .md-layout-cell[data-align="center"] {
        text-align: center;
      }
      .viewer-content .md-layout-cell[data-align="right"] {
        text-align: right;
      }

      /* Border mode — border is a 3-tier inherited boolean (§3). When any
         cell is bordered the container switches to the box model: the gap
         becomes gap/2 cell padding (identical visual spacing) and shared
         edges collapse to single lines — the array/table look. Cells with
         resolved border=false stay unbordered (holes in the grid). */
      .viewer-content .md-layout[data-border="true"] {
        gap: 0;
      }
      .viewer-content .md-layout[data-border="true"] > .md-layout-cell {
        padding: calc(var(--layout-gap, 16px) / 2);
        /* Collapse shared edges: each cell overlaps its right/bottom
           neighbour's border by 1px, so adjacent borders render as one. */
        margin: 0 -1px -1px 0;
        border-radius: 0;
      }
      .viewer-content .md-layout-cell[data-border="true"] {
        border: 1px solid var(--border);
      }
    `;

export function injectLayoutStyles(): void {
  if (injected) return;
  if (typeof document === "undefined") return;

  if (!document.querySelector(`style[data-ext="layout"]`)) {
    const style = document.createElement("style");
    style.dataset.ext = "layout";
    style.textContent = LAYOUT_STYLES;
    document.head.appendChild(style);
  }

  injected = true;
}
