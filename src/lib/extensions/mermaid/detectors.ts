import {
  fenceLinesByLanguage,
  registerFeatureDetectors,
} from "$lib/utils/markdown-levels";

registerFeatureDetectors({
  id: "mermaid",
  label: "Mermaid diagrams",
  presets: { github: true, advanced: true },
  detect(tokens, env) {
    return fenceLinesByLanguage(tokens, ["mermaid"], env);
  },
});
