import { describe, it, expect, beforeEach } from "vitest";
import {
  editorState,
  updateContent,
  updateCursorPosition,
  updateWordCount,
  markSaved,
  hasUnsavedChanges,
} from "../editor.svelte";

describe("editor store", () => {
  beforeEach(() => {
    // Test-local reset: the store's resetEditor was removed as dead code.
    updateContent("");
    markSaved();
  });

  describe("updateWordCount", () => {
    it("should count words correctly", () => {
      updateWordCount("Hello World");
      expect(editorState.wordCount).toBe(2);
    });

    it("should handle empty string", () => {
      updateWordCount("");
      expect(editorState.wordCount).toBe(0);
    });

    it("should handle whitespace-only string", () => {
      updateWordCount("   ");
      expect(editorState.wordCount).toBe(0);
    });

    it("should count multiple words", () => {
      updateWordCount("one two three four five");
      expect(editorState.wordCount).toBe(5);
    });

    it("should handle multiple spaces between words", () => {
      updateWordCount("hello   world");
      expect(editorState.wordCount).toBe(2);
    });

    it("should handle newlines", () => {
      updateWordCount("line one\nline two");
      expect(editorState.wordCount).toBe(4);
    });
  });

  describe("updateContent", () => {
    it("should update content in state", () => {
      updateContent("# New Content");
      expect(editorState.content).toBe("# New Content");
    });

    it("should update word count", () => {
      updateContent("Hello World");
      expect(editorState.wordCount).toBe(2);
    });

    it("should mark as modified when content differs from saved", () => {
      markSaved();
      updateContent("changed content");
      expect(hasUnsavedChanges()).toBe(true);
    });

    it("should not be modified when content matches saved", () => {
      updateContent("same content");
      markSaved();
      updateContent("same content");
      expect(hasUnsavedChanges()).toBe(false);
    });
  });

  describe("updateCursorPosition", () => {
    it("should update cursor line and column", () => {
      updateCursorPosition(5, 12);
      expect(editorState.cursorLine).toBe(5);
      expect(editorState.cursorCol).toBe(12);
    });

    it("should handle position 1,1", () => {
      updateCursorPosition(1, 1);
      expect(editorState.cursorLine).toBe(1);
      expect(editorState.cursorCol).toBe(1);
    });
  });

  describe("markSaved", () => {
    it("should set isModified to false", () => {
      updateContent("changed");
      expect(hasUnsavedChanges()).toBe(true);
      markSaved();
      expect(hasUnsavedChanges()).toBe(false);
    });

    it("should save current content as baseline", () => {
      updateContent("saved content");
      markSaved();
      expect(hasUnsavedChanges()).toBe(false);
    });
  });

  describe("hasUnsavedChanges", () => {
    it("should return false for initial state", () => {
      expect(hasUnsavedChanges()).toBe(false);
    });

    it("should return true after content change", () => {
      markSaved();
      updateContent("new content");
      expect(hasUnsavedChanges()).toBe(true);
    });

    it("should return false after marking saved", () => {
      updateContent("content");
      markSaved();
      expect(hasUnsavedChanges()).toBe(false);
    });

    it("should return true when changing back to different content", () => {
      updateContent("original");
      markSaved();
      updateContent("changed");
      updateContent("original");
      expect(hasUnsavedChanges()).toBe(false);
    });
  });

  describe("updateWordCount counting rules", () => {
    // The counting rules are `content.trim().split(/\s+/)` (with the empty
    // special case) — including JavaScript's full `\s` class. Compare the
    // optimized scan against that reference rather than hand-picked numbers.
    const referenceCount = (content: string): number => {
      const trimmed = content.trim();
      return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
    };

    it.each([
      ["", "empty"],
      ["   ", "spaces only"],
      ["\n\t\r\n", "newlines and tabs only"],
      ["hello", "single word"],
      ["  padded  word  ", "padded words"],
      ["line one\nline two", "newlines"],
      ["a\u00a0b", "non-breaking space is whitespace"],
      ["a\u200bb", "zero-width space is not whitespace"],
      ["\ufeffx", "BOM is whitespace"],
      ["\u3000x\u202f y\u3000", "ideographic and narrow spaces"],
      ["\u2028x\u2029y", "unicode line separators"],
      ["one  \t two\n\n three", "mixed runs"],
    ])("counts %j (%s) like the reference", (content) => {
      updateWordCount(content);
      expect(editorState.wordCount).toBe(referenceCount(content));
    });
  });

  describe("dirty tracking", () => {
    it("tracks content written outside updateContent", () => {
      markSaved();
      editorState.content = "typed directly";
      expect(hasUnsavedChanges()).toBe(true);
      editorState.content = "";
      expect(hasUnsavedChanges()).toBe(false);
    });

    it("stays consistent across repeated checks", () => {
      updateContent("changed");
      expect(hasUnsavedChanges()).toBe(true);
      expect(hasUnsavedChanges()).toBe(true);
      markSaved();
      expect(hasUnsavedChanges()).toBe(false);
      expect(hasUnsavedChanges()).toBe(false);
    });

    it("markSaved with an explicit content sets that baseline", () => {
      updateContent("current");
      markSaved("baseline");
      expect(hasUnsavedChanges()).toBe(true);
      markSaved("current");
      expect(hasUnsavedChanges()).toBe(false);
    });

    it("is exact when the content is edited back to the saved text", () => {
      markSaved();
      updateContent("same content");
      updateContent("other content");
      updateContent("same content");
      expect(hasUnsavedChanges()).toBe(true);
      updateContent("");
      expect(hasUnsavedChanges()).toBe(false);
    });
  });
});
