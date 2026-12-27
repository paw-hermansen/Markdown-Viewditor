/**
 * Every glyph the app injects into generated markup/documents.
 *
 * This manifest drives the bundled `Viewditor Symbols` subset font
 * (`scripts/build-symbol-font.py`), the Typst font resolver
 * (`src-tauri/src/commands/typst/fonts.rs`) and the coverage tests. Keep the
 * two `APP_SYMBOL_GLYPHS` lists in sync — the Rust test
 * `symbol_glyph_manifest_matches_ts` reads this file and fails on drift.
 */
import { LEAN4_NAMES, LEAN4_OPERATORS } from "$lib/highlight/pretty/lean4";

/** Family name of the bundled subset font. */
export const SYMBOL_FONT_FAMILY = "Viewditor Symbols";

/** Lean 4 pretty-symbol display set (names + operators tables). */
export const LEAN4_PRETTY_SYMBOL_GLYPHS: string[] = [
  ...new Set([
    ...Object.values(LEAN4_NAMES),
    ...Object.values(LEAN4_OPERATORS),
  ]),
];

/** Task-list checkboxes (`markdown-it-task-lists` glyph prefixes). */
export const TASK_CHECKBOX_GLYPHS = ["☐", "☑"] as const;

/** `<details>` disclosure markers (▼ open in Typst; ▶ closed in HTML). */
export const DETAILS_MARKER_GLYPHS = ["▼", "▶"] as const;

/** Default Typst list markers. */
export const TYPST_LIST_MARKER_GLYPHS = ["•", "‣", "–"] as const;

/** DOCX/ODT bullet-glyph cycle (DOCX uses the first three levels). */
export const BULLET_GLYPHS = ["•", "◦", "▪", "▫", "■", "○", "◘", "◙"] as const;

/** Existing custom-theme fixture marker (`❄`, Winter's snowflake). */
export const THEME_FIXTURE_GLYPHS = ["❄"] as const;

/**
 * Unique glyph list the bundled subset font must cover. Literal on purpose:
 * the Python font builder and the Rust drift test parse this array directly.
 */
export const APP_SYMBOL_GLYPHS: string[] = [
  "ℕ",
  "ℤ",
  "ℚ",
  "ℝ",
  "ℂ",
  "∧",
  "∨",
  "¬",
  "↔",
  "→",
  "≤",
  "≥",
  "≠",
  "☐",
  "☑",
  "▼",
  "▶",
  "•",
  "‣",
  "–",
  "◦",
  "▪",
  "▫",
  "■",
  "○",
  "◘",
  "◙",
  "❄",
];
