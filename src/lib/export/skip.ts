import type Token from "markdown-it/lib/token.mjs";
import { getDirectiveState } from "$lib/extensions/directives";
import { findClosing } from "./token-walker";

type DirectiveStateMap = Map<number, Map<string, Record<string, unknown>>>;

/** `skip` is validated to a boolean, but tolerate the raw attr forms. */
function skipActive(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}

/**
 * Drop the blocks inside `<!-- export: skip -->` … `<!-- export: !skip -->`
 * regions from a parsed token stream. Export/print only — the viewer renders
 * skipped blocks normally; the directive controls what leaves the document as
 * output (HTML, PDF/print, ODT, DOCX), never what is on screen.
 *
 * Like every document directive, `skip` applies to the rest of the document
 * or until another directive changes it: a region is skipped from `skip`
 * until `!skip`.
 *
 * The stream keeps its balance: dropping an opening token drops everything
 * through its matching close, and a closing token is kept whenever its
 * opening token was (a directive inside e.g. a blockquote must not leave a
 * dangling open).
 *
 * Directive state (`env.directives`) and the math renderers'
 * `meta._parentStreamIndex` annotations are keyed on stream positions, and
 * filtering shifts those — so both are remapped onto the filtered stream
 * before it is rendered: every kept block sees the same directive state as
 * in the unfiltered stream. A snapshot anchored on a dropped token moves
 * forward to the next kept token (when several land on the same position the
 * latest snapshot wins, matching "state at or before pos" lookups).
 * `env.directives` is rewritten in place — the export render owns its parse
 * env.
 */
export function filterExportSkipped(
  tokens: Token[],
  env: Record<string, unknown>,
): Token[] {
  // 1. Decide which tokens survive.
  const kept: boolean[] = new Array(tokens.length).fill(false);
  {
    const openStack: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.nesting === -1) {
        // A close survives iff its open did (tracked by type — the stream is
        // flat and well-formed, so the stack top is the matching open).
        if (
          openStack.length > 0 &&
          openStack[openStack.length - 1] === token.type
        ) {
          openStack.pop();
          kept[i] = true;
        }
        continue;
      }
      const skip = skipActive(getDirectiveState(env, "export", i).skip);
      if (!skip) {
        if (token.nesting === 1) {
          openStack.push(token.type.replace(/_open$/, "_close"));
        }
        kept[i] = true;
      } else if (token.nesting === 1) {
        // Drop the whole block through its matching close.
        const closeIdx = findClosing(
          tokens,
          i,
          token.type.replace(/_open$/, "_close"),
        );
        if (closeIdx >= 0) i = closeIdx;
      }
    }
  }

  // 2. Build the filtered stream and the old→new position map.
  const out: Token[] = [];
  const remap = new Map<number, number>();
  for (let i = 0; i < tokens.length; i++) {
    if (!kept[i]) continue;
    remap.set(i, out.length);
    out.push(tokens[i]);
  }

  // 3. Re-anchor the math renderers' stream-position annotations (set at
  //    parse time to original indices: the parent inline token's position,
  //    or a math_block's own position).
  for (let i = 0; i < tokens.length; i++) {
    if (!kept[i]) continue;
    const token = tokens[i];
    const fixMeta = (
      meta: Record<string, unknown> | null | undefined,
    ): void => {
      const annotated = meta?._parentStreamIndex;
      if (typeof annotated !== "number") return;
      const mapped = remap.get(annotated);
      if (mapped !== undefined) meta!._parentStreamIndex = mapped;
    };
    if (token.type === "inline" && token.children) {
      for (const child of token.children) {
        fixMeta(child.meta as Record<string, unknown> | null);
      }
    }
    fixMeta(token.meta as Record<string, unknown> | null);
  }

  // 4. Remap the directive state map onto the filtered stream.
  const stateMap = env.directives as DirectiveStateMap | undefined;
  if (stateMap && stateMap.size > 0) {
    const next: DirectiveStateMap = new Map();
    for (const [oldIdx, nsMap] of stateMap) {
      let newIdx = remap.get(oldIdx);
      if (newIdx === undefined) {
        // Snapshot anchored on a dropped token: move it to the first kept
        // token at or after the anchor (or past the end when none follows).
        for (let j = oldIdx + 1; j < tokens.length; j++) {
          if (kept[j]) {
            newIdx = remap.get(j);
            break;
          }
        }
      }
      if (newIdx === undefined) newIdx = out.length;
      next.set(newIdx, nsMap);
    }
    env.directives = next;
  }

  return out;
}
