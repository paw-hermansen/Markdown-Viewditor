/**
 * Frontmatter detection — the single source of truth for "which part of the
 * document is YAML frontmatter". Consumed by the markdown-it frontmatter
 * rule (viewer) and the editor's zone/lint extensions, so the two cannot
 * drift.
 *
 * The rule mirrors the original markdown-it block rule exactly: blank or
 * whitespace-only lines may precede the opening `---`, the opener must start
 * at column 0 and consist of exactly `---` (trailing whitespace allowed),
 * and the first later line whose trimmed content is `---` closes the block.
 * Without a closer the document has no frontmatter and `---` keeps its
 * normal horizontal-rule meaning.
 */
import { load as yamlLoad } from "js-yaml";

export interface FrontmatterRegion {
  /** 0-based line of the opening `---`. */
  firstLine: number;
  /** 0-based line of the closing `---`. */
  lastLine: number;
  /** 0-based first line of the YAML body (opening line + 1). */
  bodyFirstLine: number;
  /** 0-based last line of the YAML body (closing line - 1). */
  bodyLastLine: number;
  /** The YAML body between the delimiters (trailing whitespace trimmed). */
  yaml: string;
}

export function frontmatterRegion(text: string): FrontmatterRegion | null {
  // Line texts (CRLF-aware) with their raw offsets, so `yaml` is sliced from
  // the original string exactly like the renderer did.
  const lines: string[] = [];
  const starts: number[] = [];
  let pos = 0;
  for (const raw of text.split("\n")) {
    lines.push(raw.endsWith("\r") ? raw.slice(0, -1) : raw);
    starts.push(pos);
    pos += raw.length + 1;
  }

  let opener = 0;
  while (opener < lines.length && lines[opener].trim() === "") opener++;
  if (opener >= lines.length) return null;
  if (!/^---[ \t]*$/.test(lines[opener])) return null;

  let closer = -1;
  for (let i = opener + 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      closer = i;
      break;
    }
  }
  if (closer === -1) return null;

  return {
    firstLine: opener,
    lastLine: closer,
    bodyFirstLine: opener + 1,
    bodyLastLine: closer - 1,
    yaml: text.slice(starts[opener + 1], starts[closer]).replace(/\s+$/, ""),
  };
}

export interface FrontmatterYamlError {
  /** 0-based document line of the problem (absolute). */
  line: number;
  /** 0-based column within that line. */
  column: number;
  message: string;
}

/**
 * YAML problems in the frontmatter body — the failure mode this exists for:
 * invalid YAML silently corrupting the frontmatter/skill card, the derived
 * document title and export options. Empty when there is no frontmatter, the
 * body is empty, or the body parses.
 */
export function frontmatterYamlErrors(text: string): FrontmatterYamlError[] {
  const region = frontmatterRegion(text);
  // An empty body is valid frontmatter (js-yaml rejects empty *input*, so it
  // never reaches the parser).
  if (!region || region.yaml.trim() === "") return [];
  try {
    yamlLoad(region.yaml);
    return [];
  } catch (error) {
    const e = error as {
      message?: string;
      mark?: { line?: number; column?: number };
    };
    return [
      {
        line: region.bodyFirstLine + (e.mark?.line ?? 0),
        column: e.mark?.column ?? 0,
        message: e.message ?? String(error),
      },
    ];
  }
}
