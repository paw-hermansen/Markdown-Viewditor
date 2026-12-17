// @vitest-environment jsdom
/**
 * The Mermaid theme contract (theme.ts): stock-theme selection via the
 * `theme` fence/directive option, native `config.theme` pins, and the
 * `app` palette derived from the viewer's CSS tokens. The registration
 * probe at the bottom renders against REAL Mermaid — it is the tripwire for
 * our stock-name list drifting from the theme map the library registers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appThemeVariables,
  detectNativeThemePin,
  isDarkMermaidTheme,
  resolveMermaidTheme,
  STOCK_MERMAID_THEMES,
  type AppThemeInfo,
} from "../theme";

const DARK_APP: AppThemeInfo = { type: "dark", themeId: "github-dark" };
const LIGHT_APP: AppThemeInfo = { type: "default", themeId: "github-light" };

describe("resolveMermaidTheme", () => {
  it("derives the base palette from the app theme by default (unset = quiet)", () => {
    expect(
      resolveMermaidTheme({
        themeOption: undefined,
        content: "graph LR\n    A-->B\n",
        appTheme: DARK_APP,
        variant: "viewer",
      }),
    ).toEqual({
      theme: "base",
      palette: "app",
      scheme: "quiet",
      category: "derived",
      lightProjection: false,
      dark: true,
      key: "scheme:quiet:dark:github-dark",
    });
  });

  it("resolves quiet and tinted as app schemes (unset shares quiet's identity)", () => {
    const unset = resolveMermaidTheme({
      themeOption: undefined,
      content: "graph LR",
      appTheme: LIGHT_APP,
      variant: "viewer",
    });
    const quiet = resolveMermaidTheme({
      themeOption: "quiet",
      content: "graph LR",
      appTheme: LIGHT_APP,
      variant: "viewer",
    });
    expect(quiet).toEqual(unset);
    expect(
      resolveMermaidTheme({
        themeOption: "tinted",
        content: "graph LR",
        appTheme: LIGHT_APP,
        variant: "viewer",
      }),
    ).toMatchObject({
      scheme: "tinted",
      key: "scheme:tinted:default:github-light",
    });
  });

  it("exports schemes as the document resolves them — the theme's light form (option default)", () => {
    for (const themeOption of [undefined, "quiet", "tinted"] as const) {
      const scheme = themeOption === "tinted" ? "tinted" : "quiet";
      expect(
        resolveMermaidTheme({
          themeOption,
          content: "graph LR\n    A-->B\n",
          appTheme: DARK_APP,
          variant: "export",
        }),
      ).toEqual({
        theme: "base",
        palette: "app",
        scheme,
        category: "derived",
        lightProjection: true,
        dark: false,
        // The theme identity is in the key: the export look follows the
        // theme (its accent family), so a theme switch must re-render.
        key: `scheme:${scheme}:print:dark:github-dark`,
      });
    }
  });

  it("renders fully neutrally when the export option is off — pins flattened", () => {
    for (const content of [
      "graph LR\n    A-->B\n",
      "%%{init: {'theme': 'forest'}}%%\ngraph LR\n",
    ]) {
      expect(
        resolveMermaidTheme({
          themeOption: "tinted",
          content,
          appTheme: DARK_APP,
          variant: "export",
          documentThemes: false,
        }),
      ).toEqual({
        theme: "default",
        palette: "clean",
        scheme: null,
        category: "fixed",
        lightProjection: false,
        dark: false,
        key: "neutral",
      });
    }
  });

  it("follows the app theme in the theme-capable typeset variant", () => {
    expect(
      resolveMermaidTheme({
        themeOption: "tinted",
        content: "graph LR\n    A-->B\n",
        appTheme: DARK_APP,
        variant: "typst",
      }).theme,
    ).toBe("base");
  });

  it("renders an explicit stock theme unmodified (clean palette)", () => {
    const resolution = resolveMermaidTheme({
      themeOption: "forest",
      content: "graph LR\n    A-->B\n",
      appTheme: DARK_APP,
      variant: "viewer",
    });
    expect(resolution).toEqual({
      theme: "forest",
      palette: "clean",
      scheme: null,
      category: "stock",
      lightProjection: false,
      dark: false,
      key: "stock:forest",
    });
  });

  it("honors an explicit stock theme in every variant, including export", () => {
    for (const variant of ["viewer", "export", "typst"] as const) {
      expect(
        resolveMermaidTheme({
          themeOption: "redux-dark",
          content: "graph LR\n    A-->B\n",
          appTheme: LIGHT_APP,
          variant,
        }),
      ).toEqual({
        theme: "redux-dark",
        palette: "clean",
        scheme: null,
        category: "stock",
        lightProjection: false,
        dark: true,
        key: "stock:redux-dark",
      });
    }
  });

  it("resolves a native scheme pin like the option, at native-pin precedence", () => {
    const pinned = resolveMermaidTheme({
      themeOption: "forest",
      content: `---
config:
  theme: tinted
---
graph LR
`,
      appTheme: LIGHT_APP,
      variant: "viewer",
    });
    // The native pin wins over the option chain — same as Mermaid's own
    // merge, which applies a diagram's config last.
    expect(pinned).toMatchObject({
      theme: "base",
      palette: "app",
      scheme: "tinted",
      category: "derived",
      key: "pin-scheme:tinted:default:github-light",
    });
    // …and a stock pin still wins over a scheme option, with its own look.
    expect(
      resolveMermaidTheme({
        themeOption: "tinted",
        content: "%%{init: {'theme': 'forest'}}%%\ngraph LR\n",
        appTheme: LIGHT_APP,
        variant: "viewer",
      }),
    ).toMatchObject({ theme: "forest", palette: "clean", scheme: null });
  });

  it("exports a native scheme pin with the document's themes (pin-scheme, light form)", () => {
    expect(
      resolveMermaidTheme({
        themeOption: "quiet",
        content: `---
config:
  theme: tinted
---
graph LR
`,
        appTheme: DARK_APP,
        variant: "export",
      }),
    ).toMatchObject({
      theme: "base",
      scheme: "tinted",
      lightProjection: true,
      key: "pin-scheme:tinted:print:dark:github-dark",
    });
  });

  it("degrades an unknown option (including the retired `app`) to quiet", () => {
    for (const themeOption of ["app", "plasma"] as const) {
      expect(
        resolveMermaidTheme({
          themeOption,
          content: "graph LR",
          appTheme: LIGHT_APP,
          variant: "viewer",
        }),
      ).toMatchObject({
        scheme: "quiet",
        key: "scheme:quiet:default:github-light",
      });
    }
  });

  it("lets a native config.theme pin win over the option chain (Mermaid applies it last)", () => {
    const content = "%%{init: {'theme': 'neo-dark'}}%%\ngraph LR\n";
    const resolution = resolveMermaidTheme({
      themeOption: "forest",
      content,
      appTheme: LIGHT_APP,
      variant: "viewer",
    });
    expect(resolution).toEqual({
      theme: "neo-dark",
      palette: "clean",
      scheme: null,
      category: "stock",
      lightProjection: false,
      dark: true,
      key: "pin:neo-dark",
    });
  });

  it("classifies stock themes by their light/dark look", () => {
    expect(isDarkMermaidTheme("dark")).toBe(true);
    expect(isDarkMermaidTheme("neo-dark")).toBe(true);
    expect(isDarkMermaidTheme("redux-dark-color")).toBe(true);
    expect(isDarkMermaidTheme("default")).toBe(false);
    expect(isDarkMermaidTheme("forest")).toBe(false);
    expect(isDarkMermaidTheme("redux-color")).toBe(false);
    // The dark repairs follow the EFFECTIVE theme, not the app skin.
    expect(
      resolveMermaidTheme({
        themeOption: "quiet",
        content: "graph LR",
        appTheme: LIGHT_APP,
        variant: "viewer",
      }).dark,
    ).toBe(false);
  });
});

describe("detectNativeThemePin", () => {
  it("reads config.theme from YAML frontmatter", () => {
    const content = "---\nconfig:\n  theme: forest\n---\ngraph LR\n";
    expect(detectNativeThemePin(content)).toBe("forest");
  });

  it("reads theme from init directives (JSON-ish, nested config alike)", () => {
    expect(
      detectNativeThemePin("%%{init: {'theme': 'neo-dark'}}%%\ngraph LR\n"),
    ).toBe("neo-dark");
    expect(
      detectNativeThemePin(
        '%%{init: {"config": {"theme": "dark"}}}%%\ngantt\n',
      ),
    ).toBe("dark");
  });

  it("recognizes the app schemes as pins (frontmatter and init alike)", () => {
    expect(
      detectNativeThemePin(`---
config:
  theme: tinted
---
graph LR
`),
    ).toBe("tinted");
    expect(
      detectNativeThemePin("%%{init: {'theme': 'quiet'}}%%\ngraph LR\n"),
    ).toBe("quiet");
  });

  it("ignores theme values that are not registered Mermaid themes", () => {
    expect(
      detectNativeThemePin("---\nconfig:\n  theme: plasma\n---\ngraph LR\n"),
    ).toBeNull();
    expect(
      detectNativeThemePin("%%{init: {'theme': 'null'}}%%\ngraph LR\n"),
    ).toBeNull();
  });

  it("returns null when nothing is pinned", () => {
    expect(detectNativeThemePin("graph LR\n    A-->B\n")).toBeNull();
    expect(
      detectNativeThemePin("---\ntitle: Theme story\n---\ngraph LR\n"),
    ).toBeNull();
  });

  it("takes the last pin in the source (Mermaid's later-layer-wins merge)", () => {
    const content = [
      "---",
      "config:",
      "  theme: forest",
      "---",
      "%%{init: {'theme': 'dark'}}%%",
      "graph LR",
    ].join("\n");
    expect(detectNativeThemePin(content)).toBe("dark");
  });
});

describe("appThemeVariables", () => {
  function setViewerTokens(tokens: Record<string, string>): void {
    const viewerEl = { id: "viewer-content" };
    vi.stubGlobal("document", {
      documentElement: { getAttribute: () => "light" },
      getElementById: (id: string) =>
        id === "viewer-content" ? viewerEl : null,
    });
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: (prop: string) => tokens[prop] ?? "",
    }));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps viewer CSS tokens onto Mermaid's surface/ink/line tokens", () => {
    setViewerTokens({
      "--bg-primary": "#101010",
      "--bg-secondary": "#202020",
      "--bg-tertiary": "#303030",
      "--text-primary": "#e0e0e0",
      "--text-secondary": "#a0a0a0",
      "--border": "#404040",
      "--mermaid-main-bkg": "#252525",
    });

    const vars = appThemeVariables(true);
    expect(vars.background).toBe("#101010");
    // --mermaid-main-bkg is the custom-theme escape hatch for node fills.
    expect(vars.mainBkg).toBe("#252525");
    expect(vars.primaryColor).toBe("#252525");
    expect(vars.clusterBkg).toBe("#303030");
    expect(vars.edgeLabelBackground).toBe("#303030");
    expect(vars.noteBkgColor).toBe("#303030");
    expect(vars.textColor).toBe("#e0e0e0");
    expect(vars.primaryTextColor).toBe("#e0e0e0");
    expect(vars.nodeTextColor).toBe("#e0e0e0");
    expect(vars.noteTextColor).toBe("#e0e0e0");
    expect(vars.nodeBorder).toBe("#404040");
    expect(vars.primaryBorderColor).toBe("#404040");
    expect(vars.lineColor).toBe("#a0a0a0");
    expect(vars.arrowheadColor).toBe("#a0a0a0");
    expect(vars.useGradient).toBe(false);
  });

  it("derives the node fill from --bg-secondary without the override", () => {
    setViewerTokens({
      "--bg-secondary": "#202020",
    });
    const vars = appThemeVariables(false);
    expect(vars.mainBkg).toBe("#202020");
    expect(vars.primaryColor).toBe("#202020");
  });

  it("falls back to the built-in skin when tokens are missing (partial custom themes)", () => {
    setViewerTokens({});
    const light = appThemeVariables(false);
    const dark = appThemeVariables(true);
    expect(light.background).toBe("#fafafa");
    expect(light.mainBkg).toBe("#ffffff");
    expect(dark.background).toBe("#15171c");
    expect(dark.mainBkg).toBe("#1c1f26");
    expect(dark.textColor).toBe("#eaeaea");
  });
});

describe("stock theme registration (real Mermaid)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("every stock name in the schema resolves to a registered Mermaid theme", async () => {
    const mermaid = (await import("mermaid")).default;
    for (const name of STOCK_MERMAID_THEMES) {
      mermaid.initialize({ startOnLoad: false, theme: name });
      const variables = mermaid.mermaidAPI.getConfig().themeVariables as
        Record<string, unknown> | undefined;
      // A registered theme replaces themeVariables with its full derived
      // palette (Mermaid's setSiteConfig calls getThemeVariables only for
      // themes its map knows); an unregistered name leaves ours untouched.
      expect(
        Object.keys(variables ?? {}).length,
        `Mermaid does not register a theme named "${name}" — update ` +
          "STOCK_MERMAID_THEMES in theme.ts and the schema values",
      ).toBeGreaterThan(50);
    }
  }, 60000);
});
