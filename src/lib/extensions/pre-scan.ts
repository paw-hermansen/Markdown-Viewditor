/**
 * Regex patterns for pre-scanning markdown content to detect which extensions
 * are triggered. False positives are acceptable (the extension just loads and
 * finds nothing to render); false negatives are not.
 */
export const MATH_PATTERNS = [
  /\$\$/,
  /\$[^$\s]/,
  /\\\(/,
  /\\\[/,
  /\\begin\{/,
  /```math\b/,
];

export const MERMAID_PATTERNS = [
  /^ {0,3}(?:`{3,}|~{3,})[ \t]*mermaid(?=$|[ \t{])[^\r\n]*$/im,
];

// Reserved for the future ABC notation extension (see
// .opencode/plans/extension-system.md) — intentionally kept although no
// extension consumes it yet.
export const ABC_PATTERNS = [/```abc\b/];

export const SMILES_PATTERNS = [
  /^ {0,3}(?:`{3,}|~{3,})[ \t]*smiles(?=$|[ \t{])[^\r\n]*$/im,
  /^ {0,3}(?:`{3,}|~{3,})[ \t]*smi(?=$|[ \t{])[^\r\n]*$/im,
];

export const VEGA_LITE_PATTERNS = [
  /^ {0,3}(?:`{3,}|~{3,})[ \t]*vega-lite(?=$|[ \t{])[^\r\n]*$/im,
  /^ {0,3}(?:`{3,}|~{3,})[ \t]*vegalite(?=$|[ \t{])[^\r\n]*$/im,
];

export const LAYOUT_PATTERNS = [
  /^ {0,3}:::(?=$|[ \t{])[^\r\n]*$/m,
  /<!--\s*layout\s*:/i,
];
