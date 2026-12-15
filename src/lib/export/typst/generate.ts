/**
 * Typst source generation — orchestration.
 *
 * Two pre-passes feed the block walk (`blocks.ts`):
 * - **Heading labels**: every heading gets a Typst label derived from its
 *   GitHub-style slug (`githubSlugify`, the viewer's anchor ids), so
 *   internal `#fragment` links can become `#link(<label>)` references.
 * - **Footnote bodies**: `markdown-it-footnote` collects all footnotes in a
 *   trailing `footnote_block` and repeats references by ID; Typst wants the
 *   body once (`#footnote[…] <fn-N>`) and label pointers after
 *   (`#footnote(<fn-N>)`). (Same pre-render pass shape as `odt/render.ts`.)
 *
 * Returns the document body plus the embedded image/SVG assets (virtual
 * name → bytes) that the Rust compile command loads as `files`. The theme
 * `#set` preamble and document metadata land with their commits.
 */
import type Token from "markdown-it/lib/token.mjs";
import {
  extractDirectiveStateMap,
  extractMathDirectiveStateMap,
} from "$lib/extensions/directives";
import { githubSlugify } from "$lib/utils/markdown-it-setup";
import type { InvokeImpl } from "../assets";
import type { Frontmatter } from "$lib/types";
import { renderTokens } from "./blocks";
import {
  DEFAULT_CARD_STYLE,
  renderFrontmatterCard,
  type CardStyle,
} from "./card";
import { createBuildContext, type TypstBuildContext } from "./context";
import { plainText } from "./inline";
import type { BarPaint, BoxChrome } from "./theme";
import { HLJS_COLORS } from "../highlight";
import { stringLiteral } from "./esc";
import { warmMathRasterCache } from "../math-render";
import { collectMathRasterItems, mathTargetFontSizePx } from "./math";

export interface TypstAsset {
  name: string;
  bytes: Uint8Array;
}

export interface TypstDocument {
  /** The Typst source for the document body. */
  main: string;
  /** Embedded images/SVGs, loaded by the Rust command as `files`. */
  assets: TypstAsset[];
  /** Non-fatal export warnings (unresolvable images, degraded links, …). */
  warnings: string[];
}

export interface GenerateOptions {
  /** Tauri `invoke` for reading local images (absent in tests). */
  invokeImpl?: InvokeImpl;
  /** Reuse an existing warning sink (the exporter's `ExportResult`). */
  warnings?: string[];
  /** Theme `#set`/`#show` preamble (theme.ts `buildPreamble`). */
  preamble?: string;
  /** Math ink and body size (from the theme sample). */
  math?: { color?: string; bodyTextSizePx?: number };
  /** Table rules + header shading (theme sample). */
  table?: {
    stroke?: string;
    strokeWidthPx?: number;
    headerFill?: string;
  };
  /** `<mark>` ink/fill and the blockquote card + left rule (theme sample). */
  mark?: { fill?: string; ink?: string };
  quoteBar?: { fill?: string; widthPx?: number };
  quoteCard?: { fill?: string };
  quoteChrome?: BoxChrome;
  /** `hr` gradient divider bar (theme sample); null = plain rule. */
  hrBar?: BarPaint | null;
  /** `li` margin-bottom → list item spacing (theme sample; px). */
  listSpacingPx?: number;
  /** `img` border-radius (theme sample; px; 0 = square corners). */
  imgRadiusPx?: number;
  /**
   * Neutral printer-friendly output (PDF output-style policy): diagrams
   * pin `theme=auto` → light instead of following the viewer theme.
   */
  neutralStyle?: boolean;
  /** Code block ink/fill, per-token colors, font stack and pane chrome. */
  code?: {
    color?: string;
    fill?: string;
    hljsColors?: Record<string, string>;
    font?: string[];
    chrome?: BoxChrome;
  };
  /** Markdown source — scanned for HTML-comment directive state maps. */
  markdown?: string;
  /** Document file path (Vega-Lite local image-href resolution). */
  baseFile?: string | null;
  /** Frontmatter for the optional card. */
  frontmatter?: Frontmatter | null;
  /** Include the frontmatter/skill card (the export dialog toggle). */
  includeFrontmatterCard?: boolean;
  /** Card chrome colors (from the theme sample). */
  card?: CardStyle;
  /** Document metadata for `#set document(…)` (PDF properties). */
  title?: string;
  author?: string;
  /**
   * Re-parser for markdown found inside raw html blocks (`<details>`
   * bodies). The exporter supplies the app's parser so bodies keep their
   * headings (labels registered) and anchors resolve.
   */
  parseBlocks?: (markdown: string) => Token[];
}

/** Assign each heading a unique label (`<slug>`, `<slug-1>`, …). */
function assignHeadingLabels(tokens: Token[], ctx: TypstBuildContext): void {
  // Counts live in the context: details bodies register labels too and
  // must not collide with the main document's slugs.
  const counts = ctx.headingSlugCounts;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== "heading_open") continue;
    const inline = tokens[i + 1];
    // The id the parser stamped (an explicit `{#id}`, or the one
    // markdown-it-anchor slugified) is the app's real anchor target —
    // mirror it exactly so links resolve the way they do in the viewer.
    // Recomputing the slug here ignored `{#custom-test-id}` (the link
    // degraded to plain underlined text in the PDF). Streams parsed
    // without anchor (tests) fall back to the recomputed slug.
    const slug =
      token.attrGet("id") ||
      githubSlugify(
        plainText(inline?.type === "inline" ? (inline.children ?? []) : []),
      );
    if (!slug) continue;
    const seen = counts.get(slug) ?? 0;
    counts.set(slug, seen + 1);
    // Labels must start with a letter; mirror markdown-it-anchor's
    // uniqueSlugStartIndex: 1 for duplicates.
    const base = seen === 0 ? slug : `${slug}-${seen}`;
    const label = /^[a-z]/.test(base) ? base : `h-${base}`;
    ctx.headingLabels.set(token, label);
    // The first heading keeps the bare slug target (markdown-it-anchor
    // semantics); later duplicates are targeted by their `-N` slug.
    ctx.knownSlugs.set(base, label);
  }
}

/**
 * `<details>` html blocks swallow their body (a type-6 html block ends
 * only at a blank line), so the markdown inside — including headings that
 * anchors target — arrives as raw text. Re-parse each body with the
 * caller's parser and register its heading labels here, before any link
 * resolves against `knownSlugs`. Without `parseBlocks` (tests) the body
 * degrades to plain text at render time.
 */
function preParseDetailsBodies(tokens: Token[], ctx: TypstBuildContext): void {
  if (!ctx.parseBlocks) return;
  for (const token of tokens) {
    if (token.type !== "html_block") continue;
    const body = /<\/summary>([\s\S]*?)<\/details>/i.exec(token.content)?.[1];
    if (!body || !body.trim()) continue;
    let bodyTokens: Token[];
    try {
      bodyTokens = ctx.parseBlocks(body);
    } catch {
      continue;
    }
    assignHeadingLabels(bodyTokens, ctx);
    ctx.detailsBodies.set(token, bodyTokens);
  }
}

/**
 * Pre-render footnote bodies and assign their labels. The trailing
 * `footnote_block` is skipped by the block walk (its content lives in
 * `footnoteBodies` instead). The markdown-it stream is one flat token
 * array (open/close spans), so a linear scan finds every footnote.
 */
async function preRenderFootnotes(
  tokens: Token[],
  ctx: TypstBuildContext,
): Promise<void> {
  let n = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "footnote_open") continue;
    const id = String(tokens[i].meta?.id ?? tokens[i].meta?.label ?? "0");
    const body: Token[] = [];
    for (
      let j = i + 1;
      j < tokens.length && tokens[j].type !== "footnote_close";
      j++
    ) {
      if (tokens[j].type !== "footnote_anchor") body.push(tokens[j]);
    }
    if (!ctx.footnoteLabels.has(id)) {
      n += 1;
      ctx.footnoteLabels.set(id, `fn-${n}`);
    }
    ctx.footnoteBodies.set(id, await renderTokens(body, ctx));
  }
}

export async function generateTypst(
  tokens: Token[],
  opts: GenerateOptions = {},
): Promise<TypstDocument> {
  const ctx = createBuildContext({
    invokeImpl: opts.invokeImpl,
    warnings: opts.warnings ?? [],
    mathColor: opts.math?.color ?? "#000000",
    mathTargetFontSizePx: mathTargetFontSizePx(opts.math?.bodyTextSizePx ?? 16),
    bodyTextSizePx: opts.math?.bodyTextSizePx ?? 16,
    tableStroke: opts.table?.stroke ?? "#808080",
    tableStrokeWidthPx: opts.table?.strokeWidthPx ?? 1,
    tableHeaderFill: opts.table?.headerFill ?? "rgba(0, 0, 0, 0)",
    markFill: opts.mark?.fill ?? "#ffff00",
    markInk: opts.mark?.ink ?? "#000000",
    quoteBarFill: opts.quoteBar?.fill ?? "#808080",
    quoteBarWidthPx: opts.quoteBar?.widthPx ?? 4,
    quoteCardFill: opts.quoteCard?.fill ?? "rgba(0, 0, 0, 0)",
    quoteChrome: opts.quoteChrome ?? {
      stroke: "rgba(0, 0, 0, 0)",
      strokeWidthPx: 0,
      radiusPx: 0,
      insetXPx: 0,
      insetYPx: 0,
    },
    hrBar: opts.hrBar ?? null,
    listSpacingPx: opts.listSpacingPx ?? 0,
    imgRadiusPx: opts.imgRadiusPx ?? 0,
    neutralStyle: opts.neutralStyle ?? false,
    cardStyle: opts.card ?? DEFAULT_CARD_STYLE,
    codeFont: opts.code?.font ?? ["DejaVu Sans Mono"],
    codeBlockColor: opts.code?.color ?? "#000000",
    codeBlockFill: opts.code?.fill ?? "rgba(0, 0, 0, 0)",
    codeChrome: opts.code?.chrome ?? {
      stroke: "rgba(0, 0, 0, 0)",
      strokeWidthPx: 0,
      radiusPx: 0,
      insetXPx: 0,
      insetYPx: 0,
    },
    hljsColors: opts.code?.hljsColors ?? { ...HLJS_COLORS },
    parseBlocks: opts.parseBlocks ?? null,
    filePath: opts.baseFile ?? null,
    mathDirectiveStateMap: opts.markdown
      ? extractMathDirectiveStateMap(opts.markdown)
      : [],
    mermaidDirectiveStateMap: opts.markdown
      ? extractDirectiveStateMap(opts.markdown, "mermaid")
      : [],
    smilesDirectiveStateMap: opts.markdown
      ? extractDirectiveStateMap(opts.markdown, "smiles")
      : [],
    vegaLiteDirectiveStateMap: opts.markdown
      ? extractDirectiveStateMap(opts.markdown, "vega-lite")
      : [],
  });
  assignHeadingLabels(tokens, ctx);
  preParseDetailsBodies(tokens, ctx);
  // Batch-render the document's math in ONE capture before the sequential
  // walk starts, so the walk's per-formula raster requests hit the warm
  // cache (Phase 2 of the raster path plan). Best-effort: a formula the
  // collector misses renders per-formula later.
  await warmMathRasterCache(collectMathRasterItems(tokens, ctx));
  await preRenderFootnotes(tokens, ctx);
  const body = await renderTokens(tokens, ctx);
  const parts: string[] = [];
  const meta: string[] = [];
  if (opts.title) meta.push(`title: ${stringLiteral(opts.title)}`);
  if (opts.author) meta.push(`author: ${stringLiteral(opts.author)}`);
  if (meta.length > 0) parts.push(`#set document(${meta.join(", ")})`);
  if (opts.preamble) parts.push(opts.preamble);
  if (opts.frontmatter && opts.includeFrontmatterCard !== false) {
    const card = renderFrontmatterCard(opts.frontmatter, opts.card);
    if (card) parts.push(card);
  }
  parts.push(body);
  const main = parts.join("\n\n");

  const assets: TypstAsset[] = [
    ...[...ctx.images.values()].map((img) => ({
      name: img.name,
      bytes: img.data,
    })),
    ...[...ctx.assets.entries()].map(([name, bytes]) => ({ name, bytes })),
  ];
  return { main, assets, warnings: ctx.warnings };
}

export type { TypstBuildContext };
