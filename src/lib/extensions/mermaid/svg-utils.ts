/**
 * SVG string utilities for Mermaid output: per-embed id namespacing (so
 * several diagrams can coexist in one document) and natural-size
 * normalization (explicit `width`/`height` from the viewBox, so export
 * dimension sniffing never sees percentage sizes). Pure string transforms;
 * the fence renderer and the export variants share them.
 */
import { rewriteIdSelectors } from "$lib/utils/css-id-rewrite";

/**
 * Prefix every id in `svg` with `namespace` and rewrite every reference to
 * a rewritten id (`url(#…)`, `href`/`xlink:href`, id-reference `aria-*`
 * attributes, and id selectors inside `<style>`), so several SVGs with
 * colliding internal ids can coexist in one document.
 */
export function namespaceSvgIds(svg: string, namespace: string): string {
  const idMap = new Map<string, string>();
  const idAttributePattern =
    /(\s)id(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  const withNamespacedIds = svg.replace(/<[^>]+>/g, (tag) =>
    tag.replace(
      idAttributePattern,
      (
        _match,
        leading: string,
        equals: string,
        doubleQuoted: string | undefined,
        singleQuoted: string | undefined,
        bare: string | undefined,
      ) => {
        const id = doubleQuoted ?? singleQuoted ?? bare ?? "";
        const namespaced = `${namespace}-${id}`;
        idMap.set(id, namespaced);
        const quote =
          doubleQuoted !== undefined
            ? '"'
            : singleQuoted !== undefined
              ? "'"
              : "";
        return `${leading}id${equals}${quote}${namespaced}${quote}`;
      },
    ),
  );

  if (idMap.size === 0) return svg;

  const reference = (id: string): string => idMap.get(id) ?? id;

  const ariaIdReferenceAttributes = new Set([
    "aria-activedescendant",
    "aria-controls",
    "aria-describedby",
    "aria-details",
    "aria-errormessage",
    "aria-flowto",
    "aria-labelledby",
    "aria-owns",
  ]);

  return withNamespacedIds.replace(
    /<style\b[^>]*>[\s\S]*?<\/style>|<[^>]+>/gi,
    (fragment) => {
      let result = fragment.replace(
        /url\((\s*)#([^)]*?)(\s*)\)/gi,
        (_match, leading: string, id: string, trailing: string) =>
          `url(${leading}#${reference(id)}${trailing})`,
      );

      if (/^<style\b/i.test(fragment)) {
        // Shared contract: must also match ids sitting directly against a
        // declaration block (Mermaid's compact `#mmd-0{font-size:16px;…}` root
        // rule). See $lib/utils/css-id-rewrite.
        return rewriteIdSelectors(result, idMap);
      }

      result = result.replace(
        /(\s)((?:xlink:)?href)(\s*=\s*)(["'])#([^"']+)\4/gi,
        (
          _match,
          leading: string,
          attribute: string,
          equals: string,
          quote: string,
          id: string,
        ) => `${leading}${attribute}${equals}${quote}#${reference(id)}${quote}`,
      );

      return result.replace(
        /(\s)(aria-[\w-]+)(\s*=\s*)(["'])([^"']*)\4/gi,
        (
          _match,
          leading: string,
          attribute: string,
          equals: string,
          quote: string,
          value: string,
        ) => {
          if (!ariaIdReferenceAttributes.has(attribute.toLowerCase())) {
            return _match;
          }
          const namespacedValue = value.replace(/\S+/g, (id) => reference(id));
          return `${leading}${attribute}${equals}${quote}${namespacedValue}${quote}`;
        },
      );
    },
  );
}

/**
 * Normalize the root `<svg>` to explicit `width`/`height` attributes taken
 * from its `viewBox`, and drop a `max-width` cap from its inline style: the
 * natural-size contract (host CSS keeps the explicit size and scrolls).
 * Percentage sizes would break every export dimension sniffer.
 */
export function normalizeSvgForNaturalSize(svg: string): string {
  const openingTag = svg.match(/<svg\b[^>]*>/i);
  if (!openingTag || openingTag.index === undefined) return svg;

  const viewBox = openingTag[0].match(/\bviewBox\s*=\s*(["'])([^"']+)\1/i);
  if (!viewBox) return svg;

  const dimensions = viewBox[2]
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    dimensions.length !== 4 ||
    !Number.isFinite(dimensions[2]) ||
    !Number.isFinite(dimensions[3]) ||
    dimensions[2] <= 0 ||
    dimensions[3] <= 0
  ) {
    return svg;
  }

  let attributes = openingTag[0].slice(4, -1);
  const width = String(dimensions[2]);
  const height = String(dimensions[3]);
  attributes = replaceSvgAttribute(attributes, "width", width);
  attributes = replaceSvgAttribute(attributes, "height", height);

  const styleMatch = attributes.match(/\sstyle\s*=\s*(["'])(.*?)\1/i);
  if (styleMatch && /(?:^|;)\s*max-width\s*:/i.test(styleMatch[2])) {
    const style = styleMatch[2]
      .split(";")
      .map((declaration) => declaration.trim())
      .filter(
        (declaration) => declaration && !/^max-width\s*:/i.test(declaration),
      )
      .join("; ");
    attributes = style
      ? attributes.replace(styleMatch[0], ` style="${style}"`)
      : attributes.replace(styleMatch[0], "");
  }

  const normalizedOpeningTag = `<svg${attributes}>`;
  return (
    svg.slice(0, openingTag.index) +
    normalizedOpeningTag +
    svg.slice(openingTag.index + openingTag[0].length)
  );
}

function replaceSvgAttribute(
  attributes: string,
  name: "width" | "height",
  value: string,
): string {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, "i");
  if (pattern.test(attributes)) {
    return attributes.replace(pattern, ` ${name}="${value}"`);
  }
  return `${attributes} ${name}="${value}"`;
}
