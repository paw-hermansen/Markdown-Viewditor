/**
 * Editor extensions for YAML frontmatter: a zone tint on the frontmatter
 * block (delimiters included) and a YAML lint diagnostic at the offending
 * line. Both read the shared `frontmatterRegion()` helper, so editor, viewer
 * and lint agree on what frontmatter is.
 *
 * Deliberately no editor-side *highlighting* here — that is future
 * editor-polish work (Lezer YAML + codeLanguages fences), and the zone plus
 * lint already fix the real failure mode: invalid YAML silently corrupting
 * the frontmatter/skill card and the derived document title.
 */
import { RangeSetBuilder } from "@codemirror/state";
import { linter, type Diagnostic } from "@codemirror/lint";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

import { frontmatterRegion, frontmatterYamlErrors } from "./frontmatter";

function zoneDecorations(view: EditorView): DecorationSet {
  const region = frontmatterRegion(view.state.doc.toString());
  if (!region) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  for (let n = region.firstLine; n <= region.lastLine; n++) {
    const line = view.state.doc.line(n + 1);
    builder.add(
      line.from,
      line.from,
      Decoration.line({
        class: "mv-frontmatter-zone",
      }),
    );
  }
  return builder.finish();
}

/** Tints the frontmatter block while it is a block (recomputed on edits). */
export const frontmatterZone = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = zoneDecorations(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged) this.decorations = zoneDecorations(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/**
 * YAML diagnostics for the frontmatter block — empty when the frontmatter is
 * absent, empty-bodied or valid. Positions are clamped to the document so a
 * parser error at end-of-body stays on a real line.
 */
export function frontmatterYamlLinterSource(
  view: EditorView,
): readonly Diagnostic[] {
  const doc = view.state.doc;
  return frontmatterYamlErrors(doc.toString()).map((error): Diagnostic => {
    const line = doc.line(Math.min(Math.max(error.line + 1, 1), doc.lines));
    const from = Math.min(line.from + Math.max(error.column, 0), line.to);
    return {
      from,
      to: line.to > from ? line.to : from,
      severity: "error",
      message: `Frontmatter: ${error.message}`,
    };
  });
}

/** The `@codemirror/lint` extension driving `frontmatterYamlLinterSource`. */
export const frontmatterYamlLinter = linter(frontmatterYamlLinterSource);
