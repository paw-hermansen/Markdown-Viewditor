import type Token from "markdown-it/lib/token.mjs";
import type { InvokeImpl } from "../assets";
import type { ExportOptions } from "./options";
import type { ResolvedImage } from "./images";
import type { AutomaticStyle, MathObject } from "./odf-styles";
import { createBuildContext } from "./context";
import { renderTokens } from "./blocks";
import { collectFootnotes } from "../token-analysis";
import type { DirectiveStateMaps } from "$lib/extensions/directives";

interface BuildResult {
  bodyXml: string;
  autoStyles: AutomaticStyle[];
  images: Map<string, ResolvedImage>;
  mathObjects: MathObject[];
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

  // ── pre-render footnote bodies ──
  for (const { id, bodyTokens } of collectFootnotes(tokens)) {
    ctx.footnoteBodies.set(id, await renderTokens(ctx, bodyTokens));
  }

  const bodyXml = await renderTokens(ctx, tokens);

  return {
    bodyXml,
    autoStyles: Array.from(ctx.autoStyles.entries()).map(([name, xml]) => ({
      name,
      xml,
    })),
    images: ctx.images,
    mathObjects: ctx.mathObjects,
  };
}
