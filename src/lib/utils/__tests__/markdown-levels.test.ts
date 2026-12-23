import { describe, it, expect, vi } from "vitest";

// markdown.ts imports `convertFileSrc` from @tauri-apps/api/core, which needs
// a browser environment. Mock it deterministically (same pattern as
// markdown.test.ts).
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { analyzeContent } from "../markdown";
import {
  listFeatureToggles,
  presetFor,
  registerFeatureDetectors,
  unregisterFeatureDetector,
  onDetectorsChanged,
  analyzeTokens,
  findViolations,
  requiredPreset,
  compareFeatureToggles,
  violationMessage,
  presetForEnabled,
  fenceLinesByLanguage,
  inlineChildren,
  type FeatureDetector,
} from "../markdown-levels";

describe("markdown-levels registry & presets", () => {
  it("registers the 16 toggles from plans 1, 2, mhchem, highlight, extension-settings, layout, mermaid, SMILES, and Vega-Lite", () => {
    const ids = listFeatureToggles().map((t) => t.id);
    expect(ids).toEqual([
      "tables",
      "strikethrough",
      "task-lists",
      "autolinks",
      "footnotes",
      "raw-html",
      "frontmatter",
      "highlight",
      "extension-settings",
      "math-dollar",
      "math-latex",
      "chemical-formulas",
      "layout-blocks",
      "mermaid",
      "smiles",
      "vega-lite",
    ]);
  });

  it("basic preset enables no toggles", () => {
    expect(presetFor("basic")).toEqual([]);
  });

  it("github preset enables toggles #1-6, math-dollar, and mermaid (not frontmatter, not math-latex)", () => {
    expect(presetFor("github").sort()).toEqual(
      [
        "tables",
        "strikethrough",
        "task-lists",
        "autolinks",
        "footnotes",
        "raw-html",
        "math-dollar",
        "mermaid",
      ].sort(),
    );
  });

  it("advanced preset enables all 16 toggles", () => {
    expect(presetFor("advanced").sort()).toEqual(
      [
        "tables",
        "strikethrough",
        "task-lists",
        "autolinks",
        "footnotes",
        "raw-html",
        "frontmatter",
        "math-dollar",
        "math-latex",
        "chemical-formulas",
        "highlight",
        "extension-settings",
        "layout-blocks",
        "mermaid",
        "smiles",
        "vega-lite",
      ].sort(),
    );
  });

  it("extends presets when a new detector is registered (Plan 2 mechanism)", () => {
    const beforeGithub = presetFor("github").length;
    const beforeAdvanced = presetFor("advanced").length;
    const fakeDetector: FeatureDetector = {
      id: "fake-math",
      label: "Fake Math",
      presets: { github: true, advanced: true },
      detect: () => [7],
    };
    registerFeatureDetectors(fakeDetector);
    try {
      expect(presetFor("github").length).toBe(beforeGithub + 1);
      expect(presetFor("github")).toContain("fake-math");
      expect(presetFor("advanced").length).toBe(beforeAdvanced + 1);
    } finally {
      unregisterFeatureDetector("fake-math");
    }
  });

  it("requiredPreset returns github for GFM toggles", () => {
    const t = listFeatureToggles().find((x) => x.id === "tables")!;
    expect(requiredPreset(t)).toBe("github");
  });

  it("requiredPreset returns advanced for frontmatter", () => {
    const t = listFeatureToggles().find((x) => x.id === "frontmatter")!;
    expect(requiredPreset(t)).toBe("advanced");
  });
});

describe("onDetectorsChanged", () => {
  const fake = (id: string): FeatureDetector => ({
    id,
    label: `Fake ${id}`,
    presets: { github: true, advanced: true },
    detect: () => [],
  });

  it("fires on register and unregister, once per registry change", () => {
    let events = 0;
    const unsub = onDetectorsChanged(() => events++);
    try {
      registerFeatureDetectors(fake("fake-a"), fake("fake-b"));
      expect(events).toBe(1);
      // Idempotent re-registration: no change, no notification.
      registerFeatureDetectors(fake("fake-a"));
      expect(events).toBe(1);
      unregisterFeatureDetector("fake-a");
      expect(events).toBe(2);
    } finally {
      unsub();
      unregisterFeatureDetector("fake-a");
      unregisterFeatureDetector("fake-b");
    }
  });

  it("stops notifying after unsubscribe", () => {
    let events = 0;
    const unsub = onDetectorsChanged(() => events++);
    try {
      registerFeatureDetectors(fake("fake-c"));
      expect(events).toBe(1);
      unsub();
      registerFeatureDetectors(fake("fake-d"));
      expect(events).toBe(1);
    } finally {
      unregisterFeatureDetector("fake-c");
      unregisterFeatureDetector("fake-d");
    }
  });
});

describe("compareFeatureToggles", () => {
  const t = (
    id: string,
    label: string,
    presets: { github?: boolean; advanced: boolean },
  ) => ({ id, label, presets });

  it("groups by required preset: github before advanced before custom-only", () => {
    const list = [
      t("z-adv", "Zeta", { advanced: true }),
      t("a-custom", "Alpha", { advanced: false }),
      t("m-gh", "Mike", { github: true, advanced: true }),
    ];
    const sorted = [...list].sort(compareFeatureToggles).map((x) => x.id);
    expect(sorted).toEqual(["m-gh", "z-adv", "a-custom"]);
  });

  it("sorts alphabetically within a group, case-insensitive", () => {
    const list = [
      t("c", "tables", { github: true, advanced: true }),
      t("a", "Bare-URL autolinks", { github: true, advanced: true }),
      t("b", "Raw HTML", { github: true, advanced: true }),
    ];
    const sorted = [...list].sort(compareFeatureToggles).map((x) => x.id);
    expect(sorted).toEqual(["a", "b", "c"]);
  });

  it("orders the real registry: github group first, each alphabetical by label", () => {
    const ids = [...listFeatureToggles()]
      .sort(compareFeatureToggles)
      .map((x) => x.id);
    expect(ids).toEqual([
      // github preset group, alphabetical
      "autolinks",
      "footnotes",
      "math-dollar",
      "mermaid",
      "raw-html",
      "strikethrough",
      "tables",
      "task-lists",
      // advanced-only group, alphabetical
      "chemical-formulas",
      "extension-settings",
      "highlight",
      "layout-blocks",
      "math-latex",
      "smiles",
      "vega-lite",
      "frontmatter",
    ]);
  });
});

describe("presetForEnabled", () => {
  it("returns 'basic' for an empty feature set", () => {
    expect(presetForEnabled([])).toBe("basic");
  });

  it("returns 'github' for the github preset's exact feature set", () => {
    expect(presetForEnabled(presetFor("github"))).toBe("github");
  });

  it("returns 'advanced' for the advanced preset's exact feature set", () => {
    expect(presetForEnabled(presetFor("advanced"))).toBe("advanced");
  });

  it("returns 'custom' for a partial feature set", () => {
    expect(presetForEnabled(["tables", "strikethrough"])).toBe("custom");
  });

  it("returns 'custom' for a superset with extras", () => {
    const extra = [...presetFor("github"), "nonexistent"];
    expect(presetForEnabled(extra)).toBe("custom");
  });
});

describe("markdown-levels detection", () => {
  it("detects a table", async () => {
    const used = await analyzeContent("| a | b |\n|---|---|\n| 1 | 2 |");
    const t = used.find((u) => u.id === "tables");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("detects strikethrough", async () => {
    const used = await analyzeContent("a ~~strike~~ b");
    const t = used.find((u) => u.id === "strikethrough");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("detects task lists", async () => {
    const used = await analyzeContent("- [ ] todo\n- [x] done");
    const t = used.find((u) => u.id === "task-lists");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1, 2]);
  });

  it("does NOT flag task lists as raw HTML (plugin-injected checkbox)", async () => {
    // markdown-it-task-lists injects a <input class="task-list-item-checkbox">
    // as an html_inline token; the raw-html detector must skip it so a task
    // list only warns as a task list, not as raw HTML.
    const used = await analyzeContent("- [ ] todo\n- [x] done");
    expect(used.find((u) => u.id === "raw-html")).toBeUndefined();
  });

  it("detects bare-URL autolinks", async () => {
    const used = await analyzeContent("see https://example.com here");
    const t = used.find((u) => u.id === "autolinks");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("does NOT trigger autolinks for CommonMark <https://...> autolinks", async () => {
    const used = await analyzeContent("see <https://example.com> here");
    expect(used.find((u) => u.id === "autolinks")).toBeUndefined();
  });

  it("detects footnotes", async () => {
    const used = await analyzeContent("Body with ref[^1].\n\n[^1]: the note");
    const t = used.find((u) => u.id === "footnotes");
    expect(t).toBeDefined();
    expect(t!.lines).toContain(1);
  });

  it("does not detect an orphan footnote definition (no matching reference)", async () => {
    // The footnote plugin only emits footnote_ref / footnote_block_open when a
    // matching inline reference exists, so a lone definition is not flagged.
    const used = await analyzeContent("[^1]: orphan definition");
    expect(used.find((u) => u.id === "footnotes")).toBeUndefined();
  });

  it("detects raw inline HTML", async () => {
    const used = await analyzeContent("an <b>inline html</b> tag");
    const t = used.find((u) => u.id === "raw-html");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("detects raw block HTML", async () => {
    const used = await analyzeContent(
      "Para.\n\n<div>\n  <span>x</span>\n</div>\n\nAfter.",
    );
    const t = used.find((u) => u.id === "raw-html");
    expect(t).toBeDefined();
    expect(t!.lines).toContain(3);
  });

  it("detects YAML frontmatter", async () => {
    const used = await analyzeContent(
      "---\nname: skill\ndescription: A skill.\n---\n\n# Body",
    );
    const t = used.find((u) => u.id === "frontmatter");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("detects highlight ==text==", async () => {
    const used = await analyzeContent("this is ==highlighted== text");
    const t = used.find((u) => u.id === "highlight");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("returns no features for a plain CommonMark document", async () => {
    const used = await analyzeContent(
      "# Title\n\nA paragraph with **bold** and *italic*.\n\n- one\n- two\n\n> quote\n\n```js\nx\n```",
    );
    expect(used).toEqual([]);
  });

  it("line numbers come from the enclosing block for inline features", async () => {
    // Strikethrough on line 5 of a 5-line doc (single-line paragraph).
    const used = await analyzeContent(
      "Para one.\n\nPara two.\n\nA ~~strike~~ here.",
    );
    const t = used.find((u) => u.id === "strikethrough");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([5]);
  });

  it("line numbers track the exact line within multi-line paragraphs", async () => {
    // Strikethrough on line 6 of a 7-line doc (paragraph spans lines 5-7).
    const used = await analyzeContent(
      "Para one.\n\nPara two.\n\nLine one.\nLine ~~two~~ here.\nLine three.",
    );
    const t = used.find((u) => u.id === "strikethrough");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([6]);
  });

  it("line numbers track highlight on the exact line", async () => {
    const used = await analyzeContent(
      "Line one.\nLine ==two== here.\nLine three.",
    );
    const t = used.find((u) => u.id === "highlight");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([2]);
  });

  it("returns all occurrence lines (no cap in the data model)", async () => {
    // 6 tables across 6 lines — all 6 should be recorded. The display cap
    // (MAX_DISPLAY_LINES) is applied only in the status-bar popup, not here.
    const src = Array.from(
      { length: 6 },
      (_, i) => `| a${i} | b${i} |\n|---|---|\n| 1 | 2 |`,
    ).join("\n\n");
    const used = await analyzeContent(src);
    const t = used.find((u) => u.id === "tables");
    expect(t).toBeDefined();
    expect(t!.lines.length).toBe(6);
  });

  it("detects extension settings via directive", async () => {
    const used = await analyzeContent("<!-- math: leqno -->\n\n$$x^2$$");
    const t = used.find((u) => u.id === "extension-settings");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("detects extension settings via fence attributes", async () => {
    const used = await analyzeContent("```math {leqno}\nx^2\n```");
    const t = used.find((u) => u.id === "extension-settings");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("does NOT detect default-only directives", async () => {
    const used = await analyzeContent("<!-- math: !leqno -->\n\n$$x^2$$");
    expect(used.find((u) => u.id === "extension-settings")).toBeUndefined();
  });

  it("does NOT detect a non-boolean !key reset as a setting", async () => {
    const used = await analyzeContent("<!-- math: !fontsize -->\n\n$$x^2$$");
    expect(used.find((u) => u.id === "extension-settings")).toBeUndefined();
  });

  it("does NOT detect math without settings", async () => {
    const used = await analyzeContent("$$x^2$$");
    expect(used.find((u) => u.id === "extension-settings")).toBeUndefined();
  });

  it("detects SMILES structures", async () => {
    const used = await analyzeContent("```smiles\nCCO\n```");
    const t = used.find((u) => u.id === "smiles");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([1]);
  });

  it("detects ```smi fences as SMILES structures", async () => {
    const used = await analyzeContent("text\n\n```smi\nCCO\n```");
    const t = used.find((u) => u.id === "smiles");
    expect(t).toBeDefined();
    expect(t!.lines).toEqual([3]);
  });

  it("detects SMILES extension settings via fence attributes", async () => {
    const used = await analyzeContent("```smiles {scale=1.5}\nCCO\n```");
    expect(used.find((u) => u.id === "smiles")).toBeDefined();
    const settings = used.find((u) => u.id === "extension-settings");
    expect(settings).toBeDefined();
    expect(settings!.lines).toEqual([1]);
  });

  it("detects extension settings on the ```smi fence alias too", async () => {
    // ```smi is an alias of ```smiles and carries the same schema; the
    // settings check must not silently skip it.
    const used = await analyzeContent("```smi {scale=1.5}\nCCO\n```");
    const settings = used.find((u) => u.id === "extension-settings");
    expect(settings).toBeDefined();
    expect(settings!.lines).toEqual([1]);
  });

  it("does NOT detect extension settings on a bare ```smi fence", async () => {
    const used = await analyzeContent("```smi\nCCO\n```");
    expect(used.find((u) => u.id === "extension-settings")).toBeUndefined();
  });
});

describe("findViolations", () => {
  it("flags used features not in enabledFeatures", () => {
    const used = [
      {
        id: "tables",
        label: "Tables",
        presets: { github: true, advanced: true },
        lines: [1],
      },
      {
        id: "strikethrough",
        label: "Strikethrough",
        presets: { github: true, advanced: true },
        lines: [2],
      },
    ];
    const v = findViolations(used, ["tables"]);
    expect(v.map((x) => x.id)).toEqual(["strikethrough"]);
  });

  it("returns empty when everything is enabled", () => {
    const used = [
      {
        id: "tables",
        label: "Tables",
        presets: { github: true, advanced: true },
        lines: [1],
      },
    ];
    expect(findViolations(used, ["tables"])).toEqual([]);
  });
});

describe("violationMessage", () => {
  it("names the required preset when above a preset level", () => {
    const t = listFeatureToggles().find((x) => x.id === "raw-html")!;
    const msg = violationMessage({ ...t, lines: [3] }, "basic");
    expect(msg).toBe("Raw HTML is above the 'basic' level (requires: github)");
  });

  it("suggests preset or individual toggle when current level is custom", () => {
    const t = listFeatureToggles().find((x) => x.id === "raw-html")!;
    const msg = violationMessage({ ...t, lines: [3] }, "custom");
    expect(msg).toBe(
      "Raw HTML needs the 'github' preset (or enable it individually in custom mode)",
    );
  });

  it("says 'disabled (custom level)' when no preset enables the feature", () => {
    const fake: FeatureDetector = {
      id: "custom-only",
      label: "Custom Only",
      presets: { advanced: false },
      detect: () => [],
    };
    const msg = violationMessage({ ...fake, lines: [1] }, "custom");
    expect(msg).toBe("Custom Only is disabled (custom level)");
  });
});

describe("analyzeTokens (pure unit)", () => {
  it("returns empty array for an empty token stream", () => {
    expect(analyzeTokens([], {})).toEqual([]);
  });
});

describe("detector walk helpers", () => {
  type Tok = Parameters<typeof fenceLinesByLanguage>[0][number];
  const fence = (info: string, startLine: number): Tok =>
    ({
      type: "fence",
      info,
      content: "body",
      map: [startLine - 1, startLine + 1],
    }) as unknown as Tok;

  it("fenceLinesByLanguage matches the info-string language (first word, case-insensitive)", () => {
    const tokens = [
      fence("mermaid", 1),
      fence("MERMAID {align=left}", 5),
      fence("js", 9),
      fence("smi", 13),
    ];
    expect(fenceLinesByLanguage(tokens, ["mermaid"])).toEqual([1, 5]);
    expect(fenceLinesByLanguage(tokens, ["smiles", "smi"])).toEqual([13]);
    expect(fenceLinesByLanguage(tokens, ["vega-lite"])).toEqual([]);
  });

  it("inlineChildren attributes children to their precise line in multi-line paragraphs", () => {
    const tokens = [
      {
        type: "inline",
        map: [0, 2],
        children: [
          { type: "text", content: "a" },
          { type: "softbreak" },
          { type: "text", content: "b" },
          { type: "hardbreak" },
          { type: "text", content: "c" },
        ],
      },
    ] as unknown as Tok[];
    expect([...inlineChildren(tokens)].map(({ line }) => line)).toEqual([
      1, 2, 3,
    ]);
  });
});
