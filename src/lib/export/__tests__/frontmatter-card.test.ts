import { describe, it, expect } from "vitest";
import { deriveTitle } from "../frontmatter-card";

describe("deriveTitle", () => {
  it("strips the .md extension from the file-name fallback", () => {
    expect(deriveTitle(null, "Rendering-All.md")).toBe("Rendering-All");
  });

  it("strips only the last extension", () => {
    expect(deriveTitle(null, "notes.v2.md")).toBe("notes.v2");
  });

  it("keeps a file name without an extension unchanged", () => {
    expect(deriveTitle(null, "README")).toBe("README");
  });

  it("strips any extension, not just markdown ones", () => {
    expect(deriveTitle(null, "report.pdf.md")).toBe("report.pdf");
  });

  it("strips only the extension — the name is not parsed as a path", () => {
    // Callers pass base names (getFileName output); directory handling
    // lives in path.ts's fileStem (save-name suggestions).
    expect(deriveTitle(null, "docs/Rendering-All.md")).toBe(
      "docs/Rendering-All",
    );
  });

  it("falls back to Untitled when the file name is empty", () => {
    expect(deriveTitle(null, "")).toBe("Untitled");
    expect(deriveTitle(null, null as unknown as string)).toBe("Untitled");
  });

  it("prefers frontmatter name over title over file name", () => {
    expect(
      deriveTitle({ name: "Skill Name", title: "Doc Title" }, "file.md"),
    ).toBe("Skill Name");
    expect(deriveTitle({ title: "Doc Title" }, "file.md")).toBe("Doc Title");
  });

  it("uses frontmatter values verbatim — no extension stripping", () => {
    // Explicit user content: `title: "Release v1.md"` is a title, not a file
    // name, so it stays as written.
    expect(deriveTitle({ title: "Release v1.md" }, "other.md")).toBe(
      "Release v1.md",
    );
    expect(deriveTitle({ name: "my.skill.md" }, "other.md")).toBe(
      "my.skill.md",
    );
  });
});
