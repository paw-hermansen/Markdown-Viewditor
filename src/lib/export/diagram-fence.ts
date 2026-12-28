import type { FenceOptionSchema } from "$lib/extensions/types";
import {
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "$lib/extensions/fence-options";
import { sniffSvgDimensions } from "./images";

/**
 * The diagram fence pipeline, shared by every export engine:
 * `{key=val}` attrs → resolved host options → rendered SVG → sniffed natural
 * size → page-fitted frame → engine markup. Each engine contributes three
 * hooks (`render` / `frame` / `embed`) and its failure policy; everything
 * around them — option resolution order, the size sniff, the warning text —
 * lives here so ODT, DOCX, and the typeset PDF cannot drift.
 */

/** Parse `{key=val}` attrs from a fence info string into explicit options. */
export function fenceAttrs(
  info: string,
  schema: FenceOptionSchema,
): Record<string, unknown> {
  const rawAttrs = extractBraceAttrs(info);
  if (!rawAttrs) return {};
  return validateExplicitFenceOptions(parseAttrString(rawAttrs), schema);
}

/** A sniffed SVG natural size (0 × 0 when the sniff could not find one). */
export interface SvgSize {
  width: number;
  height: number;
}

/** The shared frame math's output as rounded whole pixels (XML attrs). */
export function roundedFrame(frame: {
  frameWidthPx: number;
  frameHeightPx: number;
}): SvgSize {
  return {
    width: Math.round(frame.frameWidthPx),
    height: Math.round(frame.frameHeightPx),
  };
}

export type DiagramPrepared<TOpts> = {
  svgXml: string;
  dims: SvgSize;
  opts: TOpts;
};

export type DiagramPrepareRequest<TOpts> = {
  content: string;
  fenceInfo: string;
  schema: FenceOptionSchema;
  sourceLine: number;
  hooks: Pick<DiagramFenceHooks<TOpts, unknown>, "resolveOptions" | "render">;
};

export interface DiagramFenceHooks<TOpts, TFrame> {
  /** Resolve the fence's host options (the engine's build*Options). */
  resolveOptions(sourceLine: number, fenceOpts: Record<string, unknown>): TOpts;
  /** Render the diagram to its final SVG. Throws on failure. */
  render(content: string, opts: TOpts): Promise<string> | string;
  /** Fit the sniffed natural size to the engine's page/column. */
  frame(dims: SvgSize, opts: TOpts): TFrame;
  /** Emit the engine's block markup around the framed SVG. */
  embed(
    svgXml: string,
    frame: TFrame,
    dims: SvgSize,
    opts: TOpts,
    label: string,
  ): Promise<string> | string;
}

export interface DiagramFenceRequest<TOpts, TFrame> {
  /** Display name for warnings ("Mermaid", "SMILES", "Vega-Lite"). */
  family: string;
  /** Diagnostic label ("mermaid(token@12)"). */
  label: string;
  content: string;
  /** The fence's full info string (language + `{key=val}` attrs). */
  fenceInfo: string;
  schema: FenceOptionSchema;
  sourceLine: number;
  warnings: string[];
  /** How a render failure degrades in the warning text. */
  failureNote: string;
  /** What the caller renders on failure (null = fall back to source code). */
  onFailure: (message: string) => string | null;
  /**
   * Artifact prepared during natural-track measurement. Reuses the SVG and
   * sniffed dimensions so final rendering does not rerun the diagram engine.
   */
  prepared?: DiagramPrepared<TOpts> | null;
  hooks: DiagramFenceHooks<TOpts, TFrame>;
}

type PrepareResult<TOpts> =
  | { ok: true; prepared: DiagramPrepared<TOpts> }
  | { ok: false; message: string };

async function prepareDiagramFenceResult<TOpts>(
  request: DiagramPrepareRequest<TOpts>,
): Promise<PrepareResult<TOpts>> {
  try {
    const fenceOpts = fenceAttrs(request.fenceInfo, request.schema);
    const opts = request.hooks.resolveOptions(request.sourceLine, fenceOpts);
    const svgXml = await request.hooks.render(request.content, opts);
    // Measurement is speculative: keep sniff warnings out of the real export
    // warnings (the final render reports failures through its normal path).
    const dims = sniffSvgDimensions(
      new TextEncoder().encode(svgXml),
      "diagram",
      [],
    ) ?? { width: 0, height: 0 };
    return { ok: true, prepared: { svgXml, dims, opts } };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Render and sniff a diagram without framing/embedding it. Returns `null` on
 * failure; the caller's final render will retry and report the failure.
 */
export async function prepareDiagramFence<TOpts>(
  request: DiagramPrepareRequest<TOpts>,
): Promise<DiagramPrepared<TOpts> | null> {
  const result = await prepareDiagramFenceResult(request);
  return result.ok ? result.prepared : null;
}

/**
 * Render one diagram fence. Returns `null` when rendering failed (warnings
 * recorded) and the caller should fall back to the fence's source code —
 * or the engine's own failure markup, when its `onFailure` produces one.
 */
export async function renderDiagramFence<TOpts, TFrame>(
  request: DiagramFenceRequest<TOpts, TFrame>,
): Promise<string | null> {
  const {
    family,
    label,
    content,
    fenceInfo,
    schema,
    sourceLine,
    warnings,
    hooks,
  } = request;
  try {
    const prepared =
      request.prepared ??
      (await prepareDiagramFence({
        content,
        fenceInfo,
        schema,
        sourceLine,
        hooks,
      }));
    if (!prepared) {
      // Reproduce the real failure message/warning by preparing again with
      // the request warnings — the measurement pass deliberately stayed quiet.
      const failed = await prepareDiagramFenceResult({
        content,
        fenceInfo,
        schema,
        sourceLine,
        hooks,
      });
      const message = failed.ok ? "unknown error" : failed.message;
      warnings.push(
        `${family} rendering failed (${message}); ${request.failureNote}.`,
      );
      return request.onFailure(message);
    }
    const frame = hooks.frame(prepared.dims, prepared.opts);
    return await hooks.embed(
      prepared.svgXml,
      frame,
      prepared.dims,
      prepared.opts,
      label,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    warnings.push(
      `${family} rendering failed (${message}); ${request.failureNote}.`,
    );
    return request.onFailure(message);
  }
}
