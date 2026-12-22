/**
 * Shared fence-block HTML and CSS for the generated-content extensions
 * (Mermaid, Vega-Lite, SMILES). The block hosts all follow one shape —
 * a `{prefix}-block` wrapper whose `data-align` drives horizontal alignment,
 * a `{prefix}-scroll-content` inner wrapper for natural-size (fitToWidth=
 * false) scrolling, and a `{prefix}-error` / `{prefix}-error-msg` fallback
 * pair — so the markup and (where the CSS is identical) the styles come
 * from one generator per prefix instead of three copies.
 */
import { escapeHtml } from "$lib/utils/escape";

/**
 * The error-block fallback: the fence source in a `{prefix}-error` `<pre>`
 * (escaped) plus a `{prefix}-error-msg` line, inside the usual block
 * wrapper so alignment and fit attributes still apply.
 *
 * @param prefix - Block namespace ("mermaid", "vega-lite", "smiles").
 * @param content - Fence source to show (escaped verbatim; callers trim if
 *   their contract calls for it).
 * @param align - `data-align` value.
 * @param message - Full error message (escaped).
 * @param wrapperAttrs - Extra wrapper attributes after `data-align` (e.g.
 *   Mermaid's `data-fit-to-width` + `--mermaid-max-width` style).
 */
export function errorBlock(
  prefix: string,
  content: string,
  align: string,
  message: string,
  wrapperAttrs = "",
): string {
  return (
    `<div class="${prefix}-block ${prefix}-error-block" data-align="${align}"${wrapperAttrs}>` +
    `<pre class="${prefix}-error">${escapeHtml(content)}</pre>` +
    `<p class="${prefix}-error-msg">${escapeHtml(message)}</p>` +
    `</div>`
  );
}

/**
 * The shared block-host CSS (Vega-Lite and SMILES use it verbatim):
 * `data-align` driven flex layout, responsive-by-default SVGs, and the
 * two-mode `fitToWidth` contract — scale down to the column, or keep the
 * rendered size and scroll horizontally. Scroll-mode alignment is driven
 * by auto margins on the inner wrapper, never `justify-content` (centered
 * flex content overflows both ends and the left part becomes unreachable
 * in a scroll container; auto margins resolve to zero on overflow, so wide
 * content always overflows rightward — fully scrollable).
 *
 * @param prefix - Block namespace; every selector is `.{prefix}-…`.
 */
export function blockHostCss(prefix: string): string {
  return `
      .${prefix}-block {
        box-sizing: border-box;
        display: flex;
        width: 100%;
        margin: 1em 0;
        overflow: visible;
        align-items: flex-start;
      }
      .${prefix}-block[data-align="left"] {
        justify-content: flex-start;
      }
      .${prefix}-block[data-align="center"] {
        justify-content: center;
      }
      .${prefix}-block[data-align="right"] {
        justify-content: flex-end;
      }
      .${prefix}-block.${prefix}-error-block {
        flex-direction: column;
        align-items: stretch;
      }
      .${prefix}-block svg {
        display: block;
        max-width: 100%;
        height: auto;
      }
      /* fitToWidth=false: keep the rendered size, scroll horizontally. */
      .${prefix}-block[data-fit-to-width="false"] {
        overflow-x: auto;
        /* Keep older WebViews from promoting the other axis to auto. */
        overflow-y: hidden;
        overflow-y: clip;
        justify-content: flex-start;
      }
      .${prefix}-block[data-fit-to-width="false"] .${prefix}-scroll-content {
        display: inline-block;
        flex: 0 0 auto;
        max-width: none;
        vertical-align: top;
        margin-left: auto;
        margin-right: auto;
      }
      .${prefix}-block[data-fit-to-width="false"][data-align="left"] .${prefix}-scroll-content {
        margin-left: 0;
        margin-right: 0;
      }
      .${prefix}-block[data-fit-to-width="false"][data-align="right"] .${prefix}-scroll-content {
        margin-left: auto;
        margin-right: 0;
      }
      .${prefix}-block[data-fit-to-width="false"] svg {
        max-width: none;
        height: auto;
      }
    `;
}

/**
 * The shared error-content CSS: `{prefix}-error` (the escaped source) and
 * `{prefix}-error-msg` (the failure line). Identical across Mermaid,
 * Vega-Lite, and SMILES — only the prefix differs.
 */
export function errorBlockCss(prefix: string): string {
  return `
      .${prefix}-error {
        color: #cc0000;
        font-size: 0.9em;
        white-space: pre-wrap;
        padding: 0.5em;
        border: 1px solid #cc0000;
        border-radius: 4px;
        background: rgba(204, 0, 0, 0.05);
      }
      .${prefix}-error-msg {
        color: #cc0000;
        font-size: 0.85em;
        margin-top: 0.25em;
      }
    `;
}
