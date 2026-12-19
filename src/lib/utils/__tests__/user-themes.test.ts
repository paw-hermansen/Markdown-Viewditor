/**
 * Custom (user) theme discovery and registration.
 *
 * Moved here from the manual test plan: the interesting behavior — deriving a
 * theme id/label from the filename, guessing light/dark from the CSS, skipping
 * unreadable files and registering what remains — is pure logic over the
 * `list_files`/`read_file` commands and needs no UI. The visual "the theme
 * actually applies" part stays in the manual plan.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockInvoke, mockAppDataDir } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockAppDataDir: vi.fn(),
}));

vi.mock("@tauri-apps/api/path", () => ({ appDataDir: mockAppDataDir }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mockInvoke }));

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guessThemeType, loadUserThemes } from "../user-themes";
import { getThemeById, registerUserThemes } from "$lib/utils/themes";

function fileEntry(name: string) {
  return {
    path: `/data/themes/${name}`,
    name,
    is_dir: false,
    size: 100,
  };
}

describe("loadUserThemes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerUserThemes([]);
    mockAppDataDir.mockResolvedValue("/data");
  });

  it("returns no themes when the themes directory does not exist", async () => {
    mockInvoke.mockRejectedValue(new Error("dir not found"));

    const themes = await loadUserThemes();

    expect(themes).toEqual([]);
    expect(mockInvoke).toHaveBeenCalledWith("list_files", {
      dir: "/data/themes",
    });
  });

  it("loads .css files with derived id/label and registers them", async () => {
    const css = "/* dark */\nbody { background: #0d1117; }";
    mockInvoke.mockImplementation(
      async (cmd: string, args: { path?: string }) => {
        if (cmd === "list_files") {
          return [
            fileEntry("theme-kaleidoscope.css"),
            fileEntry("notes.md"),
            { ...fileEntry("subdir"), is_dir: true },
          ];
        }
        if (
          cmd === "read_file" &&
          args.path?.endsWith("theme-kaleidoscope.css")
        ) {
          return css;
        }
        throw new Error(`unexpected call: ${cmd}`);
      },
    );

    const themes = await loadUserThemes();

    expect(themes).toEqual([
      {
        id: "theme-kaleidoscope",
        label: "Theme Kaleidoscope",
        type: "dark",
        builtin: false,
        css,
      },
    ]);
    expect(getThemeById("theme-kaleidoscope")).toBeDefined();
  });

  it("derives safe ids from awkward filenames", async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_files") return [fileEntry("my_theme v2.css")];
      return "body { background: #fff; } /* light */";
    });

    const themes = await loadUserThemes();

    expect(themes[0].id).toBe("my-theme-v2");
    expect(themes[0].label).toBe("My Theme V2");
    expect(themes[0].type).toBe("light");
  });

  it("guesses dark themes from dark markers in the CSS", async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_files") return [fileEntry("night.css")];
      return ":root { --bg: #282c34; color-scheme: dark; }";
    });

    const themes = await loadUserThemes();

    expect(themes[0].type).toBe("dark");
  });

  it("skips files that fail to load and registers the rest", async () => {
    mockInvoke.mockImplementation(
      async (cmd: string, args: { path?: string }) => {
        if (cmd === "list_files") {
          return [fileEntry("broken.css"), fileEntry("good.css")];
        }
        if (cmd === "read_file" && args.path?.endsWith("good.css")) {
          return "body { background: #fff; } /* light */";
        }
        throw new Error("read failed");
      },
    );

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const themes = await loadUserThemes();

      expect(themes.map((t) => t.id)).toEqual(["good"]);
      expect(getThemeById("good")).toBeDefined();
      expect(getThemeById("broken")).toBeUndefined();
    } finally {
      warn.mockRestore();
    }
  });

  it("registers nothing when every theme file fails to load", async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_files") return [fileEntry("broken.css")];
      throw new Error("read failed");
    });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const themes = await loadUserThemes();

      expect(themes).toEqual([]);
      expect(getThemeById("broken")).toBeUndefined();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("guessThemeType", () => {
  it("scores word keywords as substrings", () => {
    expect(guessThemeType("/* highlighting, white-space */")).toBe("light");
    expect(guessThemeType("/* a dark theme */")).toBe("dark");
    expect(guessThemeType("A quiet pastel theme.")).toBe("dark"); // tie → dark
  });

  it("scores hex keywords as whole color literals only", () => {
    // "#ffff00" and "#fff5f7" contain "#fff" as a substring but are not
    // white — they must not score as pale (the Kaleidoscope trap).
    expect(
      guessThemeType(
        "#viewer-content { background: #1a0a2e; color: #ffff00; }",
      ),
    ).toBe("dark");
    expect(guessThemeType("#viewer-content { background: #fff5f7; }")).toBe(
      "dark",
    );
  });

  it("still scores the white shorthands", () => {
    expect(guessThemeType("body { background: #fff; }")).toBe("light");
    expect(guessThemeType("body { background: #ffffff; }")).toBe("light");
    expect(guessThemeType("body { background: #fafafa; }")).toBe("light");
    expect(guessThemeType("body { background: #f5f5f5; }")).toBe("light");
  });

  it("still scores the named dark base colors", () => {
    expect(guessThemeType("body { background: #282c34; }")).toBe("dark");
    expect(guessThemeType("body { background: #0d1117; }")).toBe("dark");
    expect(guessThemeType("body { background: #1e1e2e; }")).toBe("dark");
  });
});

describe("example themes in docs/themes", () => {
  // The types CustomThemes.md's example table promises — locked here so a
  // keyword-scoring change can never silently flip a shipped theme.
  const expected: Record<string, "light" | "dark"> = {
    "Winter.css": "light",
    "Spring.css": "light",
    "Summer.css": "light",
    "Fall.css": "dark",
    "theme-bubblegum.css": "light",
    "theme-kaleidoscope.css": "dark",
  };

  it.each(Object.entries(expected))("%s is detected %s", (name, type) => {
    const dir = fileURLToPath(
      new URL("../../../../docs/themes/", import.meta.url),
    );
    const css = fs.readFileSync(path.join(dir, name), "utf8");
    expect(guessThemeType(css)).toBe(type);
  });
});

describe("theme token contract", () => {
  // Every shipped theme defines the seven tokens the quiet/tinted Mermaid
  // schemes derive from (docs/CustomThemes.md) — without them the diagrams
  // fall back to the built-in skin instead of the theme's palette.
  const tokens = [
    "--accent",
    "--bg-primary",
    "--bg-secondary",
    "--bg-tertiary",
    "--text-primary",
    "--text-secondary",
    "--border",
  ];

  const missing = (css: string): string[] =>
    tokens.filter((t) => !new RegExp(`^\\s*${t}\\s*:`, "m").test(css));

  const read = (relative: string): string =>
    fs.readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

  const exampleThemes = fs
    .readdirSync(
      fileURLToPath(new URL("../../../../docs/themes/", import.meta.url)),
    )
    .filter((name) => name.endsWith(".css"));

  const builtinThemes = fs
    .readdirSync(
      fileURLToPath(new URL("../../styles/highlight/", import.meta.url)),
    )
    .filter((name) => name.endsWith(".css"));

  it.each(exampleThemes)("docs/themes/%s defines all seven", (name) => {
    expect(missing(read(`../../../../docs/themes/${name}`))).toEqual([]);
  });

  it.each(builtinThemes)("highlight/%s defines all seven", (name) => {
    expect(missing(read(`../../styles/highlight/${name}`))).toEqual([]);
  });
});

describe("example themes keep image decoration off diagram label math", () => {
  // Mermaid label math is rasterized to <img> inside `.mermaid-block`
  // (src/lib/extensions/mermaid/math-labels.ts), so decoration a theme puts on
  // document images lands on every formula in a diagram — and a `border` grows
  // the formula image past the label box Mermaid measured. A theme that
  // decorates `img` must reset that decoration inside diagrams
  // (docs/CustomThemes.md, "Mermaid Diagrams: Cut-Off Text").
  const decorations = ["border", "border-radius", "box-shadow"] as const;
  type Decoration = (typeof decorations)[number];

  const resetValues: Record<Decoration, string[]> = {
    border: ["0", "none"],
    "border-radius": ["0"],
    "box-shadow": ["none"],
  };

  const rulesOf = (css: string): Array<{ selector: string; body: string }> =>
    [
      ...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ].map(([, selector, body]) => ({ selector: selector.trim(), body }));

  const targetsImg = (selector: string): boolean =>
    selector.split(",").some((part) => /(^|[\s>+~])img\b/.test(part.trim()));

  const declaredValue = (body: string, prop: string): string | undefined =>
    new RegExp(`\\b${prop}\\s*:\\s*([^;}]*)`, "i").exec(body)?.[1].trim();

  const themeDir = fileURLToPath(
    new URL("../../../../docs/themes/", import.meta.url),
  );

  it.each(fs.readdirSync(themeDir).filter((name) => name.endsWith(".css")))(
    "docs/themes/%s resets image decoration inside diagrams",
    (name) => {
      const rules = rulesOf(fs.readFileSync(path.join(themeDir, name), "utf8"));

      const decorated = new Set<Decoration>();
      for (const { selector, body } of rules) {
        const inDiagram = selector.includes(".mermaid-block");
        if (!targetsImg(selector) || inDiagram) continue;
        for (const prop of decorations) {
          const value = declaredValue(body, prop);
          if (value !== undefined && !resetValues[prop].includes(value))
            decorated.add(prop);
        }
      }

      const diagramReset = rules
        .filter(
          ({ selector }) =>
            targetsImg(selector) && selector.includes(".mermaid-block"),
        )
        .map(({ body }) => body)
        .join("\n");

      for (const prop of decorated) {
        const value = declaredValue(diagramReset, prop);
        expect(
          value !== undefined && resetValues[prop].includes(value),
          `${name}: image decoration "${prop}" needs a reset under .mermaid-block`,
        ).toBe(true);
      }
    },
  );
});
