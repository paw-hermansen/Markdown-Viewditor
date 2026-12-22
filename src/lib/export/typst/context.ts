/**
 * Build context for the Typst generator.
 *
 * Carries the state the token walk accumulates: warnings (surfaced through
 * `ExportResult.warnings`), image assets (virtual name → bytes, passed to
 * the Rust compile command as `files`), heading slug labels (for internal
 * `#fragment` links), and footnote bodies/labels (markdown-it-footnote
 * repeats the same footnote ID across references; Typst needs the body
 * once plus label references).
 */
import type Token from "markdown-it/lib/token.mjs";
import type { CellFallback } from "$lib/extensions/cell-fallback";
import type { InvokeImpl } from "../assets";
import type { ResolvedImage } from "../images";
import { HLJS_COLORS } from "../highlight";
import { DEFAULT_CARD_STYLE, type CardStyle } from "./card";
import type { BarPaint, BoxChrome } from "./theme";
import { mathTargetFontSizePx } from "./math";

/** One embedded math raster asset (the PNG bytes live in `assets`). */
export interface MathEmbedded {
  name: string;
  widthPx: number;
  heightPx: number;
}

export interface TypstBuildContext {
  /** Non-fatal export warnings (unresolvable images, degraded links, …). */
  warnings: string[];
  /** Virtual file name → bytes, compiled as assets by the Rust command. */
  assets: Map<string, Uint8Array>;
  /** `resolveImage` state (source URL → resolved package name + bytes). */
  images: Map<string, ResolvedImage>;
  imageCounter: { n: number };
  /** Tauri `invoke` for reading local images; absent in tests. */
  invokeImpl?: InvokeImpl;
  /** Markdown re-parser for html-block bodies (optional; tests supply one). */
  parseBlocks: ((markdown: string) => Token[]) | null;
  /** Typst label per heading token (`Map` keys keep token identity). */
  headingLabels: Map<Token, string>;
  /** Slug-dedup counts shared across the main doc and details bodies. */
  headingSlugCounts: Map<string, number>;
  /** `<details>` html_block token → re-parsed body tokens. */
  detailsBodies: Map<Token, Token[]>;
  /** Heading slug → Typst label, for `#fragment` link targets. */
  knownSlugs: Map<string, string>;
  /** Footnote body markup by footnote ID (pre-rendered). */
  footnoteBodies: Map<string, string>;
  /** Footnote Typst label by footnote ID (`fn-…`). */
  footnoteLabels: Map<string, string>;
  /** Footnote IDs already emitted with their body (later refs reuse). */
  usedFootnotes: Set<string>;
  /** Ink color for math rasters (theme text ink; `#000000` = neutral). */
  mathColor: string;
  /** KaTeX base size (px) matching the body text (raster targetFontSize). */
  mathTargetFontSizePx: number;
  /** Body text size (px) — the em base for table width estimates. */
  bodyTextSizePx: number;
  /** Raster cache key → embedded image, so repeated formulas share one image. */
  mathNames: Map<string, MathEmbedded>;
  /** Table rules + header shading (theme). */
  tableStroke: string;
  tableStrokeWidthPx: number;
  tableHeaderFill: string;
  /** Card chrome — frontmatter card AND details cards (theme). */
  cardStyle: CardStyle;
  /** `<mark>` ink/fill, the blockquote card and its left rule (theme). */
  markFill: string;
  markInk: string;
  quoteBarFill: string;
  quoteBarWidthPx: number;
  quoteCardFill: string;
  quoteChrome: BoxChrome;
  /** `hr` gradient divider bar (theme); null = plain rule. */
  hrBar: BarPaint | null;
  /** `li` margin-bottom → list item spacing (px; 0 = default). */
  listSpacingPx: number;
  /** `img` border-radius (px; 0 = square corners). */
  imgRadiusPx: number;
  /** Code block ink/fill (theme), per-token `.hljs-*` colors, and font. */
  codeFont: string[];
  codeBlockColor: string;
  codeBlockFill: string;
  hljsColors: Record<string, string>;
  /** Fenced-code pane chrome (theme `pre` border/radius/padding). */
  codeChrome: BoxChrome;
  /**
   * Neutral printer-friendly output (PDF output-style policy): diagrams
   * pin `theme=auto` → light — the ODT/DOCX neutral contract — instead
   * of following the viewer theme.
   */
  neutralStyle: boolean;
  /** HTML-comment directive state maps (line-indexed), pre-scanned. */
  mathDirectiveStateMap: Array<[number, Record<string, unknown>]>;
  mermaidDirectiveStateMap: Array<[number, Record<string, unknown>]>;
  smilesDirectiveStateMap: Array<[number, Record<string, unknown>]>;
  vegaLiteDirectiveStateMap: Array<[number, Record<string, unknown>]>;
  /** Document file path (Vega-Lite local image-href resolution). */
  filePath: string | null;
  /**
   * Scoped layout-cell overrides (plan §7.2/§7.5) set while rendering one
   * `|||` cell's inner tokens: the width every dimension helper clamps to
   * (instead of `TYPST_PAGE_CONTENT_WIDTH_PX`), and the cell's option
   * fallbacks (§6.3) — one `CellFallback` object, the same transport the
   * viewer reads off fence tokens. Written only through
   * {@link setCellFallback}.
   */
  cellContentWidthPx?: number | null;
  /** The enclosing layout cell's fallbacks (§6.3) — the one transport. */
  cell?: CellFallback;
  /**
   * @deprecated Scalar mirror of `cell.align` for `export/typst/math.ts`,
   * which reads these fields and is outside this phase's file set. Kept in
   * step by {@link setCellFallback}; delete together with math.ts's reads.
   */
  cellAlign?: "left" | "center" | "right" | null;
  /** @deprecated Scalar mirror of `cell.scale` — see {@link cellAlign}. */
  cellScale?: number;
  /** @deprecated Scalar mirror of `cell.overflow` — see {@link cellAlign}. */
  cellOverflow?: "fit" | "scroll" | null;
}

/**
 * Set (or clear) the enclosing layout cell's fallbacks on the context —
 * the one write path for {@link TypstBuildContext.cell}, keeping the
 * deprecated scalar mirrors (`cellAlign`/`cellScale`/`cellOverflow`) in
 * step for their one remaining reader (typst/math.ts).
 */
export function setCellFallback(
  ctx: TypstBuildContext,
  cell: CellFallback | null | undefined,
): void {
  ctx.cell = cell ?? undefined;
  ctx.cellAlign = cell?.align as "left" | "center" | "right" | null | undefined;
  ctx.cellScale = cell?.scale as number | undefined;
  ctx.cellOverflow = cell?.overflow as "fit" | "scroll" | null | undefined;
}

export function createBuildContext(
  partial: Partial<TypstBuildContext> = {},
): TypstBuildContext {
  return {
    warnings: [],
    assets: new Map(),
    images: new Map(),
    imageCounter: { n: 0 },
    parseBlocks: null,
    headingLabels: new Map(),
    headingSlugCounts: new Map(),
    detailsBodies: new Map(),
    knownSlugs: new Map(),
    footnoteBodies: new Map(),
    footnoteLabels: new Map(),
    usedFootnotes: new Set(),
    mathColor: "#000000",
    mathTargetFontSizePx: mathTargetFontSizePx(16),
    bodyTextSizePx: 16,
    mathNames: new Map(),
    tableStroke: "#808080",
    tableStrokeWidthPx: 1,
    tableHeaderFill: "rgba(0, 0, 0, 0)",
    cardStyle: DEFAULT_CARD_STYLE,
    markFill: "#ffff00",
    markInk: "#000000",
    quoteBarFill: "#808080",
    quoteBarWidthPx: 4,
    quoteCardFill: "rgba(0, 0, 0, 0)",
    quoteChrome: {
      stroke: "rgba(0, 0, 0, 0)",
      strokeWidthPx: 0,
      radiusPx: 0,
      insetXPx: 0,
      insetYPx: 0,
    },
    hrBar: null,
    listSpacingPx: 0,
    imgRadiusPx: 0,
    codeFont: ["DejaVu Sans Mono"],
    codeBlockColor: "#000000",
    codeBlockFill: "rgba(0, 0, 0, 0)",
    codeChrome: {
      stroke: "rgba(0, 0, 0, 0)",
      strokeWidthPx: 0,
      radiusPx: 0,
      insetXPx: 0,
      insetYPx: 0,
    },
    hljsColors: { ...HLJS_COLORS },
    neutralStyle: false,
    mathDirectiveStateMap: [],
    mermaidDirectiveStateMap: [],
    smilesDirectiveStateMap: [],
    vegaLiteDirectiveStateMap: [],
    filePath: null,
    ...partial,
  };
}
