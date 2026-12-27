// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import {
  frontmatterYamlLinterSource,
  frontmatterZone,
} from "$lib/utils/editor-frontmatter";

function viewOf(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions: [frontmatterZone] }),
  });
}

describe("editor frontmatter zone and lint", () => {
  it("tints every frontmatter line, delimiters included", () => {
    const view = viewOf("---\ntitle: T\n---\nbody");
    const plugin = view.plugin(frontmatterZone);
    expect(plugin).toBeDefined();
    // three decorated lines: opener, body, closer
    expect(plugin!.decorations.size).toBe(3);
    view.destroy();
  });

  it("tints nothing without frontmatter", () => {
    const view = viewOf("just a --- rule\n\n---\nbody");
    expect(view.plugin(frontmatterZone)!.decorations.size).toBe(0);
    view.destroy();
  });

  it("puts the diagnostic on the offending frontmatter line", () => {
    const view = viewOf("---\nok: 1\nbad: [1, 2\n---\nbody");
    const diagnostics = frontmatterYamlLinterSource(view);
    expect(diagnostics).toHaveLength(1);
    // line 3 of the document (`bad: [1, 2`), 1-based in the editor
    const line = view.state.doc.line(3);
    expect(diagnostics[0].from).toBeGreaterThanOrEqual(line.from);
    expect(diagnostics[0].from).toBeLessThanOrEqual(line.to);
    expect(diagnostics[0].severity).toBe("error");
    expect(diagnostics[0].message).toContain("Frontmatter:");
    view.destroy();
  });

  it("clears the diagnostic once the YAML is valid again", () => {
    const view = viewOf("---\nok: 1\nbad: [1, 2\n---\nbody");
    expect(frontmatterYamlLinterSource(view)).toHaveLength(1);
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: "---\nok: 1\n---\nbody",
      },
    });
    expect(frontmatterYamlLinterSource(view)).toEqual([]);
    view.destroy();
  });
});
