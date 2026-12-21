import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
  save: vi.fn(),
}));

vi.mock("$lib/stores/settings.svelte", () => ({
  settingsState: {
    recentFiles: [],
    lastOpenedFile: null,
  },
  updateRecentFiles: vi.fn(),
  updateLastOpenedFile: vi.fn(),
}));

vi.mock("$lib/stores/toast.svelte", () => ({
  toast: { error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  toastState: { items: [] },
}));

vi.mock("$lib/stores/warnings-log.svelte", () => ({
  recordWarningEvent: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { settingsState } from "$lib/stores/settings.svelte";
import { toast } from "$lib/stores/toast.svelte";
import { recordWarningEvent } from "$lib/stores/warnings-log.svelte";
import { MSG } from "$lib/constants/messages";
import {
  fileState,
  openFile,
  saveFile,
  saveFileAs,
  showSaveDialog,
  readFile,
  closeFile,
  clearError,
  getFileName,
  getRecentFiles,
  removeRecentFile,
  markCurrentFileDeleted,
  checkExternalModification,
} from "../file.svelte";

const mockInvoke = vi.mocked(invoke);
const mockOpen = vi.mocked(open);
const mockSave = vi.mocked(save);
const mockToastError = vi.mocked(toast.error);
const mockRecord = vi.mocked(recordWarningEvent);

describe("file store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fileState.currentFile = null;
    fileState.recentFiles = [];
    fileState.isLoading = false;
    fileState.error = null;
    fileState.currentFileMtime = null;
    fileState.currentFileSize = null;
    fileState.changeStatus = "unchanged";
    fileState.externallyModified = false;
    fileState.isReadOnly = null;
    fileState.forceSaveAs = false;
  });

  describe("getFileName", () => {
    it("should extract filename from unix path", () => {
      expect(getFileName("/home/user/docs/file.md")).toBe("file.md");
    });

    it("should extract filename from path with backslashes", () => {
      expect(getFileName("C:/Users/docs/file.md")).toBe("file.md");
    });

    it("should return the path if no separator found", () => {
      expect(getFileName("file.md")).toBe("file.md");
    });
  });

  describe("getRecentFiles", () => {
    it("should return a copy of recent files", () => {
      fileState.recentFiles = ["/a.md", "/b.md"];
      const result = getRecentFiles();
      expect(result).toEqual(["/a.md", "/b.md"]);
      expect(result).not.toBe(fileState.recentFiles);
    });

    it("should return empty array when no recent files", () => {
      expect(getRecentFiles()).toEqual([]);
    });
  });

  describe("clearError", () => {
    it("should clear the error state", () => {
      fileState.error = "some error";
      clearError();
      expect(fileState.error).toBeNull();
    });
  });

  describe("closeFile", () => {
    it("should reset currentFile and error", () => {
      fileState.currentFile = "/some/file.md";
      fileState.error = "some error";
      closeFile();
      expect(fileState.currentFile).toBeNull();
      expect(fileState.error).toBeNull();
    });
  });

  describe("openFile", () => {
    it("should return null when dialog is cancelled", async () => {
      mockOpen.mockResolvedValue(null);
      const result = await openFile();
      expect(result).toBeNull();
      expect(fileState.isLoading).toBe(false);
    });

    it("should read file content when path is selected", async () => {
      mockOpen.mockResolvedValue("/test/file.md");
      mockInvoke.mockResolvedValue("# Hello");
      const result = await openFile();
      expect(result).toBe("# Hello");
      expect(mockInvoke).toHaveBeenCalledWith("read_file", {
        path: "/test/file.md",
      });
      expect(fileState.currentFile).toBe("/test/file.md");
    });

    it("should set error on failure", async () => {
      mockOpen.mockResolvedValue("/test/file.md");
      mockInvoke.mockRejectedValue(new Error("read failed"));
      const result = await openFile();
      expect(result).toBeNull();
      expect(fileState.error).toBe("read failed");
    });

    it("should keep a read failure on the selected file in the log", async () => {
      mockOpen.mockResolvedValue("/home/u/docs/file.md");
      mockInvoke.mockRejectedValue(new Error("read failed"));
      await openFile();
      expect(mockToastError).toHaveBeenCalledWith(
        MSG.openFailed,
        "file.md\nread failed",
      );
      expect(mockRecord).toHaveBeenCalledWith({
        action: "Open",
        fileName: "file.md",
        kind: "error",
        warnings: [MSG.openFailed, "read failed"],
      });
    });

    it("should only toast when the open dialog itself fails (no file named)", async () => {
      mockOpen.mockRejectedValue(new Error("portal gone"));
      const result = await openFile();
      expect(result).toBeNull();
      expect(mockToastError).toHaveBeenCalledWith(
        MSG.openFailed,
        "portal gone",
      );
      expect(mockRecord).not.toHaveBeenCalled();
    });

    it("should set loading state during operation", async () => {
      mockOpen.mockResolvedValue("/test/file.md");
      let resolveInvoke: (value: string) => void;
      mockInvoke.mockReturnValue(
        new Promise<string>((resolve) => {
          resolveInvoke = resolve;
        }),
      );

      const promise = openFile();

      await vi.waitFor(() => {
        expect(fileState.isLoading).toBe(true);
      });

      resolveInvoke!("content");
      await promise;
      expect(fileState.isLoading).toBe(false);
    });
  });

  describe("saveFile", () => {
    it("should save file and return true on success", async () => {
      mockInvoke.mockResolvedValue(undefined);
      const result = await saveFile("/test/file.md", "# Content");
      expect(result).toBe(true);
      expect(mockInvoke).toHaveBeenCalledWith("write_file", {
        path: "/test/file.md",
        content: "# Content",
      });
      expect(fileState.currentFile).toBe("/test/file.md");
    });

    it("should return false and set error on failure", async () => {
      mockInvoke.mockRejectedValue(new Error("write failed"));
      const result = await saveFile("/test/file.md", "# Content");
      expect(result).toBe(false);
      expect(fileState.error).toBe("write failed");
    });

    it("should name the file in the toast and keep the failure in the log", async () => {
      mockInvoke.mockRejectedValue(new Error("write failed"));
      await saveFile("/home/u/docs/file.md", "# Content");
      expect(mockToastError).toHaveBeenCalledWith(
        MSG.saveFailed,
        "file.md\nwrite failed",
      );
      expect(mockRecord).toHaveBeenCalledWith({
        action: "Save",
        fileName: "file.md",
        kind: "error",
        warnings: [MSG.saveFailed, "write failed"],
      });
    });

    it("should keep a read-only save failure in the log under the read-only message", async () => {
      mockInvoke.mockRejectedValue(
        new Error("File is read-only: /home/u/docs/file.md"),
      );
      await saveFile("/home/u/docs/file.md", "# Content");
      expect(fileState.isReadOnly).toBe(true);
      expect(mockRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "Save",
          kind: "error",
          warnings: [
            MSG.readOnlySaveFailed,
            "File is read-only: /home/u/docs/file.md",
          ],
        }),
      );
    });
  });

  describe("saveFileAs", () => {
    it("should return null when dialog is cancelled", async () => {
      mockSave.mockResolvedValue(null);
      const result = await saveFileAs("# Content");
      expect(result).toBeNull();
    });

    it("should save to selected path and return it", async () => {
      mockSave.mockResolvedValue("/new/file.md");
      mockInvoke.mockResolvedValue(undefined);
      const result = await saveFileAs("# Content");
      expect(result).toBe("/new/file.md");
      expect(mockInvoke).toHaveBeenCalledWith("write_file", {
        path: "/new/file.md",
        content: "# Content",
      });
      expect(fileState.currentFile).toBe("/new/file.md");
    });

    it("should set error on failure", async () => {
      mockSave.mockResolvedValue("/new/file.md");
      mockInvoke.mockRejectedValue(new Error("save failed"));
      const result = await saveFileAs("# Content");
      expect(result).toBeNull();
      expect(fileState.error).toBe("save failed");
    });
  });

  describe("showSaveDialog", () => {
    it("suggests the document name with its extension, in its folder", async () => {
      fileState.currentFile = "/home/u/docs/my notes.md";
      mockSave.mockResolvedValue("/home/u/docs/my notes.md");
      await showSaveDialog();
      expect(mockSave).toHaveBeenCalledWith(
        expect.objectContaining({
          defaultPath: "/home/u/docs/my notes.md",
        }),
      );
    });

    it("keeps the extension of a non-markdown document", async () => {
      fileState.currentFile = "/home/u/docs/notes.txt";
      mockSave.mockResolvedValue("/home/u/docs/notes.txt");
      await showSaveDialog();
      expect(mockSave).toHaveBeenCalledWith(
        expect.objectContaining({
          defaultPath: "/home/u/docs/notes.txt",
        }),
      );
    });

    it("suggests Untitled.md in the last opened folder when unsaved", async () => {
      settingsState.lastOpenedFile = "/home/u/docs/old.md";
      try {
        mockSave.mockResolvedValue(null);
        await showSaveDialog();
        expect(mockSave).toHaveBeenCalledWith(
          expect.objectContaining({
            defaultPath: "/home/u/docs/Untitled.md",
          }),
        );
      } finally {
        settingsState.lastOpenedFile = null;
      }
    });
  });

  describe("readFile", () => {
    it("should read file content", async () => {
      mockInvoke.mockResolvedValue("# Hello");
      const result = await readFile("/test/file.md");
      expect(result).toBe("# Hello");
      expect(fileState.currentFile).toBe("/test/file.md");
      expect(mockRecord).not.toHaveBeenCalled();
    });

    it("should return null and set error on failure", async () => {
      mockInvoke.mockRejectedValue(new Error("not found"));
      const result = await readFile("/test/file.md");
      expect(result).toBeNull();
      expect(fileState.error).toBe("not found");
    });

    it("should name the file in the toast and keep the error in the log", async () => {
      mockInvoke.mockRejectedValue(new Error("not found"));
      await readFile("/home/u/docs/file.md");
      expect(mockToastError).toHaveBeenCalledWith(
        MSG.readFailed,
        "file.md\nnot found",
      );
      expect(mockRecord).toHaveBeenCalledWith({
        action: "Read",
        fileName: "file.md",
        kind: "error",
        warnings: [MSG.readFailed, "not found"],
      });
    });
  });

  describe("removeRecentFile", () => {
    it("should remove a path from recent files", () => {
      fileState.recentFiles = ["/a.md", "/b.md", "/c.md"];
      removeRecentFile("/b.md");
      expect(fileState.recentFiles).toEqual(["/a.md", "/c.md"]);
    });

    it("should be a no-op when the path is not present", () => {
      fileState.recentFiles = ["/a.md"];
      removeRecentFile("/missing.md");
      expect(fileState.recentFiles).toEqual(["/a.md"]);
    });
  });

  describe("markCurrentFileDeleted", () => {
    it("marks the current file as deleted and forces Save As", () => {
      fileState.currentFile = "/gone.md";
      fileState.recentFiles = ["/gone.md", "/other.md"];
      fileState.changeStatus = "unchanged";
      fileState.forceSaveAs = false;

      markCurrentFileDeleted();

      expect(fileState.changeStatus).toBe("deleted");
      expect(fileState.externallyModified).toBe(true);
      expect(fileState.forceSaveAs).toBe(true);
      expect(fileState.isReadOnly).toBe(true);
      expect(fileState.recentFiles).not.toContain("/gone.md");
    });

    it("is a no-op on recents when no current file", () => {
      fileState.currentFile = null;
      fileState.recentFiles = [];
      expect(() => markCurrentFileDeleted()).not.toThrow();
      expect(fileState.forceSaveAs).toBe(true);
    });
  });

  describe("checkExternalModification", () => {
    it("reports modified when the on-disk file differs from the baseline", async () => {
      mockInvoke.mockResolvedValue({
        exists: true,
        mtime_ms: 999,
        size: 10,
        readonly: false,
      });
      fileState.currentFile = "/a.md";
      fileState.currentFileMtime = 1000;
      fileState.currentFileSize = 10;

      const status = await checkExternalModification();

      expect(status).toBe("modified");
      expect(fileState.changeStatus).toBe("modified");
      expect(fileState.externallyModified).toBe(true);
    });

    it("reports unchanged when the on-disk file matches the baseline", async () => {
      mockInvoke.mockResolvedValue({
        exists: true,
        mtime_ms: 1000,
        size: 10,
        readonly: false,
      });
      fileState.currentFile = "/a.md";
      fileState.currentFileMtime = 1000;
      fileState.currentFileSize = 10;

      const status = await checkExternalModification();

      expect(status).toBe("unchanged");
      expect(fileState.changeStatus).toBe("unchanged");
    });

    it("discards the verdict when the active file changed while metadata was in flight", async () => {
      let resolveInfo: (value: unknown) => void = () => {};
      mockInvoke.mockImplementation(
        () => new Promise((r) => (resolveInfo = r)),
      );
      fileState.currentFile = "/a.md";
      fileState.currentFileMtime = 1000;
      fileState.currentFileSize = 10;

      const pending = checkExternalModification();
      // A tab switch while getFileInfo is in flight: the live state now
      // belongs to another file with a different baseline.
      fileState.currentFile = "/b.md";
      fileState.currentFileMtime = 2000;
      fileState.currentFileSize = 20;
      // /a.md's metadata would mismatch /b.md's baseline and, before the
      // guard, was written into /b.md's state as "modified".
      resolveInfo({ exists: true, mtime_ms: 1000, size: 10, readonly: false });
      const status = await pending;

      expect(status).toBe("unchanged");
      expect(fileState.changeStatus).toBe("unchanged");
      expect(fileState.externallyModified).toBe(false);
      expect(fileState.isReadOnly).toBeNull();
      // The new file's state is untouched.
      expect(fileState.currentFile).toBe("/b.md");
      expect(fileState.currentFileMtime).toBe(2000);
    });
  });
});
