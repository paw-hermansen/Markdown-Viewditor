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
import type { InvokeImpl } from "../assets";
import type { ResolvedImage } from "../images";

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
  /** Typst label per heading token (`Map` keys keep token identity). */
  headingLabels: Map<Token, string>;
  /** Heading slug → Typst label, for `#fragment` link targets. */
  knownSlugs: Map<string, string>;
  /** Footnote body markup by footnote ID (pre-rendered). */
  footnoteBodies: Map<string, string>;
  /** Footnote Typst label by footnote ID (`fn-…`). */
  footnoteLabels: Map<string, string>;
  /** Footnote IDs already emitted with their body (later refs reuse). */
  usedFootnotes: Set<string>;
}

export function createBuildContext(
  partial: Partial<TypstBuildContext> = {},
): TypstBuildContext {
  return {
    warnings: [],
    assets: new Map(),
    images: new Map(),
    imageCounter: { n: 0 },
    headingLabels: new Map(),
    knownSlugs: new Map(),
    footnoteBodies: new Map(),
    footnoteLabels: new Map(),
    usedFootnotes: new Set(),
    ...partial,
  };
}
