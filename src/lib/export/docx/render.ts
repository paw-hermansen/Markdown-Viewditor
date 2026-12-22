/**
 * Top-level document build for the DOCX exporter (mirrors `odt/render.ts`):
 * pre-render footnote bodies in document order, then walk the main token
 * stream once. All mutable state lives in the {@link DocxBuildContext}.
 */
import type Token from "markdown-it/lib/token.mjs";
import type { DirectiveStateMaps } from "$lib/extensions/directives";
import type { InvokeImpl } from "../assets";
import type { ExportOptions } from "./options";
import type { ResolvedImage } from "../images";
import type { FootnoteDef, RelEntry } from "./context";
import type { NumEntry } from "./styles";
import { createBuildContext } from "./context";
import { renderFootnoteBody, renderTokens } from "./blocks";
import { collectFootnotes } from "../token-analysis";

export interface BuildResult {
  bodyXml: string;
  images: Map<string, ResolvedImage>;
  rels: RelEntry[];
  nums: NumEntry[];
  footnoteDefs: FootnoteDef[];
  /** Layout-cell paragraph style variants for `styles.xml` (§7.5). */
  styleVariants: string[];
}

/** Everything one engine's document build needs (see the exporters). */
export interface BuildDocumentRequest {
  tokens: Token[];
  invokeImpl: InvokeImpl;
  warnings: string[];
  options: ExportOptions;
  /** Per-namespace directive line maps (extensions/directives.ts). */
  directives: DirectiveStateMaps;
  /** The document's own path — relative image/link resolution base. */
  filePath: string | null;
}

export async function buildDocument(
  req: BuildDocumentRequest,
): Promise<BuildResult> {
  const { tokens, invokeImpl, warnings, options, directives, filePath } = req;
  const ctx = createBuildContext({
    invokeImpl,
    warnings,
    options,
    directiveStateMap: directives.math,
    mermaidDirectiveStateMap: directives.mermaid,
    smilesDirectiveStateMap: directives.smiles,
    vegaLiteDirectiveStateMap: directives["vega-lite"],
    filePath,
  });

  // ── pre-render footnote bodies (document order = w:id order) ──
  for (const { id, label, bodyTokens } of collectFootnotes(tokens)) {
    const def: FootnoteDef = {
      id: ctx.footnoteCounter.n++,
      label,
      bodyXml: await renderFootnoteBody(ctx, bodyTokens),
    };
    ctx.footnoteById.set(id, def);
    ctx.footnoteDefs.push(def);
  }
  const bodyXml = await renderTokens(ctx, tokens);

  return {
    bodyXml,
    images: ctx.images,
    rels: ctx.rels,
    nums: ctx.nums,
    footnoteDefs: ctx.footnoteDefs,
    // Layout-cell paragraph style variants (§7.5) for styles.xml.
    styleVariants: [...ctx.styleVariants.values()],
  };
}
