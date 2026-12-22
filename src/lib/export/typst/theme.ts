/**
 * Theme sampling + Typst preamble — the barrel of three concerns, split
 * out of this module along its documented seams:
 *
 * - `css-gradients.ts` — the CSS `linear-gradient(…)` parser behind the
 *   Winter-style heading/hr shimmer bars (`parseLinearGradient`).
 * - `theme-sample.ts` — DOM theme sampling (`sampleTheme` /
 *   `sampleNeutralTheme`): a hidden probe with a minimal template of every
 *   styled element is mounted inside `#viewer-content`, sampled in one
 *   pass, and removed. "Printer Friendly" needs no special case — it is a
 *   regular viewer theme, so the probe resolves it like any other.
 * - `preamble.ts` — `buildPreamble`, the Typst `#set`/`#show` codegen
 *   (page setup with the theme background full-bleed, text/link/heading/
 *   code/quote/hr colors). Rules for transparent or untranslatable colors
 *   are omitted (a wrong color is worse than the default). Font selection
 *   is deliberately not emitted here — bundled-font choice is plan §12.1.
 *
 * Every name keeps importing from here; the re-exports below are the
 * module's full public surface.
 */
export { parseLinearGradient } from "./css-gradients";
export type { BarPaint, BoxChrome, ThemeSample } from "./theme-sample";
export {
  DEFAULT_THEME,
  markerFromContent,
  sampleNeutralTheme,
  sampleTheme,
} from "./theme-sample";
export type { PreambleOptions } from "./preamble";
export {
  barStrokeTypst,
  buildPreamble,
  chromeArgs,
  fontNames,
} from "./preamble";
