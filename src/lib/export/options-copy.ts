/**
 * Shared export-dialog copy for the neutral-document exporters (ODT and
 * DOCX): the same five option groups (frontmatter card, math
 * rasterization, SVG rasterization, diagram themes, raster resolution)
 * with only the option ids, engine-semantics hints and the SVG default
 * differing per engine — those arrive as parameters; the shared structure
 * and copy live here once.
 *
 * Keep this module a leaf (types only, no exporter imports): like
 * `option-ids.ts` it must not pull exporter code into the entry bundle.
 */
import type { ExportContext, OptionDef, OptionGroup } from "./types";

/** The five option ids of one neutral-document exporter. */
export interface NeutralDocumentOptionIds {
  includeFrontmatter: string;
  rasterizeMath: string;
  rasterizeSvg: string;
  diagramThemes: string;
  rasterResolution: string;
}

/**
 * The engine-specific half of the shared dialog copy: where ODT and DOCX
 * differ (their math models, SVG handling, raster defaults), the caller
 * supplies the wording and the behavior.
 */
export interface NeutralDocumentOptionCopy {
  /** The SVG group's heading — each engine names its asset mix differently. */
  svgGroupLabel: string;
  /** What rasterizing math means for this engine (MathML vs OMML). */
  mathHint: string;
  /** What rasterizing SVG/diagrams means for this engine. */
  svgHint: string;
  /** Recommended default of the SVG rasterization toggle (DOCX: PNG-only, on). */
  svgDefault: boolean;
  /** What the raster resolution shapes in this engine. */
  resolutionHint: string;
  /**
   * When to grey out the resolution picker (ODT: inert while nothing
   * rasterizes; DOCX omits this — its SVG PNG fallback is always
   * rasterized, so the resolution never goes inert).
   */
  resolutionDisabledWhen?: (current: Record<string, unknown>) => boolean;
}

/** Engine-independent hint shared by both dialogs. */
const FRONTMATTER_HINT =
  "Show the frontmatter or skill card at the top of the exported document.";
/** Engine-independent hint shared by both dialogs. */
const DIAGRAM_THEMES_HINT =
  "On (default): diagrams export as the document resolves them — pinned themes as pinned, the quiet/tinted schemes in the theme's light form. Off: fully neutral document — Mermaid diagrams render in Mermaid's light default theme, Vega-Lite charts in a neutral light palette.";

const RESOLUTION_CHOICES: NonNullable<OptionDef["choices"]> = [
  { value: 1, label: "1× (96 DPI)" },
  { value: 2, label: "2× (192 DPI) (default)" },
  { value: 3, label: "3× (288 DPI)" },
  { value: 4, label: "4× (384 DPI)" },
];

/** Build the five shared option groups for one neutral-document exporter. */
export function neutralDocumentOptionGroups(args: {
  ctx: ExportContext;
  ids: NeutralDocumentOptionIds;
  copy: NeutralDocumentOptionCopy;
}): OptionGroup[] {
  const { ctx, ids, copy } = args;
  return [
    {
      id: "frontmatter",
      label: "Frontmatter",
      options: [
        {
          id: ids.includeFrontmatter,
          label: "Include frontmatter card",
          hint: FRONTMATTER_HINT,
          kind: "toggle",
          value: true,
          disabledWhen: () => ctx.frontmatter === null,
        },
      ],
    },
    {
      id: "math",
      label: "Math formulas",
      options: [
        {
          id: ids.rasterizeMath,
          label: "Rasterize as PNG images",
          hint: copy.mathHint,
          kind: "toggle",
          value: false,
        },
      ],
    },
    {
      id: "svg",
      label: copy.svgGroupLabel,
      options: [
        {
          id: ids.rasterizeSvg,
          label: "Rasterize as PNG images",
          hint: copy.svgHint,
          kind: "toggle",
          value: copy.svgDefault,
        },
      ],
    },
    {
      id: "diagram-themes",
      label: "Diagram themes",
      options: [
        {
          id: ids.diagramThemes,
          label: "Keep the document's diagram themes",
          hint: DIAGRAM_THEMES_HINT,
          kind: "toggle",
          value: true,
        },
      ],
    },
    {
      id: "resolution",
      label: "Image resolution",
      options: [
        {
          id: ids.rasterResolution,
          label: "Resolution",
          hint: copy.resolutionHint,
          kind: "select",
          value: 2,
          choices: [...RESOLUTION_CHOICES],
          ...(copy.resolutionDisabledWhen
            ? { disabledWhen: copy.resolutionDisabledWhen }
            : {}),
        },
      ],
    },
  ];
}
