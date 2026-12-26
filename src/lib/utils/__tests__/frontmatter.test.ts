import { describe, it, expect, vi } from "vitest";

// renderMarkdown -> markdown-it's local-image plugin calls `convertFileSrc`
// from @tauri-apps/api/core (see markdown.test.ts).
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { frontmatterRegion, frontmatterYamlErrors } from "../frontmatter";
import { renderMarkdown } from "../markdown";

/**
 * The frontmatter accept/reject table, run against BOTH consumers of the
 * shared rule: `frontmatterRegion()` (editor zone/lint) and the markdown-it
 * frontmatter plugin (viewer). The two must never disagree.
 */
const TABLE: {
  name: string;
  src: string;
  frontmatter: boolean;
  yaml?: string;
}[] = [
  {
    name: "plain frontmatter",
    src: "---\ntitle: T\n---\n\nbody",
    frontmatter: true,
    yaml: "title: T",
  },
  {
    name: "blank lines before the opener",
    src: "\n  \n---\na: 1\n---\nbody",
    frontmatter: true,
    yaml: "a: 1",
  },
  {
    name: "text before the opener",
    src: "hello\n---\na: 1\n---\nbody",
    frontmatter: false,
  },
  {
    name: "indented opener",
    src: " ---\na: 1\n---\nbody",
    frontmatter: false,
  },
  {
    name: "four dashes are not a delimiter",
    src: "----\na: 1\n---\nbody",
    frontmatter: false,
  },
  {
    name: "no closer",
    src: "---\ntitle: T\n\nbody",
    frontmatter: false,
  },
  {
    name: "indented closer closes",
    src: "---\na: 1\n  ---\nbody",
    frontmatter: true,
    yaml: "a: 1",
  },
  {
    name: "empty body",
    src: "---\n---\nbody",
    frontmatter: true,
    yaml: "",
  },
  {
    name: "trailing space on the opener",
    src: "--- \na: 1\n---\nbody",
    frontmatter: true,
    yaml: "a: 1",
  },
  {
    name: "trailing space on the closer",
    src: "---\na: 1\n--- \nbody",
    frontmatter: true,
    yaml: "a: 1",
  },
  {
    name: "CRLF document",
    src: "---\r\ntitle: T\r\n---\r\nbody",
    frontmatter: true,
    yaml: "title: T",
  },
  {
    name: "body with blank lines",
    src: "---\na: 1\n\nb: 2\n---\nbody",
    frontmatter: true,
    yaml: "a: 1\n\nb: 2",
  },
];

describe("frontmatterRegion", () => {
  for (const c of TABLE) {
    it(c.name, () => {
      const region = frontmatterRegion(c.src);
      if (!c.frontmatter) {
        expect(region).toBeNull();
        return;
      }
      expect(region).not.toBeNull();
      expect(region!.yaml).toBe(c.yaml);
      expect(region!.bodyFirstLine).toBe(region!.firstLine + 1);
      expect(region!.bodyLastLine).toBe(region!.lastLine - 1);
    });
  }
});

describe("the markdown-it rule agrees with frontmatterRegion", () => {
  for (const c of TABLE) {
    it(c.name, async () => {
      const result = await renderMarkdown(c.src);
      if (!c.frontmatter) {
        expect(result.frontmatter).toBeNull();
        return;
      }
      // An empty body parses to nothing — the block is still consumed, which
      // is what the region test above pins. Non-empty bodies must parse.
      if (c.yaml && c.yaml.trim()) {
        expect(result.frontmatter).not.toBeNull();
      }
    });
  }
});

describe("frontmatterYamlErrors", () => {
  it("reports broken YAML at the offending document line", () => {
    const errors = frontmatterYamlErrors("---\nok: 1\nbad: [1, 2\n---\nbody");
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(2);
    expect(errors[0].message).toBeTruthy();
  });

  it("accepts valid YAML and reports nothing without frontmatter", () => {
    expect(frontmatterYamlErrors("---\na: 1\nb:\n  - x\n---\nbody")).toEqual(
      [],
    );
    expect(frontmatterYamlErrors("just text")).toEqual([]);
    expect(frontmatterYamlErrors("---\n---\nbody")).toEqual([]);
  });

  it("reports duplicate mapping keys", () => {
    const errors = frontmatterYamlErrors("---\na: 1\na: 2\n---\nbody");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].line).toBe(2);
  });
});
