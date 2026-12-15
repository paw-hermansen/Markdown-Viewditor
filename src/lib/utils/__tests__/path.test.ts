import { describe, it, expect } from "vitest";
import {
  resolveLink,
  simplifyLocalPath,
  samePath,
  defaultSavePath,
  pathExtension,
  stripExtension,
} from "../path";

describe("resolveLink", () => {
  describe("anchors", () => {
    it("classifies '#section' as an anchor", () => {
      const r = resolveLink("/a/b.md", "#section");
      expect(r).toEqual({ kind: "anchor", id: "section" });
    });

    it("classifies '#' (empty anchor) as an anchor", () => {
      const r = resolveLink("/a/b.md", "#");
      expect(r).toEqual({ kind: "anchor", id: "" });
    });
  });

  describe("URLs", () => {
    const urlCases = [
      "https://google.com",
      "http://example.com/path?q=1",
      "mailto:foo@bar.com",
      "file:///etc/hosts",
      "slack://team/channel",
      "vscode://file/x/y",
      "ftp://example.com/file",
    ];
    for (const href of urlCases) {
      it(`classifies '${href}' as a url`, () => {
        const r = resolveLink("/a/b.md", href);
        expect(r).toEqual({ kind: "url", href });
      });
    }

    it("classifies a single-letter scheme followed by // as a url (file://)", () => {
      // `file:` is a single-letter-prefix edge case; the // after : disambiguates.
      const r = resolveLink("/a/b.md", "file:///etc/hosts");
      expect(r.kind).toBe("url");
    });
  });

  describe("Windows drive-absolute hrefs", () => {
    it("classifies 'C:\\\\Users\\file.md' as a local-path with forward slashes", () => {
      const r = resolveLink("C:\\base\\current.md", "C:\\Users\\file.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/file.md",
      });
    });

    it("classifies 'C:/Users/file.md' as a local-path", () => {
      const r = resolveLink("C:\\base\\current.md", "C:/Users/file.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/file.md",
      });
    });

    it("classifies a different drive ('G:\\\\MyFolder\\\\Another.md') as local-path", () => {
      const r = resolveLink(
        "C:\\Users\\paw\\repos\\Markdown-Viewditor\\Example.md",
        "G:\\MyFolder\\Another.md",
      );
      expect(r).toEqual({
        kind: "local-path",
        path: "G:/MyFolder/Another.md",
      });
    });

    it("does NOT classify 'C:\\\\foo' as a url (regression: single-letter scheme)", () => {
      const r = resolveLink("/base.md", "C:\\foo");
      expect(r.kind).toBe("local-path");
    });
  });

  describe("UNC hrefs", () => {
    it("classifies '\\\\server\\share\\file.md' as a local-path", () => {
      const r = resolveLink("/base.md", "\\\\server\\share\\file.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "//server/share/file.md",
      });
    });

    it("classifies '//server/share/file.md' as a local-path", () => {
      const r = resolveLink("/base.md", "//server/share/file.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "//server/share/file.md",
      });
    });

    it("normalizes mixed slashes in UNC hrefs", () => {
      const r = resolveLink("/base.md", "\\\\server\\share/sub/file.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "//server/share/sub/file.md",
      });
    });
  });

  describe("Unix-absolute hrefs", () => {
    it("classifies '/etc/hosts' as a local-path", () => {
      const r = resolveLink("/a/b.md", "/etc/hosts");
      expect(r).toEqual({ kind: "local-path", path: "/etc/hosts" });
    });

    it("classifies '/Volumes/Data/file.md' (macOS mounted disk) as a local-path", () => {
      const r = resolveLink("/Users/jane/x.md", "/Volumes/Data/file.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "/Volumes/Data/file.md",
      });
    });
  });

  describe("relative hrefs against Windows base files", () => {
    it("resolves 'README.md' against a Windows base dir", () => {
      const r = resolveLink(
        "C:\\Users\\paw\\repos\\Markdown-Viewditor\\Example.md",
        "README.md",
      );
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/paw/repos/Markdown-Viewditor/README.md",
      });
    });

    it("resolves '..\\\\home.md' (parent dir, backslash form)", () => {
      const r = resolveLink(
        "C:\\Users\\paw\\repos\\Markdown-Viewditor\\Example.md",
        "..\\home.md",
      );
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/paw/repos/home.md",
      });
    });

    it("resolves '../home.md' (parent dir, forward-slash form)", () => {
      const r = resolveLink(
        "C:\\Users\\paw\\repos\\Markdown-Viewditor\\Example.md",
        "../home.md",
      );
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/paw/repos/home.md",
      });
    });

    it("resolves 'sub/file.md' (subdirectory)", () => {
      const r = resolveLink("C:\\Users\\paw\\r\\Example.md", "sub/file.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/paw/r/sub/file.md",
      });
    });

    it("does not prepend '/C:/' (the original Windows bug)", () => {
      const r = resolveLink(
        "C:\\Users\\paw\\repos\\Markdown-Viewditor\\Example.md",
        "README.md",
      );
      expect(r.kind).toBe("local-path");
      if (r.kind === "local-path") {
        expect(r.path).toBe("C:/Users/paw/repos/Markdown-Viewditor/README.md");
        expect(r.path).not.toMatch(/^\/C:/);
      }
    });
  });

  describe("relative hrefs against Unix base files", () => {
    it("resolves 'README.md' against a Linux base dir", () => {
      const r = resolveLink("/home/devel/r/Example.md", "README.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "/home/devel/r/README.md",
      });
    });

    it("resolves '../home.md' (parent dir)", () => {
      const r = resolveLink("/home/devel/r/Example.md", "../home.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "/home/devel/home.md",
      });
    });

    it("resolves '../../home.md' (two parents up)", () => {
      const r = resolveLink("/home/devel/r/Example.md", "../../home.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "/home/home.md",
      });
    });

    it("resolves a macOS base path", () => {
      const r = resolveLink("/Users/jane/r/Example.md", "README.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "/Users/jane/r/README.md",
      });
    });

    it("does not pop past the Unix root with excessive '..'", () => {
      const r = resolveLink("/a/b/c.md", "../../../../x.md");
      expect(r).toEqual({ kind: "local-path", path: "/x.md" });
    });
  });

  describe("relative hrefs against UNC base files", () => {
    it("resolves 'README.md' against a UNC base dir", () => {
      const r = resolveLink("\\\\nas\\share\\dir\\Example.md", "README.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "//nas/share/dir/README.md",
      });
    });

    it("resolves '../home.md' (parent dir within the share)", () => {
      const r = resolveLink("\\\\nas\\share\\dir\\Example.md", "../home.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "//nas/share/home.md",
      });
    });

    it("does not pop past the UNC share root with excessive '..'", () => {
      const r = resolveLink(
        "\\\\nas\\share\\dir\\sub\\Example.md",
        "../../../../../x.md",
      );
      expect(r).toEqual({
        kind: "local-path",
        path: "//nas/share/x.md",
      });
    });
  });

  describe("degenerate cases", () => {
    it("falls back to url when no base file is provided for a relative href", () => {
      const r = resolveLink(null, "README.md");
      expect(r).toEqual({ kind: "url", href: "README.md" });
    });

    it("returns url for an empty href", () => {
      const r = resolveLink("/a/b.md", "");
      expect(r).toEqual({ kind: "url", href: "" });
    });

    it("handles '.' (current dir) href", () => {
      const r = resolveLink("/a/b/c.md", ".");
      expect(r).toEqual({ kind: "local-path", path: "/a/b" });
    });
  });

  describe("percent-encoded hrefs (as produced by markdown-it)", () => {
    // markdown-it URL-encodes backslashes in link destinations, so a user
    // writing `C:\Users\file.md` arrives here as `C:%5CUsers%5Cfile.md`.
    // Classification must decode these before checking for a drive prefix,
    // otherwise `C:` is mistaken for a single-letter URL scheme.
    it("decodes %5C backslashes and classifies 'C:%5CUsers\\file.md' as a drive path", () => {
      const r = resolveLink(null, "C:%5CUsers%5Cfile.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/file.md",
      });
    });

    it("decodes %5C in UNC hrefs", () => {
      const r = resolveLink(null, "%5C%5Cserver%5Cshare%5Cfile.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "//server/share/file.md",
      });
    });

    it("preserves the original (encoded) href for actual URLs", () => {
      // A URL with a percent-encoded space should keep its encoded form so the
      // browser/OS receives the properly percent-encoded URL.
      const r = resolveLink("/base.md", "https://example.com/foo%20bar");
      expect(r).toEqual({
        kind: "url",
        href: "https://example.com/foo%20bar",
      });
    });

    it("decodes percent-encoded characters in anchor ids", () => {
      const r = resolveLink("/base.md", "#foo%20bar");
      expect(r).toEqual({ kind: "anchor", id: "foo bar" });
    });

    it("leaves malformed percent-encoding intact (no throw)", () => {
      // %ZZ is not a valid percent-encoding; decodeURIComponent throws.
      const r = resolveLink("/base.md", "https://example.com/%ZZ");
      expect(r.kind).toBe("url");
      if (r.kind === "url") {
        expect(r.href).toBe("https://example.com/%ZZ");
      }
    });
  });

  describe("Windows verbatim (\\\\?\\) base files and hrefs", () => {
    // Regression: `fs::canonicalize` returns `\\?\C:\...` on Windows. When
    // such a base file leaked into a resolved relative link, `openPath` was
    // handed `//?/C:/...` and ShellExecute showed "Windows cannot find
    // '//?/C:/...'". Results must never carry the verbatim prefix.
    it("strips the verbatim prefix from a resolved relative link", () => {
      const r = resolveLink(
        "\\\\?\\C:\\Users\\paw\\repos\\Markdown-Viewditor\\testing\\Rendering-All.md",
        "README.md",
      );
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/paw/repos/Markdown-Viewditor/testing/README.md",
      });
    });

    it("strips the verbatim prefix from a forward-slash verbatim base", () => {
      const r = resolveLink("//?/C:/Users/x/Example.md", "README.md");
      expect(r).toEqual({
        kind: "local-path",
        path: "C:/Users/x/README.md",
      });
    });

    it("'..' pops correctly against a verbatim drive base", () => {
      const r = resolveLink("\\\\?\\C:\\a\\b\\c.md", "../d.md");
      expect(r).toEqual({ kind: "local-path", path: "C:/a/d.md" });
    });

    it("treats the share (not '//?/UNC') as the root of a verbatim UNC base", () => {
      const r = resolveLink(
        "\\\\?\\UNC\\nas\\share\\dir\\Example.md",
        "../home.md",
      );
      expect(r).toEqual({ kind: "local-path", path: "//nas/share/home.md" });
    });

    it("does not pop past the share root of a verbatim UNC base", () => {
      const r = resolveLink(
        "\\\\?\\UNC\\nas\\share\\dir\\sub\\Example.md",
        "../../../../../x.md",
      );
      expect(r).toEqual({ kind: "local-path", path: "//nas/share/x.md" });
    });

    it("simplifies an explicit verbatim drive href", () => {
      const r = resolveLink(null, "\\\\?\\C:\\x.md");
      expect(r).toEqual({ kind: "local-path", path: "C:/x.md" });
    });

    it("simplifies an explicit verbatim UNC href", () => {
      const r = resolveLink(null, "\\\\?\\UNC\\srv\\share\\a.md");
      expect(r).toEqual({ kind: "local-path", path: "//srv/share/a.md" });
    });

    it("leaves non-drive verbatim shapes (device paths) unchanged", () => {
      const r = resolveLink("/base.md", "//?/device/x");
      expect(r).toEqual({ kind: "local-path", path: "//?/device/x" });
    });

    it("does not simplify a Unix path that merely contains backslashes", () => {
      const r = resolveLink("/base.md", "/tmp/\\?/x.md");
      expect(r).toEqual({ kind: "local-path", path: "/tmp/\\?/x.md" });
    });
  });
});

describe("simplifyLocalPath", () => {
  it("strips a drive verbatim prefix", () => {
    expect(simplifyLocalPath("\\\\?\\C:\\Users\\x.png")).toBe("C:/Users/x.png");
    expect(simplifyLocalPath("//?/C:/Users/x.png")).toBe("C:/Users/x.png");
  });

  it("strips a UNC verbatim prefix", () => {
    expect(simplifyLocalPath("\\\\?\\UNC\\server\\share\\a.png")).toBe(
      "//server/share/a.png",
    );
    expect(simplifyLocalPath("\\\\?\\unc\\server\\share\\a.png")).toBe(
      "//server/share/a.png",
    );
  });

  it("leaves plain Windows and Unix paths unchanged", () => {
    expect(simplifyLocalPath("C:\\Users\\x.png")).toBe("C:\\Users\\x.png");
    expect(simplifyLocalPath("//server/share/a.png")).toBe(
      "//server/share/a.png",
    );
    expect(simplifyLocalPath("/home/user/a.png")).toBe("/home/user/a.png");
  });

  it("leaves non-path verbatim shapes (device paths) unchanged", () => {
    expect(simplifyLocalPath("\\\\.\\PhysicalDrive0")).toBe(
      "\\\\.\\PhysicalDrive0",
    );
    expect(simplifyLocalPath("//?/device/x")).toBe("//?/device/x");
  });
});

describe("samePath", () => {
  it("ignores slash direction", () => {
    expect(samePath("C:\\Users\\paw\\x.md", "C:/Users/paw/x.md")).toBe(true);
  });

  it("ignores case for Windows-shaped paths", () => {
    expect(samePath("C:\\Users\\Paw\\x.md", "C:/users/paw/X.md")).toBe(true);
    expect(samePath("\\\\nas\\Share\\a.md", "//NAS/share/a.md")).toBe(true);
  });

  it("respects case for Unix paths", () => {
    expect(samePath("/home/paw/x.md", "/home/paw/x.md")).toBe(true);
    expect(samePath("/home/Paw/x.md", "/home/paw/x.md")).toBe(false);
  });

  it("ignores verbatim prefixes", () => {
    expect(samePath("\\\\?\\C:\\Users\\x.md", "C:/Users/x.md")).toBe(true);
    expect(
      samePath("\\\\?\\UNC\\nas\\share\\a.md", "\\\\nas\\share\\a.md"),
    ).toBe(true);
  });

  it("returns false for different files", () => {
    expect(samePath("/home/a.md", "/home/b.md")).toBe(false);
    expect(samePath("C:/a.md", "C:/b.md")).toBe(false);
  });
});

describe("defaultSavePath", () => {
  it("suggests the document name in the document's folder", () => {
    expect(
      defaultSavePath({
        dirSource: "/home/u/docs/my notes.md",
        nameSource: "my notes.md",
        extension: "pdf",
      }),
    ).toBe("/home/u/docs/my notes.pdf");
  });

  it("never folds the folder name into the file name", () => {
    const path = defaultSavePath({
      dirSource: "/home/u/docs/notes.md",
      nameSource: "notes.md",
      extension: "pdf",
    });
    expect(path).toBe("/home/u/docs/notes.pdf");
    expect(path.endsWith("docsnotes.pdf")).toBe(false);
  });

  it("swaps the extension and keeps inner dots", () => {
    expect(
      defaultSavePath({
        nameSource: "my.notes.md",
        extension: "odt",
      }),
    ).toBe("my.notes.odt");
  });

  it("takes the name unchanged when it has no extension", () => {
    expect(
      defaultSavePath({
        dirSource: "/tmp/docs/notes.md",
        nameSource: "test",
        extension: "pdf",
      }),
    ).toBe("/tmp/docs/test.pdf");
  });

  it("falls back to the stem when there is no document name", () => {
    expect(defaultSavePath({ extension: "html" })).toBe("Untitled.html");
    expect(defaultSavePath({ nameSource: "", extension: "html" })).toBe(
      "Untitled.html",
    );
    expect(
      defaultSavePath({
        nameSource: "",
        extension: "html",
        fallbackStem: "Draft",
      }),
    ).toBe("Draft.html");
  });

  it("uses the folder of an unsaved document's fallback path source", () => {
    expect(
      defaultSavePath({
        dirSource: "/home/u/docs/old.md",
        nameSource: null,
        extension: "md",
      }),
    ).toBe("/home/u/docs/Untitled.md");
  });

  it("keeps a root-level file at the root", () => {
    expect(
      defaultSavePath({
        dirSource: "/notes.md",
        nameSource: "notes.md",
        extension: "html",
      }),
    ).toBe("/notes.html");
  });

  it("handles Windows drive and backslash paths", () => {
    expect(
      defaultSavePath({
        dirSource: "C:\\Users\\u\\docs\\notes.md",
        nameSource: "notes.md",
        extension: "pdf",
      }),
    ).toBe("C:\\Users\\u\\docs\\notes.pdf");
    expect(
      defaultSavePath({
        dirSource: "C:\\notes.md",
        nameSource: "notes.md",
        extension: "pdf",
      }),
    ).toBe("C:\\notes.pdf");
  });

  it("handles UNC paths", () => {
    expect(
      defaultSavePath({
        dirSource: "\\\\server\\share\\notes.md",
        nameSource: "notes.md",
        extension: "pdf",
      }),
    ).toBe("\\\\server\\share\\notes.pdf");
  });

  it("keeps relative folders and bare names", () => {
    expect(
      defaultSavePath({
        dirSource: "docs/notes.md",
        nameSource: "notes.md",
        extension: "docx",
      }),
    ).toBe("docs/notes.docx");
    expect(defaultSavePath({ nameSource: "notes.md", extension: "docx" })).toBe(
      "notes.docx",
    );
  });

  it("derives the name from a full path name source", () => {
    expect(
      defaultSavePath({ nameSource: "/tmp/x/notes.md", extension: "zip" }),
    ).toBe("notes.zip");
  });

  it("accepts an extension written with or without the dot", () => {
    expect(defaultSavePath({ nameSource: "notes.md", extension: ".pdf" })).toBe(
      "notes.pdf",
    );
  });
});

describe("pathExtension", () => {
  it("returns the extension without the dot", () => {
    expect(pathExtension("notes.md")).toBe("md");
    expect(pathExtension("/home/u/docs/notes.tar.gz")).toBe("gz");
    expect(pathExtension("C:\\docs\\my.notes.md")).toBe("md");
  });

  it("returns null when there is no extension or no path", () => {
    expect(pathExtension("notes")).toBeNull();
    expect(pathExtension(null)).toBeNull();
    expect(pathExtension(undefined)).toBeNull();
  });
});

describe("stripExtension", () => {
  it("strips a single trailing extension", () => {
    expect(stripExtension("Rendering-All.md")).toBe("Rendering-All");
    expect(stripExtension("notes.v2.md")).toBe("notes.v2");
    expect(stripExtension("report.pdf.md")).toBe("report.pdf");
  });

  it("leaves names without an extension unchanged", () => {
    expect(stripExtension("README")).toBe("README");
  });
});
