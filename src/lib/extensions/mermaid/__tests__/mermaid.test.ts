import MarkdownIt from "markdown-it";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mermaidExtension, MERMAID_OPTIONS_SCHEMA } from "../index";
import {
  clearMermaidCache,
  diagramRenderWidth,
  isContainerSizedDiagram,
  preRenderMermaidBlocks,
  renderMermaid,
  renderMermaidSvgForExport,
} from "../renderer";
import { directivePlugin } from "../../directives";
import { extensionFencePlugin } from "../../fence-plugin";
import { layoutPlugin } from "../../layout/plugin";
import { registerExtension, resetExtensions } from "../../registry";
import {
  deriveFillPalette,
  FALLBACK_CATEGORY,
} from "../../vega-lite/theme-config";
import { schemePalette } from "../theme";
import { MERMAID_FONT_SIZE, MERMAID_STYLES } from "../styles";

const RAW_SVG =
  '<svg width="100%" height="auto" style="max-width: 640px;" viewBox="0 0 640 320"><g /></svg>';

const mermaidMock = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock("mermaid", () => ({ default: mermaidMock }));

function setAppTheme(
  theme: "light" | "dark",
  themeId?: string,
  mermaidMainBkg?: string,
  accent?: string,
) {
  const id = themeId ?? (theme === "dark" ? "github-dark" : "github-light");
  const getAttribute = vi.fn((attr: string) =>
    attr === "data-theme-id" ? id : theme,
  );
  const viewerEl = {
    style: { setProperty: vi.fn() },
  };
  const getElementById = vi.fn((elementId: string) =>
    elementId === "viewer-content" ? viewerEl : null,
  );
  const getComputedStyle = vi.fn(() => ({
    getPropertyValue: (prop: string) => {
      if (prop === "--mermaid-main-bkg") return mermaidMainBkg ?? "";
      if (prop === "--accent") return accent ?? "";
      return "";
    },
  }));
  vi.stubGlobal("document", {
    documentElement: { getAttribute },
    getElementById,
  });
  vi.stubGlobal("getComputedStyle", getComputedStyle);
  return { getAttribute, getElementById, getComputedStyle };
}

function fenceToken(
  content: string,
  info = "mermaid",
): { type: "fence"; info: string; content: string } {
  return { type: "fence", info, content };
}

async function renderWithExtension(content: string): Promise<string> {
  registerExtension(mermaidExtension);
  const md = new MarkdownIt({ html: true })
    .use(directivePlugin)
    .use(layoutPlugin)
    .use(extensionFencePlugin);
  const env: Record<string, unknown> = {};
  const tokens = md.parse(content, env);
  await mermaidExtension.preRenderBlocks!(content, { tokens, env });
  return md.renderer.render(tokens, md.options, env);
}

describe("mermaid extension", () => {
  beforeEach(() => {
    resetExtensions();
    clearMermaidCache();
    mermaidMock.initialize.mockReset();
    mermaidMock.render.mockReset();
    mermaidMock.render.mockResolvedValue({ svg: RAW_SVG });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("detection", () => {
    it("detects mermaid fenced blocks", () => {
      expect(
        mermaidExtension.detect("```mermaid\ngraph LR\n    A-->B\n```"),
      ).toBe(true);
    });

    it("detects mermaid with brace attributes", () => {
      expect(
        mermaidExtension.detect("```mermaid {align=left}\ngraph LR\n```"),
      ).toBe(true);
    });

    it("detects valid indented, tilde, extended, spaced, and mixed-case fences", () => {
      const validFences = [
        "```mermaid\ngraph LR\n```",
        "~~~ mermaid\ngraph LR\n~~~",
        "   ````\tMERMAID {align=left}\ngraph LR\n   ````",
        "  ~~~~~mermaid\ngraph LR\n  ~~~~~",
      ];

      for (const content of validFences) {
        expect(mermaidExtension.detect(content)).toBe(true);
      }
    });

    it("does not detect non-mermaid content", () => {
      expect(mermaidExtension.detect("just plain text")).toBe(false);
      expect(mermaidExtension.detect("```js\nconst x = 1;\n```")).toBe(false);
      expect(mermaidExtension.detect("inline ```mermaid text```")).toBe(false);
      expect(mermaidExtension.detect("    ```mermaid\ngraph LR\n    ```")).toBe(
        false,
      );
      expect(mermaidExtension.detect("```mermaidish\ngraph LR\n```")).toBe(
        false,
      );
    });
  });

  describe("schema", () => {
    it("has a theme option: quiet by default, tinted and stock themes selectable", () => {
      const theme = MERMAID_OPTIONS_SCHEMA.theme;
      expect(theme.type).toBe("string");
      expect(theme.default).toBe("quiet");
      expect(theme.values).toContain("quiet");
      expect(theme.values).toContain("tinted");
      expect(theme.values).toContain("forest");
      expect(theme.values).toContain("neo-dark");
      // `base` is the theming substrate, not a selectable look (theme.ts),
      // and `app` — the pre-rename default — is retired: unset is quiet.
      expect(theme.values).not.toContain("base");
      expect(theme.values).not.toContain("app");

      const align = MERMAID_OPTIONS_SCHEMA.align;
      expect(align.type).toBe("string");
      expect(align.default).toBe("center");
      expect(align.values).toEqual(["left", "center", "right"]);
    });

    it("has maxWidth option with correct defaults", () => {
      const maxWidth = MERMAID_OPTIONS_SCHEMA.maxWidth;
      expect(maxWidth.type).toBe("number");
      expect(maxWidth.default).toBe(800);
      expect(maxWidth.min).toBe(200);
      expect(maxWidth.max).toBe(2000);
    });

    it("has fitToWidth option with correct defaults", () => {
      const fitToWidth = MERMAID_OPTIONS_SCHEMA.fitToWidth;
      expect(fitToWidth.type).toBe("boolean");
      expect(fitToWidth.default).toBe(true);
    });
  });

  describe("triggerLanguages", () => {
    it("triggers on mermaid language", () => {
      expect(mermaidExtension.triggerLanguages).toContain("mermaid");
    });
  });

  describe("renderFence", () => {
    // The pipeline always runs preRenderBlocks before renderFence
    // (extensions/registry.ts); that hook loads the renderer module and
    // fills the cache. Keep the same order here.
    async function primeRenderer() {
      await mermaidExtension.preRenderBlocks?.("", { tokens: [], env: {} });
    }

    it("returns error HTML when SVG not cached", async () => {
      await primeRenderer();
      const result = mermaidExtension.renderFence?.(
        "graph LR\n    A-->B",
        "mermaid",
        {},
      );
      expect(result).toContain("mermaid-error");
      expect(result).toContain("mermaid-error-block");
      expect(result).toContain("graph LR");
      expect(result).toContain('data-align="center"');
      expect(result).toContain("--mermaid-max-width: 800px");
    });

    it("keeps layout attributes on an error wrapper", async () => {
      await primeRenderer();
      const result = mermaidExtension.renderFence?.("graph LR", "mermaid", {
        fitToWidth: false,
        align: "right",
        maxWidth: 400,
      });
      expect(result).toContain("mermaid-error");
      expect(result).toContain('data-align="right"');
      expect(result).toContain('data-fit-to-width="false"');
      expect(result).toContain("--mermaid-max-width: 400px");
      expect(result).not.toContain("<svg");
    });
  });

  describe("pre-rendering and themes", () => {
    it("derives the dark app palette on the base theme for dark app themes", async () => {
      setAppTheme("dark");
      const source = "graph LR\n    A-->B\n";

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({
            darkMode: true,
            background: "#15171c",
          }),
        }),
      );
      expect(mermaidMock.render).toHaveBeenCalledWith(
        expect.stringMatching(/^mmd-/),
        source,
      );
    });

    it("derives the light app palette on the base theme for light app themes", async () => {
      setAppTheme("light");

      await preRenderMermaidBlocks(
        [fenceToken("graph LR\n    A-->B\n")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({
            background: "#fafafa",
          }),
        }),
      );
      expect(
        mermaidMock.initialize.mock.calls[0][0].themeVariables.darkMode,
      ).toBeUndefined();
    });

    it("passes native YAML frontmatter unchanged and renders the pinned theme clean", async () => {
      setAppTheme("dark");
      const source = [
        "---",
        "config:",
        "  theme: default",
        "---",
        "graph LR",
        "    A-->B",
        "",
      ].join("\n");

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        // The diagram pins Mermaid's stock default theme — initialized
        // CLEAN (fontSize pin only), so Mermaid's re-derivation yields the
        // pure upstream palette instead of the app palette bleeding in.
        expect.objectContaining({
          theme: "default",
          themeVariables: { fontSize: MERMAID_FONT_SIZE },
        }),
      );
      expect(mermaidMock.render.mock.calls[0][1]).toBe(source);
      expect(mermaidMock.render.mock.calls[0][1]).toContain("  theme: default");
    });

    it("reports cache-missing diagrams up front (the busy-overlay hook)", async () => {
      setAppTheme("light");
      const counts: number[] = [];
      const env = {
        onHeavyRenderWork: (count: number) => counts.push(count),
      };
      await mermaidExtension.preRenderBlocks!("", {
        tokens: [
          fenceToken("graph LR\n    A-->B\n"),
          fenceToken("graph LR\n    C-->D\n"),
        ],
        env,
      });
      // Two misses reported BEFORE the renders, so the viewer can raise
      // its overlay above them.
      expect(counts).toEqual([2]);
      expect(mermaidMock.render).toHaveBeenCalledTimes(2);

      // A re-render of cached diagrams is not heavy work — no report.
      await mermaidExtension.preRenderBlocks!("", {
        tokens: [fenceToken("graph LR\n    A-->B\n")],
        env,
      });
      expect(counts).toEqual([2]);
    });

    it("renders a native scheme pin with the scheme palette (stock pins stay clean)", async () => {
      setAppTheme("light");
      const pinned = [
        "---",
        "config:",
        "  theme: tinted",
        "---",
        "graph LR",
        "    A-->B",
        "",
      ].join("\n");

      await preRenderMermaidBlocks(
        [fenceToken(pinned)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      // A scheme pin keeps the derived palette (Mermaid only re-derives
      // registered theme names) — unlike a stock pin, which initializes
      // clean so the pinned theme's derivation stays pure.
      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({
            mainBkg: expect.any(String),
            fontSize: MERMAID_FONT_SIZE,
          }),
        }),
      );

      clearMermaidCache();
      await preRenderMermaidBlocks(
        [
          fenceToken(
            "---\nconfig:\n  theme: forest\n---\ngraph LR\n    C-->D\n",
          ),
        ],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      expect(mermaidMock.initialize).toHaveBeenLastCalledWith(
        expect.objectContaining({
          theme: "forest",
          themeVariables: { fontSize: MERMAID_FONT_SIZE },
        }),
      );
    });

    it("pre-renders parsed fence tokens instead of scanning raw markdown", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B\n";

      await mermaidExtension.preRenderBlocks!("plain text", {
        tokens: [fenceToken(source)],
        env: {},
      });

      expect(mermaidMock.render).toHaveBeenCalledWith(
        expect.stringMatching(/^mmd-/),
        source,
      );
    });

    it("keeps pre-render and fence cache keys in sync when the theme changes mid-render", async () => {
      setAppTheme("dark", "github-dark");
      registerExtension(mermaidExtension);
      const md = new MarkdownIt({ html: true })
        .use(directivePlugin)
        .use(extensionFencePlugin);
      const env: Record<string, unknown> = {};
      const source = "graph LR\n    A-->B\n";
      const tokens = md.parse("```mermaid\n" + source + "```\n", env);

      await mermaidExtension.preRenderBlocks!("", { tokens, env });

      // The theme flips after the pre-render pass but before the fence
      // renderer runs. The fence lookup must use the pass's theme snapshot —
      // reading the DOM again here used to miss the cache and render every
      // diagram as a "Mermaid rendering failed" error block (or pick up a
      // stale theme's cached SVGs).
      setAppTheme("light", "github-light");
      const html = md.renderer.render(tokens, md.options, env);

      expect(html).toContain("<svg");
      expect(html).not.toContain("mermaid-error-block");
      expect(mermaidMock.render).toHaveBeenCalledTimes(1);
    });

    it("derives mainBkg from --mermaid-main-bkg when the viewer defines it", async () => {
      setAppTheme("light", "nord-light", "#D8DEE9");

      await preRenderMermaidBlocks(
        [fenceToken("graph LR\n    A-->B\n")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({
            mainBkg: "#D8DEE9",
            primaryColor: "#D8DEE9",
            fontSize: MERMAID_FONT_SIZE,
          }),
        }),
      );
    });

    it("derives the palette from the viewer tokens with the pinned label font size", async () => {
      setAppTheme("light", "github-light");

      await preRenderMermaidBlocks(
        [fenceToken("graph LR\n    A-->B\n")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      // No --mermaid-main-bkg: the node fill derives from --bg-secondary.
      // (Empty token reads fall back to the built-in light skin — see
      // theme.ts's FALLBACK_TOKENS.)
      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          themeVariables: expect.objectContaining({
            background: "#fafafa",
            mainBkg: "#ffffff",
            textColor: "#2d2d2d",
            fontSize: MERMAID_FONT_SIZE,
          }),
        }),
      );
    });

    it("keeps the pinned label font size for dark themes", async () => {
      setAppTheme("dark", "github-dark", "#D8DEE9");

      await preRenderMermaidBlocks(
        [fenceToken("graph LR\n    A-->B\n")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          themeVariables: expect.objectContaining({
            fontSize: MERMAID_FONT_SIZE,
            // Dark themes feed the app palette to the scale tokens
            // (pie/mindmap/sankey readability on dark backgrounds).
            cScale0: expect.any(String),
            cScaleLabel0: expect.any(String),
            pie1: expect.any(String),
            pieStrokeColor: "none",
          }),
          // Sankey links must not multiply-blend into dark fields.
          themeCSS: expect.stringContaining("mix-blend-mode: normal"),
        }),
      );
    });

    it("pins the same label font size in the config and the stylesheet", async () => {
      setAppTheme("light");

      await preRenderMermaidBlocks(
        [fenceToken("graph LR\n    A-->B\n")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      // The stylesheet specifies the size on the <foreignObject> label roots,
      // which is what label measurement sees before Mermaid's injected
      // diagram stylesheet resolves. If the config's root rule and this rule
      // ever disagree, labels are measured at one size and painted at another
      // and get clipped — so both sides read one constant.
      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          themeVariables: expect.objectContaining({
            fontSize: MERMAID_FONT_SIZE,
          }),
        }),
      );
      expect(MERMAID_FONT_SIZE).toBe("16px");
      expect(MERMAID_STYLES).toContain(`font-size: ${MERMAID_FONT_SIZE};`);
    });

    it("remaps sankey to the theme-derived palette in the viewer", async () => {
      setAppTheme("light");
      const source = "sankey-beta\n    A --> B\n";
      mermaidMock.render.mockResolvedValue({
        svg: '<svg viewBox="0 0 20 20" width="20" height="20"><rect fill="#4e79a7" width="5" height="5"/></svg>',
      });

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      const html = renderMermaid(source, {});

      // Sankey's renderer hard-codes d3's Tableau10 — remapped to the
      // scheme's FILL palette (sankey nodes carry their names; the default
      // quiet band, no --accent set so the derivation falls back to the
      // built-in skin accent).
      const fills = deriveFillPalette("#e94560", "#fafafa", false, "quiet");
      expect(html).toContain(fills[0]);
      expect(html).not.toContain("#4e79a7");
    });

    it("gives Nord Light its own SVG cache separate from other light themes", async () => {
      setAppTheme("light", "github-light");
      const source = "graph LR\n    A-->B\n";

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      expect(mermaidMock.render).toHaveBeenCalledTimes(1);

      clearMermaidCache();
      setAppTheme("light", "nord-light", "#D8DEE9");

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      expect(mermaidMock.render).toHaveBeenCalledTimes(2);
    });
  });

  describe("directive and fence options", () => {
    it("merges positional directives with fence overrides", async () => {
      setAppTheme("light");
      const content = [
        "<!-- mermaid: align=left maxWidth=600 fitToWidth=false -->",
        "```mermaid {align=right maxWidth=300 fitToWidth=true}",
        "graph LR",
        "    A-->B",
        "```",
        "```mermaid",
        "graph LR",
        "    C-->D",
        "```",
      ].join("\n");

      const html = await renderWithExtension(content);
      const wrappers = [
        ...html.matchAll(/<div[^>]*class="mermaid-block"[^>]*>/g),
      ];

      expect(wrappers).toHaveLength(2);
      expect(wrappers[0][0]).toContain('data-align="right"');
      expect(wrappers[0][0]).not.toContain('data-fit-to-width="false"');
      expect(wrappers[0][0]).toContain("--mermaid-max-width: 300px");
      expect(wrappers[1][0]).toContain('data-align="left"');
      expect(wrappers[1][0]).toContain('data-fit-to-width="false"');
      expect(wrappers[1][0]).toContain("--mermaid-max-width: 600px");
      expect(wrappers[0][0]).toContain('data-line="2"');
      expect(wrappers[1][0]).toContain('data-line="6"');
    });

    it("selects a stock Mermaid theme from fence attributes (clean, unmodified)", async () => {
      setAppTheme("light");
      const content = [
        "```mermaid {theme=forest align=left}",
        "graph LR",
        "    A-->B",
        "```",
      ].join("\n");

      const html = await renderWithExtension(content);

      expect(html).toContain('data-align="left"');
      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          theme: "forest",
          // Stock themes carry only the label font-size pin — the app
          // palette must not bleed into Mermaid's re-derived theme.
          themeVariables: { fontSize: MERMAID_FONT_SIZE },
        }),
      );
      expect(mermaidMock.render.mock.calls[0][1]).toBe("graph LR\n    A-->B\n");
    });

    it("applies a document-level mermaid theme directive to following diagrams", async () => {
      setAppTheme("light");
      const content = [
        "<!-- mermaid: theme=forest -->",
        "```mermaid",
        "graph LR",
        "    A-->B",
        "```",
        "<!-- mermaid: !theme -->",
        "```mermaid",
        "graph LR",
        "    C-->D",
        "```",
      ].join("\n");

      await renderWithExtension(content);

      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          theme: "forest",
          themeVariables: { fontSize: MERMAID_FONT_SIZE },
        }),
      );
      // `!theme` resets to the default `app` (base + derived palette).
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ theme: "base" }),
      );
    });
  });

  describe("cache and natural sizing", () => {
    it("uses exact source keys and unique Mermaid render ids", async () => {
      setAppTheme("light");
      const first = "graph LR\nAa\n";
      const second = "graph LR\nBB\n";

      await preRenderMermaidBlocks(
        [fenceToken(first), fenceToken(second)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.render).toHaveBeenCalledTimes(2);
      expect(mermaidMock.render.mock.calls[0][0]).toMatch(/^mmd-\d+$/);
      expect(mermaidMock.render.mock.calls[1][0]).toMatch(/^mmd-\d+$/);
      expect(mermaidMock.render.mock.calls[0][0]).not.toBe(
        mermaidMock.render.mock.calls[1][0],
      );
      expect(mermaidMock.render.mock.calls[0][1]).toBe(first);
      expect(mermaidMock.render.mock.calls[1][1]).toBe(second);
    });

    it("caches raw SVG independently of host layout options", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B\n";

      await preRenderMermaidBlocks(
        [
          fenceToken(
            source,
            "mermaid {align=left maxWidth=300 fitToWidth=false}",
          ),
        ],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      await preRenderMermaidBlocks(
        [
          fenceToken(
            source,
            "mermaid {align=right maxWidth=1200 fitToWidth=true}",
          ),
        ],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.render).toHaveBeenCalledOnce();
    });

    it("creates a fresh raw SVG when the app theme changes", async () => {
      const { getAttribute } = setAppTheme("light");
      const source = "graph LR\n    A-->B\n";
      const tokens = [fenceToken(source)];

      await preRenderMermaidBlocks(tokens, {}, MERMAID_OPTIONS_SCHEMA);
      getAttribute.mockImplementation((attr: string) =>
        attr === "data-theme-id" ? "github-dark" : "dark",
      );
      await preRenderMermaidBlocks(tokens, {}, MERMAID_OPTIONS_SCHEMA);

      expect(mermaidMock.render).toHaveBeenCalledTimes(2);
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({ background: "#fafafa" }),
        }),
      );
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({ background: "#15171c" }),
        }),
      );
    });

    it("serializes overlapping passes and keeps each pass theme-scoped", async () => {
      const { getAttribute } = setAppTheme("light");
      const source = "graph LR\n    A-->B\n";
      let releaseFirstRender!: () => void;
      let resolveFirstRenderStarted!: () => void;
      let activeRenders = 0;
      let maximumActiveRenders = 0;
      const firstRenderStarted = new Promise<void>((resolve) => {
        resolveFirstRenderStarted = resolve;
      });
      const firstRenderGate = new Promise<void>((resolve) => {
        releaseFirstRender = resolve;
      });

      mermaidMock.render.mockImplementation(async () => {
        activeRenders += 1;
        maximumActiveRenders = Math.max(maximumActiveRenders, activeRenders);
        resolveFirstRenderStarted();
        await firstRenderGate;
        activeRenders -= 1;
        return { svg: RAW_SVG };
      });

      const firstPass = preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      await firstRenderStarted;

      getAttribute.mockImplementation((attr: string) =>
        attr === "data-theme-id" ? "github-dark" : "dark",
      );
      const secondPass = preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.render).toHaveBeenCalledOnce();
      releaseFirstRender();
      await Promise.all([firstPass, secondPass]);

      expect(maximumActiveRenders).toBe(1);
      expect(mermaidMock.render).toHaveBeenCalledTimes(2);
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({ background: "#fafafa" }),
        }),
      );
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          theme: "base",
          themeVariables: expect.objectContaining({ background: "#15171c" }),
        }),
      );
      expect(renderMermaid(source, {})).not.toContain("mermaid-error");
    });

    it("isolates Mermaid render failures to the failed diagram", async () => {
      setAppTheme("light");
      const failedSource = "graph LR\n    A-->B\n";
      const successfulSource = "graph LR\n    C-->D\n";
      mermaidMock.render.mockRejectedValueOnce(new Error("render failed"));

      await preRenderMermaidBlocks(
        [fenceToken(failedSource), fenceToken(successfulSource)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(renderMermaid(failedSource, {})).toContain("mermaid-error");
      expect(renderMermaid(successfulSource, {})).toContain("<svg");
      expect(mermaidMock.render).toHaveBeenCalledTimes(2);
    });

    it("initializes Mermaid with suppressErrorRendering", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B\n";

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({ suppressErrorRendering: true }),
      );
    });

    it("removes a failed render's leftover temp nodes without sweeping siblings", async () => {
      const leftoverDiv = { remove: vi.fn() };
      const leftoverIframe = { remove: vi.fn() };
      const querySelectorAll = vi.fn(() => [{ remove: vi.fn() }]);
      const getElementById = vi.fn((id: string) => {
        // Mermaid mirrors the render id (`mmd-0` after clearMermaidCache) as
        // `div#dmmd-0` / `iframe#immd-0`.
        if (id === "dmmd-0") return leftoverDiv;
        if (id === "immd-0") return leftoverIframe;
        return null;
      });
      vi.stubGlobal("document", {
        documentElement: { getAttribute: () => "light" },
        getElementById,
        querySelectorAll,
      });
      mermaidMock.render.mockRejectedValueOnce(new Error("render failed"));

      await preRenderMermaidBlocks(
        [fenceToken("graph LR\n    A-->B\n")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(getElementById).toHaveBeenCalledWith("dmmd-0");
      expect(getElementById).toHaveBeenCalledWith("immd-0");
      expect(leftoverDiv.remove).toHaveBeenCalled();
      expect(leftoverIframe.remove).toHaveBeenCalled();
      // Cleanup is scoped to the failing render's own temp containers
      // (never a blanket sweep of every leftover).
      expect(querySelectorAll).not.toHaveBeenCalled();
    });

    it("isolates Mermaid initialization failures to the failed diagram", async () => {
      setAppTheme("light");
      const failedSource = "graph LR\n    A-->B\n";
      const successfulSource = "graph LR\n    C-->D\n";
      mermaidMock.initialize.mockImplementationOnce(() => {
        throw new Error("initialize failed");
      });

      await preRenderMermaidBlocks(
        [fenceToken(failedSource), fenceToken(successfulSource)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(renderMermaid(failedSource, {})).toContain("mermaid-error");
      expect(renderMermaid(successfulSource, {})).toContain("<svg");
      expect(mermaidMock.render).toHaveBeenCalledOnce();
    });

    it("namespaces IDs and local references for each SVG wrapper", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B\n";
      const referencedSvg = [
        '<svg id="diagram" aria-labelledby="title" aria-describedby="desc">',
        "<style>#diagram .node { fill: #fff; } .node text { fill: #333; }</style>",
        '<defs><marker id="arrow"><path /></marker></defs>',
        '<title id="title">arrow</title>',
        '<desc id="desc">description</desc>',
        '<use href="#arrow" xlink:href="#title" style="fill: url(#arrow)" />',
        '<path marker-end="url(#arrow)">arrow</path>',
        '<text aria-label="arrow title">arrow title</text>',
        "<text>url(#arrow)</text>",
        "</svg>",
      ].join("");
      mermaidMock.render.mockResolvedValue({ svg: referencedSvg });

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      const first = renderMermaid(source, {});
      const second = renderMermaid(source, {});

      expect(first).toContain('id="mmd-svg-0-diagram"');
      expect(first).toContain('id="mmd-svg-0-arrow"');
      expect(first).toContain('href="#mmd-svg-0-arrow"');
      expect(first).toContain('xlink:href="#mmd-svg-0-title"');
      expect(first).toContain("url(#mmd-svg-0-arrow)");
      expect(first).toContain('aria-labelledby="mmd-svg-0-title"');
      expect(first).toContain('aria-describedby="mmd-svg-0-desc"');
      expect(first).toContain(
        "#mmd-svg-0-diagram .node { fill: #fff; } .node text { fill: #333; }",
      );
      expect(first).toContain('aria-label="arrow title"');
      expect(first).toContain(">arrow title</text>");
      expect(first).toContain(">url(#arrow)</text>");
      expect(first).not.toContain("mmd-svg-1-");

      expect(second).toContain('id="mmd-svg-1-diagram"');
      expect(second).toContain('href="#mmd-svg-1-arrow"');
      expect(second).toContain("url(#mmd-svg-1-arrow)");
      expect(second).toContain('aria-labelledby="mmd-svg-1-title"');
      expect(second).not.toContain("mmd-svg-0-");
    });

    it("rewrites compact style selectors that butt against a declaration block", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B\n";
      // Mermaid serializes its <style> CSS compactly, so id selectors are
      // followed directly by `{`. The root rule carries the diagram's
      // font-family/font-size/fill and must follow the renamed id — if it is
      // orphaned, labels render at whatever the engine inherits into
      // <foreignObject> instead of the size the layout was measured at.
      const compactSvg = [
        '<svg id="diagram" viewBox="0 0 10 10">',
        "<style>#diagram{font-family:inherit;font-size:16px;fill:#333;}" +
          "#diagram .label{color:#333;}</style>",
        '<rect id="node" />',
        "</svg>",
      ].join("");
      mermaidMock.render.mockResolvedValue({ svg: compactSvg });

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      const out = renderMermaid(source, {});

      expect(out).toContain(
        "#mmd-svg-0-diagram{font-family:inherit;font-size:16px;fill:#333;}",
      );
      expect(out).toContain("#mmd-svg-0-diagram .label{color:#333;}");
      // Invariant: no pre-rename id selector may survive in the style block.
      expect(out).not.toMatch(/#diagram(?![\w-])/);
      expect(out).not.toMatch(/#node(?![\w-])/);
    });

    it("normalizes responsive SVG dimensions only for natural-size wrappers", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B\n";
      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      const natural = renderMermaid(source, {
        align: "left",
        maxWidth: 300,
        fitToWidth: false,
      });
      const responsive = renderMermaid(source, {
        align: "center",
        maxWidth: 800,
        fitToWidth: true,
      });

      expect(natural).toContain('data-fit-to-width="false"');
      expect(natural).toContain('data-align="left"');
      expect(natural).toContain("--mermaid-max-width: 300px");
      expect(natural).toContain('width="640"');
      expect(natural).toContain('height="320"');
      expect(natural).not.toContain("max-width: 640px");
      expect(responsive).toContain('width="100%"');
      expect(responsive).toContain("max-width: 640px");
    });
  });

  describe("render width (container-sized diagrams)", () => {
    it("classifies gantt sources as container-sized", () => {
      expect(isContainerSizedDiagram("gantt\n    title Plan\n")).toBe(true);
      expect(isContainerSizedDiagram("  gantt\n")).toBe(true);
      // Mermaid's own detection strips frontmatter and init directives before
      // matching the leading keyword — see the detectType agreement test.
      expect(
        isContainerSizedDiagram(
          "---\nconfig:\n  gantt:\n    useWidth: 400\n---\ngantt\n",
        ),
      ).toBe(true);
      expect(
        isContainerSizedDiagram("%%{init: {'theme':'forest'}}%%\ngantt\n"),
      ).toBe(true);
      expect(isContainerSizedDiagram("%% note\n\ngantt\n")).toBe(true);
    });

    it("classifies content-sized families as width-independent", () => {
      expect(isContainerSizedDiagram("graph LR\n    A-->B\n")).toBe(false);
      expect(
        isContainerSizedDiagram(
          "---\nconfig:\n  theme: forest\n---\ngraph TD\n    F-->G\n",
        ),
      ).toBe(false);
      expect(isContainerSizedDiagram("sequenceDiagram\n    A->>B: hi\n")).toBe(
        false,
      );
      expect(isContainerSizedDiagram("flowchart TD\n  gantt\n")).toBe(false);
    });

    it("fits the diagram to the column by default", () => {
      // No #viewer-content -> the built-in column fallback (800px).
      expect(diagramRenderWidth({ maxWidth: 800, fitToWidth: true })).toBe(800);
      expect(diagramRenderWidth({ maxWidth: 300, fitToWidth: true })).toBe(300);
      // Wider than the column: built at the column, not scaled down later.
      expect(diagramRenderWidth({ maxWidth: 1200, fitToWidth: true })).toBe(
        800,
      );
      expect(diagramRenderWidth({})).toBe(800);
    });

    it("builds natural-size diagrams for the requested maxWidth", () => {
      expect(diagramRenderWidth({ maxWidth: 1200, fitToWidth: false })).toBe(
        1200,
      );
      expect(diagramRenderWidth({ maxWidth: 400, fitToWidth: false })).toBe(
        400,
      );
    });

    it("measures the column from the live viewer so custom themes win", () => {
      vi.stubGlobal("document", {
        getElementById: (id: string) =>
          id === "viewer-content" ? { id } : null,
      });
      vi.stubGlobal("getComputedStyle", () => ({ maxWidth: "1000px" }));

      expect(diagramRenderWidth({ maxWidth: 1200, fitToWidth: true })).toBe(
        1000,
      );
      expect(diagramRenderWidth({ maxWidth: 700, fitToWidth: true })).toBe(700);
    });

    it("pins gantt.useWidth to the diagram display width", async () => {
      setAppTheme("light");
      await preRenderMermaidBlocks(
        [fenceToken("gantt\n    title Plan\n")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenLastCalledWith(
        expect.objectContaining({ gantt: { useWidth: 800 } }),
      );
    });

    it("pins gantt.useWidth to maxWidth for natural-size diagrams", async () => {
      setAppTheme("light");
      await preRenderMermaidBlocks(
        [
          fenceToken(
            "gantt\n    title Plan\n",
            "mermaid {fitToWidth=false maxWidth=1200}",
          ),
        ],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.initialize).toHaveBeenLastCalledWith(
        expect.objectContaining({ gantt: { useWidth: 1200 } }),
      );
    });

    it("rebuilds container-sized diagrams when the render width changes", async () => {
      setAppTheme("light");
      const source = "gantt\n    title Plan\n";

      await preRenderMermaidBlocks(
        [fenceToken(source, "mermaid {maxWidth=400}")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      await preRenderMermaidBlocks(
        [fenceToken(source, "mermaid {maxWidth=800}")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.render).toHaveBeenCalledTimes(2);
    });

    it("reuses a container-sized render when only alignment changes", async () => {
      setAppTheme("light");
      const source = "gantt\n    title Plan\n";

      await preRenderMermaidBlocks(
        [fenceToken(source, "mermaid {align=left maxWidth=400}")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      await preRenderMermaidBlocks(
        [fenceToken(source, "mermaid {align=right maxWidth=400}")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      expect(mermaidMock.render).toHaveBeenCalledOnce();
    });

    it("keeps pre-render and fence cache keys in sync for gantt", async () => {
      setAppTheme("light");

      const html = await renderWithExtension(
        "```mermaid {maxWidth=400}\ngantt\n    title Plan\n```\n",
      );

      expect(html).not.toContain("mermaid-error-block");
      expect(html).toContain('class="mermaid-block"');
      expect(mermaidMock.render).toHaveBeenCalledOnce();
    });

    it("keeps pre-render and fence cache keys in sync when a layout cell scales a gantt", async () => {
      setAppTheme("light");

      // The cell's scale=2 doubles the gantt's layout width (maxWidth 800 →
      // 1600); overflow=scroll makes the host build at exactly maxWidth
      // (fitToWidth=false) instead of capping at the viewer column. The
      // pre-render pass must resolve that width from the same cell-adjusted
      // options as the fence renderer or the fence lookup misses the
      // pre-rendered SVG and degrades to an error block.
      const html = await renderWithExtension(
        [
          "::: {cols=1 scale=2 overflow=scroll}",
          "```mermaid",
          "gantt",
          "    title Plan",
          "```",
          ":::",
        ].join("\n"),
      );

      expect(html).not.toContain("mermaid-error-block");
      expect(html).toContain('class="md-layout-cell"');
      expect(html).toContain('data-fit-to-width="false"');
      expect(html).toContain("--mermaid-max-width: 1600px");
      expect(mermaidMock.render).toHaveBeenCalledOnce();
    });
  });

  describe("renderMermaidSvgForExport", () => {
    it("returns a normalized SVG with explicit width/height and namespaced ids", async () => {
      setAppTheme("dark");
      mermaidMock.render.mockResolvedValue({
        svg: '<svg id="diagram" width="100%" height="auto" style="max-width: 640px;" viewBox="0 0 640 320"><rect id="box" width="10" height="10"/></svg>',
      });

      const svg = await renderMermaidSvgForExport("graph LR\n    A-->B");

      expect(svg).toContain('width="640"');
      expect(svg).toContain('height="320"');
      expect(svg).not.toContain("max-width: 640px");
      expect(svg).toContain('id="mmd-exp-0-diagram"');
      expect(svg).toContain('id="mmd-exp-0-box"');
    });

    it("exports app-themed diagrams with the document's themes — the light form", async () => {
      setAppTheme("dark");

      await renderMermaidSvgForExport("graph LR\n    A-->B");

      // The document's themes are kept, but the schemes derive from the
      // FIXED light skin: a dark-editor export must print like a
      // light-editor one (deterministic, printer-friendly).
      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          theme: "base",
          // Labels render with the viewer's HTML layout and are rewritten
          // to measured <text> by convertForeignObjectLabels afterwards —
          // Mermaid's htmlLabels:false text dialect misplaces node labels.
          htmlLabels: true,
          fontFamily: "'trebuchet ms', verdana, arial, sans-serif",
          themeVariables: expect.objectContaining({
            background: "#fafafa",
            fontSize: MERMAID_FONT_SIZE,
          }),
        }),
      );
      expect(mermaidMock.render).toHaveBeenCalledWith(
        expect.stringMatching(/^mmd-export-/),
        "graph LR\n    A-->B",
      );
    });

    it("exports schemes in the app theme's accent family — surfaces stay light", async () => {
      mermaidMock.render.mockResolvedValue({ svg: RAW_SVG });

      setAppTheme("dark", "green-dark", undefined, "#22aa44");
      await renderMermaidSvgForExport("graph LR\n    A-->P", {
        theme: "tinted",
      });
      const greenVars =
        mermaidMock.initialize.mock.calls.at(-1)![0].themeVariables;

      setAppTheme("light", "red-light", undefined, "#e94560");
      await renderMermaidSvgForExport("graph LR\n    A-->Q", {
        theme: "tinted",
      });
      const redVars =
        mermaidMock.initialize.mock.calls.at(-1)![0].themeVariables;

      // The theme's color family travels to paper: tinted boxes follow
      // the theme's accent hue, not the built-in skin's (the "red boxes in
      // a green theme's export" regression).
      expect(greenVars.primaryColor).not.toBe(redVars.primaryColor);
      // …while surfaces stay the fixed light skin, whatever the app theme:
      // print never solves fills against a dark page.
      expect(greenVars.background).toBe("#fafafa");
      expect(redVars.background).toBe("#fafafa");
    });

    it("renders fully neutrally when the export option is off", async () => {
      setAppTheme("dark");

      await renderMermaidSvgForExport("graph LR\n    A-->B", {
        documentThemes: false,
      });

      expect(mermaidMock.initialize).toHaveBeenLastCalledWith(
        expect.objectContaining({
          theme: "default",
          themeVariables: { fontSize: MERMAID_FONT_SIZE },
        }),
      );
    });

    it("honors an explicitly pinned theme in the export too", async () => {
      setAppTheme("light");

      await renderMermaidSvgForExport("graph LR\n    A-->B", {
        theme: "forest",
      });
      await renderMermaidSvgForExport("graph LR\n    A-->C");
      await renderMermaidSvgForExport("graph LR\n    A-->D", {
        documentThemes: false,
      });

      // Pinned: stock forest, unmodified — the export option does not
      // override Mermaid-native author intent. The unpinned diagram follows
      // the document's themes (the implicit quiet). Off flattens everything,
      // pins included: a fully neutral artifact.
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          theme: "forest",
          themeVariables: { fontSize: MERMAID_FONT_SIZE },
        }),
      );
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ theme: "base" }),
      );
      expect(mermaidMock.initialize).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          theme: "default",
          themeVariables: { fontSize: MERMAID_FONT_SIZE },
        }),
      );
    });

    it("remaps sankey's hard-coded d3 palette to the document's themes or the fixed export palette", async () => {
      setAppTheme("light");
      mermaidMock.render.mockResolvedValue({
        svg:
          '<svg viewBox="0 0 20 20" width="20" height="20">' +
          '<rect fill="#4e79a7" width="5" height="5"/>' +
          '<rect fill="#f28e2c" width="5" height="5"/></svg>',
      });

      // Fully neutral exports map to the same fixed palette the exported
      // Vega charts use — never the editor's theme.
      const neutral = await renderMermaidSvgForExport(
        "sankey-beta\n    A --> B",
        { documentThemes: false },
      );
      expect(neutral).toContain(FALLBACK_CATEGORY[0]);
      expect(neutral).toContain(FALLBACK_CATEGORY[1]);
      // …while the default (the document's themes kept) maps to the scheme's
      // fill palette, from the fixed light skin.
      const kept = await renderMermaidSvgForExport("sankey-beta\n    A --> C");
      const fills = schemePalette(false, "quiet", true);
      expect(kept).toContain(fills[0]);
      expect(kept).toContain(fills[1]);
      expect(kept).not.toContain("#4e79a7");
      expect(kept).not.toContain("#f28e2c");
    });

    it("keeps sankey's palette untouched for pinned stock themes", async () => {
      setAppTheme("light");
      mermaidMock.render.mockResolvedValue({
        svg: '<svg viewBox="0 0 20 20" width="20" height="20"><rect fill="#4e79a7" width="5" height="5"/></svg>',
      });

      const svg = await renderMermaidSvgForExport("sankey-beta\n    A --> B", {
        theme: "forest",
      });

      expect(svg).toContain("#4e79a7");
    });

    it("materializes font-family as presentation attributes on text shapes", async () => {
      setAppTheme("light");
      mermaidMock.render.mockResolvedValue({
        svg: '<svg viewBox="0 0 100 50" width="100" height="50"><style>.label { font-family: inherit; }</style><text class="label"><tspan>Hello</tspan></text></svg>',
      });

      const svg = await renderMermaidSvgForExport("graph LR\n    A-->B");

      // `inherit` is meaningless in a standalone SVG.
      expect(svg).not.toMatch(/font-family:\s*inherit\b/);
      expect(svg).toContain(
        "font-family: 'trebuchet ms', verdana, arial, sans-serif",
      );
      // Presentation attributes survive LibreOffice svgio and usvg, which
      // don't reliably apply Mermaid's class/descendant CSS to <text>.
      expect(svg).toMatch(/<text[^>]+font-family="/);
      expect(svg).toMatch(/<tspan[^>]+font-family="/);
    });

    it("does not override an explicit font-family already on a text shape", async () => {
      setAppTheme("light");
      mermaidMock.render.mockResolvedValue({
        svg: '<svg viewBox="0 0 100 50" width="100" height="50"><text font-family="monospace">Hi</text></svg>',
      });

      const svg = await renderMermaidSvgForExport("graph LR\n    A-->B");

      expect(svg).toContain('font-family="monospace"');
      expect(svg).not.toContain("trebuchet");
    });

    it("caches the raw SVG across calls without re-rendering", async () => {
      setAppTheme("light");
      mermaidMock.render.mockResolvedValue({
        svg: '<svg viewBox="0 0 640 320" width="640" height="320"><rect id="box" width="10" height="10"/></svg>',
      });
      const source = "graph LR\n    A-->B";

      const first = await renderMermaidSvgForExport(source);
      const second = await renderMermaidSvgForExport(source);

      expect(mermaidMock.render).toHaveBeenCalledTimes(1);
      // Namespacing is applied per call so each embed is unique.
      expect(first).toContain("mmd-exp-0-box");
      expect(second).toContain("mmd-exp-1-box");
    });

    it("keeps the export cache separate from the viewer cache even in the same theme", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B";

      await preRenderMermaidBlocks(
        [fenceToken(source)],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );
      await renderMermaidSvgForExport(source);

      expect(mermaidMock.render).toHaveBeenCalledTimes(2);
    });

    it("re-initializes the viewer config after an export render", async () => {
      setAppTheme("light");
      const source = "graph LR\n    A-->B";

      await renderMermaidSvgForExport(source);
      await preRenderMermaidBlocks(
        [fenceToken("graph TB\n    C-->D")],
        {},
        MERMAID_OPTIONS_SCHEMA,
      );

      const configs = mermaidMock.initialize.mock.calls.map((c) => c[0]);
      expect(configs[0]).toMatchObject({ htmlLabels: true });
      expect(configs[1]).toMatchObject({ fontFamily: "inherit" });
    });

    it("throws when Mermaid fails to render", async () => {
      setAppTheme("light");
      mermaidMock.render.mockRejectedValue(new Error("bad diagram"));

      await expect(renderMermaidSvgForExport("nonsense")).rejects.toThrow(
        /bad diagram/,
      );
    });
  });

  describe("feature detector", () => {
    it("registers mermaid detector", () => {
      // The detector is registered via side-effect import.
      expect(mermaidExtension.featureDetectors?.()).toBeDefined();
    });
  });
});
