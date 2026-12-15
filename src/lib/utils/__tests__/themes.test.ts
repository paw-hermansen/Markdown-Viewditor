import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUILTIN_THEMES,
  getAllThemes,
  getThemeById,
  getThemesByType,
  getThemeLabel,
} from "../themes";

describe("themes", () => {
  describe("BUILTIN_THEMES", () => {
    it("should contain at least 4 themes", () => {
      expect(BUILTIN_THEMES.length).toBeGreaterThanOrEqual(4);
    });

    it("should have valid structure for each theme", () => {
      for (const theme of BUILTIN_THEMES) {
        expect(theme).toHaveProperty("id");
        expect(theme).toHaveProperty("label");
        expect(theme).toHaveProperty("type");
        expect(theme).toHaveProperty("builtin");
        expect(["light", "dark"]).toContain(theme.type);
        expect(theme.builtin).toBe(true);
      }
    });

    it("should include github-dark and github-light", () => {
      const ids = BUILTIN_THEMES.map((t) => t.id);
      expect(ids).toContain("github-dark");
      expect(ids).toContain("github-light");
    });
  });

  describe("getThemeById", () => {
    it("should return theme for valid id", () => {
      const theme = getThemeById("github-dark");
      expect(theme).toBeDefined();
      expect(theme?.id).toBe("github-dark");
      expect(theme?.type).toBe("dark");
    });

    it("should return undefined for unknown id", () => {
      const theme = getThemeById("nonexistent-theme");
      expect(theme).toBeUndefined();
    });
  });

  describe("getThemesByType", () => {
    it("should return only dark themes", () => {
      const darkThemes = getThemesByType("dark");
      expect(darkThemes.length).toBeGreaterThan(0);
      for (const theme of darkThemes) {
        expect(theme.type).toBe("dark");
      }
    });

    it("should return only light themes", () => {
      const lightThemes = getThemesByType("light");
      expect(lightThemes.length).toBeGreaterThan(0);
      for (const theme of lightThemes) {
        expect(theme.type).toBe("light");
      }
    });

    it("should cover all themes between dark and light", () => {
      const all = getAllThemes();
      const dark = getThemesByType("dark");
      const light = getThemesByType("light");
      expect(dark.length + light.length).toBe(all.length);
    });
  });

  describe("getThemeLabel", () => {
    it("should return label for known theme", () => {
      expect(getThemeLabel("github-dark")).toBe("GitHub Dark");
    });

    it("should return name as fallback for unknown theme", () => {
      expect(getThemeLabel("unknown")).toBe("unknown");
    });
  });

  describe("theme css fidelity", () => {
    const REQUIRED_VARS = [
      "--border",
      "--bg-tertiary",
      "--accent",
      "--text-secondary",
      "--text-primary",
      "--bg-primary",
      "--bg-secondary",
      "--bg-hover",
    ];

    // Vite's CSS pipeline swallows `?raw` imports of .css files under vitest,
    // so the raw theme source is read from disk here instead.
    const themeDir = fileURLToPath(
      new URL("../../styles/highlight/", import.meta.url),
    );
    const themeCss: Record<string, string> = {};

    beforeAll(() => {
      for (const theme of BUILTIN_THEMES) {
        themeCss[theme.id] = readFileSync(
          join(themeDir, `${theme.id}.css`),
          "utf8",
        );
      }
    });

    it("every built-in theme defines fallback vars on #viewer-content", () => {
      for (const theme of BUILTIN_THEMES) {
        const css = themeCss[theme.id];
        expect(css, theme.id).toBeDefined();
        const block = css.match(/#viewer-content\s*\{[^}]*\}/)?.[0] ?? "";
        for (const v of REQUIRED_VARS) {
          expect(block, `${theme.id} ${v}`).toContain(`${v}:`);
        }
      }
    });

    it("github themes underline h2 and mute h6 like github.com", () => {
      for (const id of ["github-dark", "github-light"]) {
        const css = themeCss[id];
        expect(css, id).toMatch(/#viewer-content h2\s*\{[^}]*border-bottom/);
        expect(css, id).toMatch(/#viewer-content h6\s*\{[^}]*color/);
      }
    });

    it("github themes use gray blockquote borders (not accent)", () => {
      expect(themeCss["github-light"]).toContain("border-left-color: #d0d7de");
      expect(themeCss["github-dark"]).toContain("border-left-color: #30363d");
    });

    it("github-dark code blocks are lighter than the page background", () => {
      expect(themeCss["github-dark"]).toMatch(
        /#viewer-content pre \{\s*background: #161b22;/,
      );
    });

    it("monokai uses classic Sublime colors (yellow strings, purple numbers)", () => {
      const css = themeCss["monokai"];
      expect(css).toContain("color: #E6DB74");
      expect(css).toContain("color: #AE81FF");
      expect(css).toContain("color: #F8F8F2");
    });

    it("monokai-light follows the Monokai Light origin palette", () => {
      const css = themeCss["monokai-light"];
      expect(css).toContain("color: #998f2f");
      expect(css).toContain("color: #684d99");
      expect(css).toContain("color: #f9005a");
    });

    it("atom-one-dark stays on the documented hue palette", () => {
      const css = themeCss["atom-one-dark"];
      expect(css).not.toContain("#e5c07b");
      expect(css).not.toContain("#61afef");
    });

    // Regression: Nord picked Polar Night 3 (#4C566A) for --text-secondary —
    // a border/surface tone that measured ~1.35:1 on its --bg-tertiary card
    // surface (frontmatter labels, table headers, footnotes all invisible).
    // Muted text must clear 3:1 on both surfaces it sits on: cards/table
    // headers (--bg-tertiary) and the page (--bg-primary).
    it("muted text clears 3:1 contrast on card and page backgrounds", () => {
      const relLuminance = (hex: string): number => {
        let h = hex.trim().replace("#", "");
        if (h.length === 3) {
          h = h
            .split("")
            .map((c) => c + c)
            .join("");
        }
        const chan = (i: number): number => {
          const c = parseInt(h.slice(i, i + 2), 16) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * chan(0) + 0.7152 * chan(2) + 0.0722 * chan(4);
      };
      const contrast = (fg: string, bg: string): number => {
        const [hi, lo] = [relLuminance(fg), relLuminance(bg)].sort(
          (a, b) => b - a,
        );
        return (hi + 0.055) / (lo + 0.055);
      };
      for (const theme of BUILTIN_THEMES) {
        const css = themeCss[theme.id];
        const block = css.match(/#viewer-content\s*\{[^}]*\}/)?.[0] ?? "";
        const hexVar = (name: string): string =>
          block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{3,8})`))?.[1] ?? "";
        const text = hexVar("--text-secondary");
        expect(text, `${theme.id} --text-secondary`).toMatch(/^#/);
        for (const bgVar of ["--bg-tertiary", "--bg-primary"]) {
          const bg = hexVar(bgVar);
          expect(bg, `${theme.id} ${bgVar}`).toMatch(/^#/);
          expect(
            contrast(text, bg),
            `${theme.id} --text-secondary on ${bgVar}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    });
  });

  describe("scrollbar thumb tokens (app.css)", () => {
    // Regression: the thumb used to be --bg-tertiary — ~1.1:1 against the
    // light --bg-primary, i.e. invisible even with macOS "Show scroll bars:
    // Always". Thumbs must derive from theme text colors instead.
    const appCss = readFileSync(
      fileURLToPath(new URL("../../../app.css", import.meta.url)),
      "utf8",
    );

    it("derives thumbs from theme text colors, not background tokens", () => {
      expect(appCss).toContain("--scrollbar-thumb: var(--text-secondary)");
      expect(appCss).toContain("--scrollbar-thumb-hover: var(--text-primary)");
    });

    it("re-derives the thumb in the viewer theme scope", () => {
      expect(appCss).toMatch(/#viewer-content\s*\{[^}]*--scrollbar-thumb:/);
    });

    it("uses the tokens in the global scrollbar rules", () => {
      expect(appCss).toContain(
        "scrollbar-color: var(--scrollbar-thumb) transparent",
      );
      expect(appCss).toContain("background: var(--scrollbar-thumb)");
    });
  });

  describe("pop-scale checkboxes (markdown.css default)", () => {
    // The checkbox treatment (docs/CustomThemes.md "Pop-scale checkboxes")
    // ships as the app default: accent-colored, a small pop on hover/focus,
    // reduced-motion aware. The hover pop must stay scoped to :not(:disabled)
    // — exports and print keep the checkboxes disabled and plain.
    const markdownCss = readFileSync(
      fileURLToPath(new URL("../../styles/markdown.css", import.meta.url)),
      "utf8",
    );

    it("colors checkboxes with the theme accent and transitions the pop", () => {
      const block =
        markdownCss.match(
          /\.viewer-content \.task-list-item input\[type="checkbox"\]\s*\{[^}]*\}/,
        )?.[0] ?? "";
      expect(block).toContain("accent-color: var(--accent)");
      expect(block).toContain("transition: transform 0.15s ease");
    });

    it("pops on hover and keyboard focus, live checkboxes only", () => {
      expect(markdownCss).toMatch(
        /\.task-list-item\s+input\[type="checkbox"\]:not\(:disabled\):hover/,
      );
      expect(markdownCss).toMatch(
        /\.task-list-item\s+input\[type="checkbox"\]:not\(:disabled\):focus-visible/,
      );
      // No unscoped pop rule that would carry into exports/print.
      expect(markdownCss).not.toMatch(
        /\.task-list-item\s+input\[type="checkbox"\]:hover/,
      );
    });

    it("respects prefers-reduced-motion", () => {
      expect(
        markdownCss.match(
          /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.task-list-item[^}]*\{[^}]*transition: none/,
        ),
        "reduced-motion guard for the checkbox pop",
      ).not.toBeNull();
    });

    it("printer-friendly keeps checkboxes plain (neutral contract)", () => {
      const css = readFileSync(
        fileURLToPath(
          new URL(
            "../../styles/highlight/printer-friendly.css",
            import.meta.url,
          ),
        ),
        "utf8",
      );
      expect(css).toContain("accent-color: auto");
      expect(css).toContain("transition: none");
      expect(css).toContain("transform: none");
    });
  });
});
