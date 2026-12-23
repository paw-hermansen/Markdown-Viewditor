import {
  fenceLinesByLanguage,
  registerFeatureDetectors,
} from "$lib/utils/markdown-levels";

registerFeatureDetectors({
  id: "mermaid",
  label: "Mermaid diagrams",
  presets: { github: true, advanced: true },
  detect(tokens) {
    return fenceLinesByLanguage(tokens, ["mermaid"]);
  },
});
