/**
 * Typst `image(…)` call emission — the one builder for every embedded
 * asset (math rasters, inline images, inline SVG, diagram SVG/PNG).
 *
 * The argument order is fixed (`name`, `width`, `height`, `alt`); the
 * px→pt conversion (`toFixed(2)`) and `alt` string-literal escaping are
 * the shared contract the export tests pin. Sizing policy (page fitting,
 * `#box` inline wrapping, `block(breakable: false)`) stays with each
 * caller — this only formats the call.
 */
import { stringLiteral } from "./esc";
import { pxToPt } from "./geometry";

export interface ImageRef {
  /** Asset name as stored in the export's asset map (e.g. `image0.svg`). */
  name: string;
  /** `width: …pt` when defined; omitted lets Typst use the natural width. */
  widthPx?: number;
  /** `height: …pt` when defined; omitted keeps the aspect ratio. */
  heightPx?: number;
  /** `alt: …` (string-literal escaped) when defined. */
  alt?: string;
}

/** A Typst `image(…)` call with optional size and alt text. */
export function imageRef({ name, widthPx, heightPx, alt }: ImageRef): string {
  const args = [stringLiteral(name)];
  if (widthPx !== undefined) {
    args.push(`width: ${pxToPt(widthPx).toFixed(2)}pt`);
  }
  if (heightPx !== undefined) {
    args.push(`height: ${pxToPt(heightPx).toFixed(2)}pt`);
  }
  if (alt !== undefined) args.push(`alt: ${stringLiteral(alt)}`);
  return `image(${args.join(", ")})`;
}
