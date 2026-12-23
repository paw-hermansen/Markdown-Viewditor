/**
 * CSS gradient parsing — the `background-image: linear-gradient(…)` half
 * of the theme bar look (Winter-style heading/hr shimmer strips).
 *
 * Colors stay raw CSS tokens here (converted at Typst emission), and
 * anything untranslatable is `null` — a wrong bar is worse than no bar.
 * The parsed stops feed `barOf` in `theme-sample.ts`; emission is
 * `barStrokeTypst` in `preamble.ts`.
 */

/** Split a CSS value list on top-level commas (parens nest). */
function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of input) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

/** CSS gradient angle (`to …` syntax or deg) → CSS degrees; null = unknown. */
function gradientAngleCss(first: string): number | null {
  const t = first.trim().toLowerCase();
  if (t === "") return 180;
  const deg = /^(-?[\d.]+)deg$/.exec(t);
  if (deg) return parseFloat(deg[1]);
  const to =
    /^to\s+(top|right|bottom|left)(?:\s+(top|right|bottom|left))?$/.exec(t);
  if (!to) return null;
  const sides = [to[1], to[2]].filter(Boolean).sort().join(" ");
  const table: Record<string, number> = {
    bottom: 180,
    left: 270,
    right: 90,
    top: 0,
    "bottom right": 135,
    "bottom left": 225,
    "right top": 45,
    "left top": 315,
  };
  return table[sides] ?? null;
}

/** One gradient stop: a color token plus an optional %/px position. */
function parseStop(arg: string): {
  color: string;
  posPercent: number | null;
  posPx: number | null;
} | null {
  const trimmed = arg.trim();
  const fn = /^((?:rgba?|hsla?)\([^)]*\))\s*(.*)$/i.exec(trimmed);
  const word = /^([#\w]+)\s*(.*)$/.exec(trimmed);
  const match = fn ?? word;
  if (!match) return null;
  const rest = match[2].trim();
  if (rest === "") return { color: match[1], posPercent: null, posPx: null };
  // Positions are percentages or px — other forms (deg, calc) are
  // "never guess".
  const percent = /^(-?[\d.]+)%$/.exec(rest);
  if (percent) {
    const value = parseFloat(percent[1]);
    if (!Number.isFinite(value) || value < 0 || value > 100) return null;
    return { color: match[1], posPercent: value, posPx: null };
  }
  const px = /^(-?[\d.]+)px$/.exec(rest);
  if (px) {
    const value = parseFloat(px[1]);
    if (!Number.isFinite(value) || value < 0) return null;
    return { color: match[1], posPercent: null, posPx: value };
  }
  return null;
}

/**
 * CSS stop distribution: missing runs interpolate between neighbors, the
 * ends clamp to 0%/100% (outside the explicit stops the gradient stays
 * solid).
 */
function distributePositions(positions: Array<number | null>): number[] {
  const out = positions.slice();
  for (let i = 0; i < out.length;) {
    if (out[i] !== null) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j] === null) j++;
    const start = i === 0 ? 0 : (out[i - 1] as number);
    const end = j === out.length ? 100 : (out[j] as number);
    const run = j - i;
    const from = i === 0 ? 1 : 0;
    const to = j === out.length ? run - 1 : run;
    for (let k = from; k < to; k++) {
      out[i + k] = start + ((end - start) * (k + 1)) / (run + 1);
    }
    if (i === 0) out[0] = 0;
    if (j === out.length) out[out.length - 1] = 100;
    i = j;
  }
  return out as number[];
}

/** The stop list of a gradient call's arguments (positionals after the shape/angle). */
function parseGradientStops(args: string[]): Array<{
  color: string;
  posPercent: number | null;
  posPx: number | null;
}> | null {
  if (args.length < 2) return null;
  const stops = [];
  for (const arg of args) {
    const stop = parseStop(arg);
    if (!stop) return null;
    stops.push(stop);
  }
  return stops;
}

/** The positional arguments of a `name(…)` call inside a layer value. */
function callArgs(value: string, name: string): string[] | null {
  const trimmed = value.trim();
  const open = trimmed.indexOf("(");
  if (open < 0) return null;
  if (trimmed.slice(0, open).trim().toLowerCase() !== name) return null;
  let depth = 0;
  let end = -1;
  for (let i = open; i < trimmed.length; i++) {
    if (trimmed[i] === "(") depth++;
    else if (trimmed[i] === ")") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;
  return splitTopLevel(trimmed.slice(open + 1, end));
}

/**
 * Parse a computed `background-image: linear-gradient(…)` into explicit
 * stops (CSS distribution rules applied) and the CSS angle. Colors stay
 * raw CSS tokens (converted at emission); anything untranslatable —
 * radial gradients, mixed position units, out-of-range stops — returns
 * null (a wrong bar is worse than no bar).
 */
export function parseLinearGradient(value: string): {
  stops: Array<{ color: string; pos: number }>;
  angleCssDeg: number;
} | null {
  const args = callArgs(value, "linear-gradient");
  if (!args || args.length === 0) return null;

  let angleCssDeg = gradientAngleCss(args[0]);
  const stopArgs = angleCssDeg === null ? args : args.slice(1);
  if (angleCssDeg === null) angleCssDeg = 180;
  const raw = parseGradientStops(stopArgs);
  if (!raw) return null;
  // Bars are thin strips with percentage stops — a px extent cannot be
  // mapped onto the strip ("never guess").
  if (raw.some((s) => s.posPx !== null)) return null;

  const positions = distributePositions(raw.map((s) => s.posPercent));
  // Typst requires the first stop at 0% and the last at 100% — matching
  // CSS's solid extension beyond explicit stops (prepend/append the end
  // colors when the explicit stops start late or end early).
  const stops = raw.map((s, i) => ({ color: s.color, pos: positions[i] }));
  if (stops[0].pos > 0) stops.unshift({ color: stops[0].color, pos: 0 });
  if (stops[stops.length - 1].pos < 100) {
    stops.push({ color: stops[stops.length - 1].color, pos: 100 });
  }
  return { stops, angleCssDeg };
}
