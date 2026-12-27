/**
 * Lean 4 pretty-symbol mappings.
 *
 * Source: the Lean 4 VS Code extension's `abbreviations.json` (the
 * community-canonical `\<abbrev>` → symbol table; hovering a symbol in that
 * editor shows the same names). The name→symbol subset transcribed here is
 * the *display* direction — what the symbols read as, not how to type them.
 * Checked 2026-12-26.
 *
 * Deliberately excluded (documented in `apply.ts`): `=>` → `↦` (mandatory in
 * `match`/`case` arms), `fun` → `λ` (Mathlib disallows `λ`), and subscript
 * sugar (`x1` → `x₁`, too risky inside identifiers).
 */

/** Identifier → symbol, applied in `hljs-type` / `hljs-keyword` spans. */
export const LEAN4_NAMES: Record<string, string> = {
  Nat: "ℕ",
  Int: "ℤ",
  Rat: "ℚ",
  Real: "ℝ",
  Complex: "ℂ",
  And: "∧",
  Or: "∨",
  Not: "¬",
  Iff: "↔",
};

/**
 * Operator → symbol. Applied in `hljs-operator` spans *and* unstyled code
 * runs: the Lean 4 grammar classifies `->` but leaves the ASCII comparisons
 * (`<=`, `>=`, `!=`) unstyled, and the comment/string protection below makes
 * unstyled code runs safe to reach.
 */
export const LEAN4_OPERATORS: Record<string, string> = {
  "->": "→",
  "<=": "≤",
  ">=": "≥",
  "!=": "≠",
};
