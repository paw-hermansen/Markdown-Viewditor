import type { FenceOptionSchema } from "../types";
import { SOURCE_OPTION } from "../fence-options";
import { MERMAID_THEME_OPTION_VALUES } from "./theme";

/**
 * Fence/directive options for mermaid diagrams. Lives in its own module so
 * consumers that only need the schema (e.g. the ODT exporter) don't pull in
 * the renderer or its side effects.
 */
export const MERMAID_OPTIONS_SCHEMA: FenceOptionSchema = {
  source: SOURCE_OPTION,
  align: {
    type: "string",
    default: "center",
    values: ["left", "center", "right"],
    description: "Diagram alignment",
  },
  maxWidth: {
    type: "number",
    default: 800,
    min: 200,
    max: 2000,
    description: "Max container width in px",
  },
  fitToWidth: {
    type: "boolean",
    default: true,
    description:
      "Scale diagram to fit container width (false = show at full size with scrollbars)",
  },
  theme: {
    type: "string",
    default: "quiet",
    values: [...MERMAID_THEME_OPTION_VALUES],
    description:
      "Diagram theme: 'quiet' (default) and 'tinted' derive from the app theme (custom themes included); 'paper', 'charcoal', 'ocean', 'nord', … are self-contained fixed themes; a stock name renders that Mermaid theme unmodified",
  },
};
