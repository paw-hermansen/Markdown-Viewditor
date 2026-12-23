import { blockHostCss, errorBlockCss } from "../fence-blocks";

let injected = false;

/**
 * SMILES block layout. `data-align` on the wrapper drives horizontal
 * alignment with the same mechanism (and values) as Mermaid's `align`.
 * The size contract (renderer.ts) sets explicit `width`/`height`
 * attributes on the SVG.
 *
 * Two width modes (mirroring Mermaid's `fitToWidth`):
 *
 * - default (`fitToWidth=true`): `max-width: 100%; height: auto` scales
 *   the structure down to the viewer column.
 * - `data-fit-to-width="false"`: the scaled size is kept and the block
 *   scrolls horizontally. Alignment is driven by auto margins on the
 *   `.smiles-scroll-content` inner wrapper, never `justify-content`:
 *   centered flex content overflows both ends and the left part becomes
 *   unreachable in a scroll container. Auto margins absorb free space
 *   when the structure is narrow (align works) and resolve to zero on
 *   overflow, so the structure always overflows rightward — fully
 *   scrollable (same trick, same wrapper, same axis fallback as Mermaid's
 *   scroll mode).
 *
 * The wrapper/align and error CSS are the shared extension-block shape
 * (see ../fence-blocks.ts); only the prefix is SMILES-specific.
 */
export const SMILES_STYLES = blockHostCss("smiles") + errorBlockCss("smiles");

export function injectSmilesStyles(): void {
  if (injected) return;
  if (typeof document === "undefined") return;

  if (!document.querySelector(`style[data-ext="smiles"]`)) {
    const style = document.createElement("style");
    style.dataset.ext = "smiles";
    style.textContent = SMILES_STYLES;
    document.head.appendChild(style);
  }

  injected = true;
}
