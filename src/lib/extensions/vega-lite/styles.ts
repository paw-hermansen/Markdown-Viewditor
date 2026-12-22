import { blockHostCss, errorBlockCss } from "../fence-blocks";

let injected = false;

/**
 * Vega-Lite block layout. `data-align` on the wrapper drives horizontal
 * alignment with the same mechanism (and values) as Mermaid's `align`.
 * The SVG carries explicit `width`/`height` attributes (render-core.ts
 * pins them).
 *
 * Two width modes (mirroring Mermaid/SMILES `fitToWidth`):
 *
 * - default (`fitToWidth=true`): `max-width: 100%; height: auto` scales
 *   the chart down to the viewer column.
 * - `data-fit-to-width="false"`: the spec's size is kept and the block
 *   scrolls horizontally. Alignment is driven by auto margins on the
 *   `.vega-lite-scroll-content` inner wrapper, never `justify-content`
 *   (centered flex content overflows both ends in a scroll container).
 *
 * The wrapper/align and error CSS are the shared extension-block shape
 * (see ../fence-blocks.ts); only the prefix and the warning row below are
 * Vega-Lite-specific.
 */
export const VEGA_LITE_STYLES =
  blockHostCss("vega-lite") +
  errorBlockCss("vega-lite") +
  `
      /* Non-fatal warnings (e.g. an image file that could not be read) on
         their own row under the chart. */
      .vega-lite-block {
        flex-wrap: wrap;
      }
      .vega-lite-warn-msg {
        flex-basis: 100%;
        color: #b45309;
        font-size: 0.85em;
        margin: 0.25em 0 0;
      }
    `;

export function injectVegaLiteStyles(): void {
  if (injected) return;
  if (typeof document === "undefined") return;

  if (!document.querySelector(`style[data-ext="vega-lite"]`)) {
    const style = document.createElement("style");
    style.dataset.ext = "vega-lite";
    style.textContent = VEGA_LITE_STYLES;
    document.head.appendChild(style);
  }

  injected = true;
}
