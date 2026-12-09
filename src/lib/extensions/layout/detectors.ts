import { registerFeatureDetectors } from "$lib/utils/markdown-levels";

registerFeatureDetectors({
  id: "layout-blocks",
  label: "Layout blocks :::",
  // Not part of CommonMark or GFM, so flagged at the `basic`/`github` levels
  // and enabled in `advanced` (same placement as SMILES structures).
  presets: { advanced: true },
  detect(tokens) {
    const lines: number[] = [];
    for (const t of tokens) {
      if (t.type === "layout_open" && t.map) lines.push(t.map[0] + 1);
    }
    return lines;
  },
});
