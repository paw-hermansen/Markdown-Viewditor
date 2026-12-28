import {
  fenceLinesByLanguage,
  registerFeatureDetectors,
} from "$lib/utils/markdown-levels";

registerFeatureDetectors({
  id: "vega-lite",
  label: "Vega-Lite charts",
  // GitHub does not render vega-lite fences, so the feature belongs to the
  // app-specific `advanced` level only (same placement as SMILES).
  presets: { advanced: true },
  detect(tokens, env) {
    return fenceLinesByLanguage(tokens, ["vega-lite", "vegalite"], env);
  },
});
