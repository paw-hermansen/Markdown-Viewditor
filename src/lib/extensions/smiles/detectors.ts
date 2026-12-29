import {
  fenceLinesByLanguage,
  registerFeatureDetectors,
} from "$lib/utils/markdown-levels";

registerFeatureDetectors({
  id: "smiles",
  label: "SMILES structures",
  // GitHub does not render SMILES fences, so the feature belongs to the
  // app-specific `advanced` level only (same placement as chemical-formulas).
  presets: { advanced: true },
  detect(tokens, env) {
    return fenceLinesByLanguage(tokens, ["smiles", "smi"], env);
  },
});
