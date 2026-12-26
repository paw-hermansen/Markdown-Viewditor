/**
 * Mermaid keyword lists — for *source* highlighting (the mermaid extension
 * renders the diagrams themselves; this grammar colors the fence source shown
 * by `{source}` and by error fallbacks).
 *
 * Source: Mermaid documentation — "Diagram types" plus the syntax pages for
 * flowchart, sequence, class, state, er, gantt, pie, journey and mindmap
 * (mermaid.ai/docs), checked 2026-12-26. New diagram types keep appearing
 * (`kanban`, `radar`, …); unknown families degrade to the common layer.
 */

export const MERMAID_DIAGRAM_TYPES =
  "stateDiagram-v2 stateDiagram sequenceDiagram requirementDiagram quadrantChart classDiagram gitGraph flowchart mindmap journey timeline graph gantt C4Context C4Container C4Component C4Dynamic C4Deployment pie";

export const MERMAID_COMMON_KEYWORDS =
  "title accTitle accDescr classDef class interface abstract style linkStyle click subgraph end direction";

export const MERMAID_SEQUENCE_KEYWORDS =
  "participant actor activate deactivate alt else opt loop par critical break rect note over autonumber box";

export const MERMAID_GANTT_KEYWORDS =
  "dateFormat axisFormat excludes todayMarker section today";

export const MERMAID_STATE_KEYWORDS = "state";

export const MERMAID_PIE_KEYWORDS = "showData";

export const MERMAID_KEYWORDS = [
  MERMAID_DIAGRAM_TYPES,
  MERMAID_COMMON_KEYWORDS,
  MERMAID_SEQUENCE_KEYWORDS,
  MERMAID_GANTT_KEYWORDS,
  MERMAID_STATE_KEYWORDS,
  MERMAID_PIE_KEYWORDS,
].join(" ");
