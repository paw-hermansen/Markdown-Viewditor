//! Font-family resolution for the typeset-PDF compile: the SVG/Typst
//! rewriters that turn viewer-resolved font stacks into families the
//! compile font book actually has (see [`super`] for the engine
//! contract — a bare CSS generic reaching Typst's SVG font selection
//! falls back to the default *serif*).
//!
//! `GENERIC_CANDIDATES` is a cross-language contract: the TS half lives
//! in `src/lib/export/svg-fonts.ts` and a contract test below pins the
//! two lists together.

/* ───────────────────── SVG font-family resolution ──────────────────── */

/// Concrete stand-ins probed per generic family, most-likely first. These
/// are common system faces; the book scan below is the fallback.
const GENERIC_CANDIDATES: &[(&str, &[&str])] = &[
    (
        "sans",
        &[
            "Arial",
            "Helvetica",
            "Liberation Sans",
            "Nimbus Sans",
            "DejaVu Sans",
            "Noto Sans",
            "Cantarell",
            "Segoe UI",
            "Roboto",
            "Inter",
            "Verdana",
            "Tahoma",
            "Trebuchet MS",
            "Ubuntu",
            "Fira Sans",
            "FreeSans",
            "Open Sans",
        ],
    ),
    (
        "serif",
        &[
            "Times New Roman",
            "Liberation Serif",
            "Nimbus Roman",
            "DejaVu Serif",
            "Noto Serif",
            "Georgia",
            "FreeSerif",
        ],
    ),
    (
        "mono",
        &[
            "Consolas",
            "Liberation Mono",
            "Nimbus Mono PS",
            "DejaVu Sans Mono",
            "Courier New",
            "Ubuntu Mono",
            "Menlo",
        ],
    ),
];

/// Family name of the bundled symbol subset font (`ViewditorSymbols.ttf`).
pub(super) const SYMBOL_FAMILY: &str = "Viewditor Symbols";

/// Every glyph the app injects into generated markup/documents. Mirrors
/// `APP_SYMBOL_GLYPHS` in `src/lib/export/symbol-glyphs.ts`; the drift test
/// below reads the TS array and pins the two lists together.
pub(super) const APP_SYMBOL_GLYPHS: &[char] = &[
    'ℕ', 'ℤ', 'ℚ', 'ℝ', 'ℂ', '∧', '∨', '¬', '↔', '→', '≤', '≥', '≠', '☐', '☑', '▼', '▶', '•', '‣',
    '–', '◦', '▪', '▫', '■', '○', '◘', '◙', '❄',
];

fn generic_kind(name: &str) -> Option<&'static str> {
    match name {
        "sans-serif" | "system-ui" | "ui-sans-serif" | "fantasy" | "cursive" => Some("sans"),
        "serif" | "ui-serif" => Some("serif"),
        "monospace" | "ui-monospace" => Some("mono"),
        _ => None,
    }
}

/// The book's canonical spelling of a family (case-insensitive), if any.
pub(super) fn find_family(book: &typst::text::FontBook, name: &str) -> Option<String> {
    let lower = name.to_lowercase();
    book.families()
        .map(|(family, _)| family)
        .find(|family| family.to_lowercase() == lower)
        .map(str::to_owned)
}

/// Resolve one generic family to a concrete family in the book. Only
/// families that can carry ordinary text qualify (`is_text_family`) —
/// the name-based needle fallback would otherwise happily match e.g.
/// "Noto Sans Symbols" for `sans`.
fn resolve_generic(kind: &str, book: &typst::text::FontBook) -> Option<String> {
    let candidates = GENERIC_CANDIDATES
        .iter()
        .find(|(k, _)| *k == kind)
        .map(|(_, list)| *list)?;
    for candidate in candidates {
        if let Some(found) = find_family(book, candidate) {
            if is_text_family(book, &found) {
                return Some(found);
            }
        }
    }
    // Last resort: any family whose name carries the generic's flavor.
    // ("serif" must not match the sans families that also spell "sans".)
    let needle = match kind {
        "sans" => "sans",
        "serif" => "serif",
        _ => "mono",
    };
    book.families()
        .map(|(family, _)| family)
        .find(|family| {
            let lower = family.to_lowercase();
            lower.contains(needle)
                && (kind != "serif" || !lower.contains("sans"))
                && (kind != "sans" || !lower.contains("mono"))
                && is_text_family(book, family)
        })
        .map(str::to_owned)
}

/// Rewrite one CSS font-family list: generics become concrete book
/// families, families the book does not have are dropped (a missing name
/// falls back to the default *serif* in Typst's SVG text — worse than a
/// substituted sans), and quoting is normalized away (unquoted
/// multi-word names parse fine in the SVG font-family attribute).
///
/// Two ordering rules keep per-glyph fallback honest (the 2026-12-12
/// bare-Linux wide-space bug): families that cannot carry ordinary text
/// (emoji/symbol families) may stay for their glyphs but never lead — a
/// symbol font leading a text list swallows every space and digit at its
/// own advance — and when the stack resolves to nothing at all, the best
/// available text family (`best_text_family`) is injected so a resolved
/// list is never empty and never symbol-only.
fn resolve_family_list(list: &str, book: &typst::text::FontBook) -> String {
    let unescape = |raw: &str| raw.replace("&quot;", "\"").replace("&apos;", "'");
    let mut text: Vec<String> = Vec::new();
    let mut symbol: Vec<String> = Vec::new();
    let push = |name: String, text: &mut Vec<String>, symbol: &mut Vec<String>| {
        if text
            .iter()
            .chain(symbol.iter())
            .any(|n| n.eq_ignore_ascii_case(&name))
        {
            return;
        }
        if is_text_family(book, &name) {
            text.push(name);
        } else {
            symbol.push(name);
        }
    };
    for raw in unescape(list).split(',') {
        let name = raw.trim().trim_matches('"').trim_matches('\'').trim();
        if name.is_empty() {
            continue;
        }
        if let Some(kind) = generic_kind(&name.to_lowercase()) {
            if let Some(resolved) = resolve_generic(kind, book) {
                push(resolved, &mut text, &mut symbol);
            }
        } else if find_family(book, name).is_some() {
            push(name.to_string(), &mut text, &mut symbol);
        }
    }
    if text.is_empty() {
        if let Some(fallback) = best_text_family(book) {
            text.push(fallback);
        }
    }
    text.extend(symbol);
    append_symbol_fallback(&mut text, book);
    text.join(", ")
}

/// Append the embedded symbol subset as the final fallback family — after
/// every text/symbol family already in the list, deduped, and never leading.
/// Called for both Typst `font:` lists and SVG `font-family` lists.
fn append_symbol_fallback(list: &mut Vec<String>, book: &typst::text::FontBook) {
    if list.is_empty() {
        return;
    }
    let Some(canonical) = find_family(book, SYMBOL_FAMILY) else {
        return;
    };
    if !list
        .iter()
        .any(|name| name.eq_ignore_ascii_case(&canonical))
    {
        list.push(canonical);
    }
}

/// Process one attribute-style value (`font-family="…"` or a style
/// fragment); returns None when nothing changed.
fn resolve_family_value(value: &str, book: &typst::text::FontBook) -> Option<String> {
    let resolved = resolve_family_list(value, book);
    (!resolved.is_empty()).then_some(resolved)
}

/// Rewrite every `font-family` in an SVG — as a presentation attribute and
/// inside `style="…"` declarations — against the compile font book. Text
/// whose families all resolve to nothing keeps its original value.
/// True when the book has a true italic/oblique face for `family`.
pub(super) fn has_italic_face(book: &typst::text::FontBook, family: &str) -> bool {
    // The book keys families by lowercased name (select_family's lookup).
    let key = family.to_lowercase();
    book.select_family(&key).any(|idx| {
        matches!(
            book.info(idx).map(|info| info.variant.style),
            Some(typst::text::FontStyle::Italic | typst::text::FontStyle::Oblique)
        )
    })
}

/// Expand the `__italic__` sentinel used by the preamble's `#show emph`
/// rule. Typst degrades *style* within a family before crossing the font
/// list — a list led by a family without an italic face renders emphasis
/// **upright** (the "italic never renders" bug) — so italic runs may only
/// name families that have a real italic/oblique face. Candidates are the
/// document's own stacks first (a body family with a real italic is the
/// closest match to the viewer's synthesized oblique), then the shared
/// sans preference list. If nothing qualifies, the plain names survive
/// (upright is better than nothing).
pub(super) fn expand_italic_fonts(names: &[String], book: &typst::text::FontBook) -> Vec<String> {
    let plain: Vec<String> = names
        .iter()
        .filter(|n| !n.eq_ignore_ascii_case("__italic__"))
        .cloned()
        .collect();
    let mut candidates = plain.clone();
    if let Some((_, sans)) = GENERIC_CANDIDATES.iter().find(|(kind, _)| *kind == "sans") {
        candidates.extend(sans.iter().map(|name| name.to_string()));
    }
    let mut out: Vec<String> = Vec::new();
    for candidate in candidates {
        let Some(canonical) = find_family(book, &candidate) else {
            continue;
        };
        if has_italic_face(book, &canonical)
            && !out.iter().any(|n| n.eq_ignore_ascii_case(&canonical))
        {
            out.push(canonical);
        }
        if out.len() >= 3 {
            break;
        }
    }
    if out.is_empty() {
        return plain;
    }
    out
}

/// True when some face of `family` covers every char in `chars` —
/// generated symbol glyphs (`__symbols__`) must come from one family, or
/// font fallback picks per glyph and markers/checkboxes render mismatched.
pub(super) fn covers_chars(book: &typst::text::FontBook, family: &str, chars: &[char]) -> bool {
    let key = family.to_lowercase();
    book.select_family(&key).any(|idx| {
        book.info(idx)
            .map(|info| chars.iter().all(|c| info.coverage.contains(*c as u32)))
            .unwrap_or(false)
    })
}

/// Probe for "this family can carry ordinary text": one face must cover
/// Latin letters, a blank and a digit. Symbol/emoji-only families
/// (Noto Color Emoji & co.) cover blanks and digits — for keycap
/// sequences — but no letters: leading a text list with one poisons every
/// space and digit at the symbol font's advance (the 1.245em emoji
/// spacing seen on bare-Linux exports) while letters fall back elsewhere.
const TEXT_PROBE: &[char] = &['a', 'A', '0', ' '];

/// True when some face of `family` covers the whole [`TEXT_PROBE`].
pub(super) fn is_text_family(book: &typst::text::FontBook, family: &str) -> bool {
    covers_chars(book, family, TEXT_PROBE)
}

/// The best family for ordinary text when the requested stack resolves to
/// nothing at all (bare systems where every sampled name is missing):
/// the generic preference lists in order — sans, serif, mono — then the
/// first book family that can carry text. Guarantees a resolved list is
/// never empty and never led by a symbol-only family.
fn best_text_family(book: &typst::text::FontBook) -> Option<String> {
    for kind in ["sans", "serif", "mono"] {
        if let Some(resolved) = resolve_generic(kind, book) {
            return Some(resolved);
        }
    }
    book.families()
        .map(|(family, _)| family)
        .find(|family| is_text_family(book, family))
        .map(str::to_owned)
}

/// Expand the `__symbols__` sentinel (`__checkmarks__` is kept as a
/// compatibility alias): candidate families first (the document's own
/// stacks, then the embedded symbol subset, then a cross-platform symbol
/// list), keeping only those covering every required glyph. The embedded
/// `Viewditor Symbols` subset covers the whole app glyph manifest and leads
/// the symbol list so app-generated glyphs come from one deterministic
/// family on every machine whenever it is in the book. Empty input list
/// falls back to the plain names (size mismatch beats missing glyphs).
pub(super) fn expand_symbol_fonts(
    names: &[String],
    chars: &[char],
    book: &typst::text::FontBook,
) -> Vec<String> {
    const CANDIDATES: &[&str] = &[
        SYMBOL_FAMILY,
        "DejaVu Sans Mono",
        "DejaVu Sans",
        "Segoe UI Symbol",
        "Apple Symbols",
        "Noto Sans Symbols 2",
        "Noto Sans Symbols",
        "FreeSans",
        "Arial Unicode MS",
        "Segoe UI",
    ];
    let plain: Vec<String> = names
        .iter()
        .filter(|n| {
            !n.eq_ignore_ascii_case("__symbols__") && !n.eq_ignore_ascii_case("__checkmarks__")
        })
        .cloned()
        .collect();
    let mut candidates = plain.clone();
    candidates.extend(CANDIDATES.iter().map(|name| name.to_string()));
    let mut out: Vec<String> = Vec::new();
    for candidate in candidates {
        let Some(canonical) = find_family(book, &candidate) else {
            continue;
        };
        if covers_chars(book, &canonical, chars)
            && !out.iter().any(|n| n.eq_ignore_ascii_case(&canonical))
        {
            out.push(canonical);
        }
        if out.len() >= 2 {
            break;
        }
    }
    if out.is_empty() {
        return plain;
    }
    out
}

/// Split a presentation-attribute value off `area` (the text right after
/// `=`). `"…"` and `'…'` values end at their matching quote — the old
/// double-quote-only scan ran a single-quoted (or unquoted) value to the
/// next `"` *anywhere later in the document*, corrupting everything in
/// between and then skipping one real character. Unquoted values end at
/// the first whitespace or tag close. Returns the value and the rest
/// (starting after the closing quote, or at the value's end when it was
/// never closed), or `None` for a quoted value whose closing quote is
/// missing — the value cannot be delimited, so the caller must leave the
/// tail untouched.
fn split_attr_value(area: &str) -> Option<(&str, &str)> {
    let quote = match area.as_bytes().first().copied() {
        Some(q @ (b'"' | b'\'')) => Some(q as char),
        _ => None,
    };
    let body = if quote.is_some() { &area[1..] } else { area };
    let end = match quote {
        Some(q) => body.find(q)?,
        None => body
            .find(|c: char| c.is_ascii_whitespace() || c == '>' || c == '/')
            .unwrap_or(body.len()),
    };
    // The closing quote is consumed with the value; an unquoted value's
    // terminator (whitespace / tag close) stays in the rest.
    let rest = match quote {
        Some(_) => &body[end + 1..],
        None => &body[end..],
    };
    Some((&body[..end], rest))
}

/// Split a `font-family:` declaration value off `area` (the text right
/// after `:`) inside a `style` attribute. The value ends at the next `;`
/// (next declaration), at `>`, or at the style attribute's closing quote
/// (`"` or `'` — whichever encloses it). A quote at a value boundary (the
/// value's start or right after a `,` separator) opens a CSS string
/// (`font-family:'My Font'`) and is skipped whole, so quoted family names
/// never terminate the scan. Returns the value and the rest (starting at
/// the terminator, which stays in the output), or `None` for an
/// unterminated CSS string — see [`split_attr_value`].
fn split_decl_value(area: &str) -> Option<(&str, &str)> {
    let bytes = area.as_bytes();
    let mut i = 0;
    let mut at_value_start = true;
    while i < bytes.len() {
        match bytes[i] {
            b';' | b'>' => return Some((&area[..i], &area[i..])),
            b'"' | b'\'' if at_value_start => {
                // A CSS string like 'My Font': skip it whole.
                let close = area[i + 1..].find(bytes[i] as char)?;
                i += 1 + close + 1;
                at_value_start = false;
            }
            b'"' | b'\'' => return Some((&area[..i], &area[i..])),
            b',' => {
                at_value_start = true;
                i += 1;
            }
            b' ' | b'\t' | b'\n' | b'\r' if at_value_start => i += 1,
            _ => {
                at_value_start = false;
                i += 1;
            }
        }
    }
    Some((area, &area[area.len()..]))
}

pub(super) fn resolve_svg_fonts(svg: &str, book: &typst::text::FontBook) -> String {
    let mut out = String::with_capacity(svg.len());
    let mut rest = svg;
    'scan: while let Some(start) = rest.find("font-family") {
        let (head, tail) = rest.split_at(start);
        let after = &tail["font-family".len()..];
        let attr_form = after.starts_with('=');
        let decl_form = after.starts_with(':');
        if !attr_form && !decl_form {
            // Not a declaration (e.g. a longer attribute name) — copy on.
            out.push_str(head);
            out.push_str("font-family");
            rest = after;
            continue 'scan;
        }
        out.push_str(head);
        // Bytes of `tail` the value span covers (name + `=`/`:` + value +
        // its closing quote) — the unchanged copy-through needs them.
        let split = if attr_form {
            // Presentation attribute: font-family="…", '…' or unquoted.
            split_attr_value(&after[1..])
        } else {
            // Declaration inside a style attribute: font-family:…;|quote|>
            split_decl_value(&after[1..])
        };
        let Some((value, rest_after)) = split else {
            // Unterminated quote — the value cannot be delimited; leave
            // the tail untouched rather than rewrite half a document.
            out.push_str(tail);
            break 'scan;
        };
        let consumed = "font-family".len() + 1 + (after[1..].len() - rest_after.len());
        match resolve_family_value(value, book) {
            Some(resolved) if attr_form => out.push_str(&format!("font-family=\"{resolved}\"")),
            Some(resolved) => out.push_str(&format!("font-family:{resolved}")),
            None => out.push_str(&tail[..consumed]),
        }
        rest = rest_after;
    }
    out.push_str(rest);
    out
}

/// Rewrite every `font:` list in generated Typst source against the
/// compile font book. Typst's document text engine, like its SVG text,
/// falls back to the *default serif* when a named family is missing and
/// matches CSS generics literally — so the viewer-resolved body/code
/// stacks must be pruned/resolved to families the book actually has.
///
/// Only `font:` occurrences outside string literals are rewritten: code
/// block contents are string literals (quotes are `\"`-escaped there), so
/// user code samples containing `font: (…)` are never touched.
pub(super) fn resolve_typst_fonts(main: &str, book: &typst::text::FontBook) -> String {
    let mut replacements: Vec<(usize, usize, String)> = Vec::new();
    let mut in_string = false;
    let bytes = main.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i];
        if in_string {
            if c == b'\\' {
                i += 2;
                continue;
            }
            if c == b'"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        if c == b'"' {
            in_string = true;
            i += 1;
            continue;
        }
        if main[i..].starts_with("font:") {
            let value_start = i + "font:".len();
            let mut j = value_start;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            let (value_end, names) = parse_font_value(main, j);
            if value_end > j && !names.is_empty() {
                let mut resolved: Vec<String> =
                    if names.iter().any(|n| n.eq_ignore_ascii_case("__italic__")) {
                        expand_italic_fonts(&names, book)
                    } else if names.iter().any(|n| n.eq_ignore_ascii_case("__symbols__")) {
                        expand_symbol_fonts(&names, APP_SYMBOL_GLYPHS, book)
                    } else if names
                        .iter()
                        .any(|n| n.eq_ignore_ascii_case("__checkmarks__"))
                    {
                        expand_symbol_fonts(&names, &['\u{2610}', '\u{2611}'], book)
                    } else {
                        resolve_family_list(&names.join(", "), book)
                            .split(", ")
                            .filter(|part| !part.is_empty())
                            .map(|part| part.to_string())
                            .collect()
                    };
                append_symbol_fallback(&mut resolved, book);
                if !resolved.is_empty() {
                    let quoted: Vec<String> = resolved
                        .iter()
                        .map(|name| format!("\"{}\"", name.replace('"', "\\\"")))
                        .collect();
                    let replacement = format!("font: ({})", quoted.join(", "));
                    replacements.push((i, value_end, replacement));
                    i = value_end;
                    continue;
                }
            }
        }
        i += 1;
    }

    if replacements.is_empty() {
        return main.to_string();
    }
    let mut out = String::with_capacity(main.len());
    let mut last = 0;
    for (start, end, replacement) in replacements {
        out.push_str(&main[last..start]);
        out.push_str(&replacement);
        last = end;
    }
    out.push_str(&main[last..]);
    out
}

/// Parse a `font:` value at `start`: either `("A", "B")` or `"A"`.
/// Returns the end offset and the family names.
fn parse_font_value(main: &str, start: usize) -> (usize, Vec<String>) {
    let bytes = main.as_bytes();
    if start >= bytes.len() {
        return (start, Vec::new());
    }
    let mut names = Vec::new();
    if bytes[start] == b'(' {
        let mut i = start + 1;
        while i < bytes.len() && bytes[i] != b')' {
            if bytes[i] == b'"' {
                let (end, name) = parse_quoted(main, i);
                names.push(name);
                i = end;
            } else {
                i += 1;
            }
        }
        return ((i + 1).min(bytes.len()), names);
    }
    if bytes[start] == b'"' {
        let (end, name) = parse_quoted(main, start);
        return (end, vec![name]);
    }
    (start, Vec::new())
}

/// Parse a Typst string literal starting at the opening quote; returns the
/// offset after the closing quote and the unescaped value.
fn parse_quoted(main: &str, start: usize) -> (usize, String) {
    let bytes = main.as_bytes();
    let mut i = start + 1;
    let mut value = String::new();
    while i < bytes.len() {
        match bytes[i] {
            b'\\' if i + 1 < bytes.len() => {
                // The escaped unit is a whole char — a byte cast here turns
                // multi-byte UTF-8 into mojibake and skips mid-sequence.
                let ch = main[i + 1..].chars().next().unwrap();
                value.push(ch);
                i += 1 + ch.len_utf8();
            }
            b'"' => return (i + 1, value),
            _ => {
                value.push(main[i..].chars().next().unwrap());
                i += main[i..].chars().next().unwrap().len_utf8();
            }
        }
    }
    (i, value)
}

#[cfg(test)]
mod tests {
    use super::super::world::font_runtime;
    use super::*;

    /// `__symbols__` must resolve to families covering the full app glyph
    /// manifest, with the embedded subset first; `__checkmarks__` remains a
    /// compatibility alias for the ballot-box pair.
    #[test]
    fn symbol_fonts_cover_manifest() {
        let book = &font_runtime().book;
        let expanded = expand_symbol_fonts(&["__symbols__".to_string()], APP_SYMBOL_GLYPHS, book);
        assert!(
            !expanded.is_empty(),
            "no family covers the app symbol manifest"
        );
        for family in &expanded {
            assert!(
                covers_chars(book, family, APP_SYMBOL_GLYPHS),
                "{family} misses a manifest glyph"
            );
        }
        assert_eq!(
            expanded.first().map(String::as_str),
            Some(SYMBOL_FAMILY),
            "the embedded symbol subset must win the symbol candidates"
        );

        let chars = ['\u{2610}', '\u{2611}'];
        let legacy = expand_symbol_fonts(&["__checkmarks__".to_string()], &chars, book);
        assert_eq!(
            legacy.first().map(String::as_str),
            Some(SYMBOL_FAMILY),
            "the compatibility alias must resolve to the embedded subset"
        );
        for family in &legacy {
            assert!(
                covers_chars(book, family, &chars),
                "{family} misses a glyph"
            );
        }
    }

    #[test]
    fn italic_font_expansion_only_names_italic_families() {
        let book = &font_runtime().book;
        let expanded =
            expand_italic_fonts(&["__italic__".to_string(), "Cantarell".to_string()], book);
        assert!(
            !expanded.is_empty(),
            "sans preference list found no italic face"
        );
        for family in &expanded {
            assert!(has_italic_face(book, family), "{family} has no italic face");
        }
        // No sentinel, no italic-less families survive.
        assert!(expanded
            .iter()
            .all(|f| f != "Cantarell" || has_italic_face(book, "Cantarell")));
        assert!(expanded.iter().all(|f| f != "__italic__"));
    }

    #[test]
    fn resolves_svg_font_families_against_the_book() {
        let book = &font_runtime().book;

        // Generics become a concrete book family (never a generic, which
        // Typst's SVG font selection matches literally → serif fallback).
        let sans = resolve_family_list("sans-serif", book);
        assert!(!sans.is_empty(), "a sans family must resolve");
        assert!(
            !sans.contains("serif"),
            "must not resolve to a serif: {sans}"
        );
        assert_ne!(sans, "sans-serif");

        // Unknown concrete families are dropped; known ones kept in order.
        // The known family is taken from this machine's book: the contract
        // is the rule (drop unknown, keep known), not any particular family
        // — DejaVu Sans Mono, which older revisions of this test hardcoded,
        // does not exist on Windows/macOS runners and resolved to the
        // injected best-text family there.
        let known = font_runtime()
            .book
            .families()
            .map(|(family, _)| family)
            .find(|family| is_text_family(book, family))
            .expect("the font book must carry some text family")
            .to_string();
        let mixed = resolve_family_list(&format!("\"NoSuchFont Xyz\", \"{known}\""), book);
        assert_eq!(mixed, format!("{known}, {SYMBOL_FAMILY}"));

        // The user's exact label list resolves to a usable sans chain.
        let c4 = resolve_family_list("\"Open Sans\", sans-serif", book);
        assert!(!c4.is_empty());
        assert!(!c4.contains("sans-serif"));
    }

    #[test]
    fn rewrites_font_family_attributes_and_style_declarations() {
        let book = &font_runtime().book;
        let svg = "<svg><text font-family=\"&quot;Open Sans&quot;, sans-serif\">a</text>\
                   <text style=\"fill:#fff;font-family:sans-serif\" font-size=\"1px\">b</text></svg>";
        let out = resolve_svg_fonts(svg, book);
        assert!(!out.contains("sans-serif"), "no generic may survive: {out}");
        assert!(out.contains("font-family="));
        assert!(out.contains("font-family:"));
    }

    /// The attribute scanner must handle single-quoted values: the old
    /// double-quote-only scan read `font-family='…'` to the next `"`
    /// *anywhere later in the document*, rewriting the garbage in between.
    #[test]
    fn rewrites_single_quoted_font_family_attributes() {
        let book = &font_runtime().book;
        let svg = r#"<svg><text font-family='sans-serif'>a</text></svg>"#;
        let out = resolve_svg_fonts(svg, book);
        assert!(!out.contains("sans-serif"), "{out}");
        assert!(out.contains("font-family=\""), "{out}");
        assert!(out.contains(">a</text></svg>"), "{out}");
    }

    /// Unquoted values end at the tag syntax around them — the old scan
    /// read through `font-size="1px"`'s quote, rewrote that garbage and
    /// then dropped the quote itself (a real character lost).
    #[test]
    fn rewrites_unquoted_font_family_attributes() {
        let book = &font_runtime().book;
        let svg = r#"<svg><text font-family=sans-serif font-size="1px">a</text></svg>"#;
        let out = resolve_svg_fonts(svg, book);
        assert!(!out.contains("sans-serif"), "{out}");
        assert!(
            out.contains(r#"font-size="1px">a</text></svg>"#),
            "the tail must survive byte for byte: {out}"
        );
    }

    /// An unclosed value must neither panic (the old `end + 1` slice
    /// indexed past the end) nor swallow the rest of the document.
    #[test]
    fn unterminated_values_never_panic_or_swallow_the_document() {
        let book = &font_runtime().book;
        let out = resolve_svg_fonts(r#"<svg><text font-family=sans-serif>a</text></svg>"#, book);
        assert!(!out.contains("sans-serif"), "{out}");
        assert!(out.ends_with(">a</text></svg>"), "{out}");
        let out = resolve_svg_fonts(r#"<svg><text font-family="sans-serif><tspan>b"#, book);
        assert!(out.ends_with("<tspan>b"), "{out}");
    }

    /// Style declarations live inside whatever quote the `style` attribute
    /// used — a single-quoted `style='…;font-family:sans-serif'` must end
    /// at the attribute's closing `'`, and CSS-quoted family names inside
    /// the value are not terminators.
    #[test]
    fn rewrites_declarations_in_single_quoted_style_attributes() {
        let book = &font_runtime().book;
        let svg = r#"<svg><text style='fill:#fff;font-family:sans-serif'>a</text></svg>"#;
        let out = resolve_svg_fonts(svg, book);
        assert!(!out.contains("sans-serif"), "{out}");
        assert!(out.contains("'>a</text></svg>"), "{out}");

        let svg = r#"<svg><text style="font-family:'NoSuch Font', sans-serif">a</text></svg>"#;
        let out = resolve_svg_fonts(svg, book);
        assert!(!out.contains("NoSuch Font"), "{out}");
        assert!(!out.contains("sans-serif"), "{out}");
        assert!(out.contains(r#"">a</text></svg>"#), "{out}");
    }

    /// The escaped unit after a backslash is a whole char: the old byte cast
    /// turned multi-byte UTF-8 into mojibake and skipped mid-sequence.
    #[test]
    fn parse_quoted_keeps_multibyte_escapes_intact() {
        let src = r#""a\"é\中"tail"#;
        let (end, value) = parse_quoted(src, 0);
        assert_eq!(value, "a\"é中");
        assert!(src[end..].starts_with("tail"), "end offset {end}");
    }

    #[test]
    fn resolves_typst_font_lists_against_the_book() {
        let book = &font_runtime().book;

        // Generics and unknown families never survive into the source.
        let out = resolve_typst_fonts(
            "#set text(font: (\"NoSuch Font\", \"sans-serif\"), size: 10pt)",
            book,
        );
        assert!(!out.contains("sans-serif"), "{out}");
        assert!(!out.contains("NoSuch Font"), "{out}");
        assert!(out.contains("font: ("), "{out}");
        assert!(out.contains("size: 10pt"), "{out}");

        // String literals (code blocks, body text) are never rewritten.
        let raw = "#raw(\"font: (\\\"X\\\")\")\n\"font: (\\\"Y\\\")\"";
        assert_eq!(resolve_typst_fonts(raw, book), raw);
    }

    /// The 2026-12-12 bare-Linux wide-space bug, pinned at the source
    /// level: a symbol/emoji-only family (Noto Color Emoji covers blanks
    /// and digits for keycap sequences but no letters) can be the only
    /// survivor of a sampled stack on a minimal system — and then every
    /// space and digit renders at the symbol font's 1.245em advance while
    /// letters fall back elsewhere. A resolved text list must always lead
    /// with a family that can carry ordinary text.
    #[test]
    fn text_lists_always_lead_with_a_text_family() {
        let book = &font_runtime().book;
        for list in [
            "NoSuch Font",
            "NoSuch Font, Another Missing",
            "Noto Color Emoji",
            "Noto Sans Symbols, NoSuch Font",
        ] {
            let resolved = resolve_family_list(list, book);
            let first = resolved.split(", ").next().unwrap_or_default();
            assert!(
                is_text_family(book, first),
                "{list:?} resolved to a list that does not lead with a text family: {resolved:?}"
            );
        }
    }

    /// A symbol-only family may stay in the list for its glyphs (emoji
    /// still render through it) — but only behind a text family, never
    /// in front where it would swallow spaces and digits.
    #[test]
    fn symbol_only_families_never_lead_a_text_list() {
        let book = &font_runtime().book;
        let symbol_only = book.families().map(|(family, _)| family).find(|family| {
            !is_text_family(book, family)
                && covers_chars(book, family, &['\u{2610}', '\u{2713}', '\u{2764}'])
        });
        let Some(symbol) = symbol_only else {
            // No symbol-only family on this machine — the leading-family
            // guarantee is pinned by text_lists_always_lead_with_a_text_family.
            return;
        };
        let resolved = resolve_family_list(&format!("{symbol}, NoSuch Font"), book);
        let parts: Vec<&str> = resolved.split(", ").collect();
        assert!(
            parts.len() >= 2 && is_text_family(book, parts[0]),
            "symbol family must sit behind a text family: {resolved:?}"
        );
        assert!(
            parts.contains(&symbol),
            "requested symbol family must stay in the list: {resolved:?}"
        );
        assert_eq!(
            parts.last().copied(),
            Some(SYMBOL_FAMILY),
            "the embedded symbol subset is the final fallback: {resolved:?}"
        );
    }

    /// Same guarantee through the full source rewriter (the path the
    /// generator's `#set text(font: …)` takes).
    #[test]
    fn typst_font_lists_never_lead_with_a_symbol_family() {
        let book = &font_runtime().book;
        let out = resolve_typst_fonts(
            "#set text(font: (\"Noto Color Emoji\", \"NoSuch Sans\"), size: 11pt)",
            book,
        );
        let after = &out[out.find("font: (").unwrap() + "font: (".len()..];
        let first = after.split([',', ')']).next().unwrap_or_default();
        let first = first.trim().trim_matches('"');
        assert!(
            is_text_family(book, first),
            "rewritten list does not lead with a text family: {out}"
        );
    }

    /// `GENERIC_CANDIDATES` is a Rust/TS pair: `svg-fonts.ts` probes the
    /// same concrete candidates per generic family in the browser, and the
    /// two lists have drifted before (the sans list lost "FreeSans" on the
    /// TS side). This is a contract check, not a parser: slice the TS
    /// array literals and compare the quoted names in order.
    /// Resolved font lists always end with the symbol subset (deduped, never
    /// leading), including SVG font-family lists and string-literal-safe
    /// Typst rewrites.
    #[test]
    fn resolved_lists_end_with_symbol_fallback() {
        let book = &font_runtime().book;
        let known = book
            .families()
            .map(|(family, _)| family)
            .find(|family| is_text_family(book, family))
            .expect("the font book must carry some text family")
            .to_string();

        let list = resolve_family_list(&format!("\"{known}\""), book);
        assert_eq!(
            list.split(", ").last(),
            Some(SYMBOL_FAMILY),
            "SVG/text list must end with the symbol fallback: {list:?}"
        );

        let duplicated = resolve_family_list(
            &format!("\"{known}\", \"{SYMBOL_FAMILY}\", \"{SYMBOL_FAMILY}\""),
            book,
        );
        assert_eq!(
            duplicated.matches(SYMBOL_FAMILY).count(),
            1,
            "symbol fallback must be deduped: {duplicated:?}"
        );

        let out = resolve_typst_fonts(&format!("#set text(font: (\"{known}\"), size: 10pt)"), book);
        let start = out.find("font: (").expect("rewritten font list") + "font: (".len();
        let inside = out[start..].split(')').next().unwrap_or_default();
        assert!(
            inside.trim_end().ends_with(&format!("\"{SYMBOL_FAMILY}\"")),
            "rewritten Typst list must end with the symbol fallback: {out}"
        );

        // The __symbols__ sentinel resolves with the subset first.
        let sentinel = resolve_typst_fonts("#text(font: (\"__symbols__\"))[x]", book);
        let start = sentinel.find("font: (").expect("rewritten font list") + "font: (".len();
        let first = sentinel[start..]
            .split(',')
            .next()
            .unwrap_or_default()
            .trim()
            .trim_matches('"');
        assert_eq!(first, SYMBOL_FAMILY, "{sentinel}");

        // Code-block contents are string literals and are never rewritten.
        let raw = "#raw(\"font: (\\\"X\\\")\")\n\"font: (\\\"Y\\\")\"";
        assert_eq!(resolve_typst_fonts(raw, book), raw);
    }

    /// The Rust glyph manifest mirrors the TS `APP_SYMBOL_GLYPHS` array —
    /// same contract pattern as `GENERIC_CANDIDATES`.
    #[test]
    fn symbol_glyph_manifest_matches_ts() {
        let ts_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/lib/export/symbol-glyphs.ts");
        let ts = std::fs::read_to_string(&ts_path)
            .unwrap_or_else(|e| panic!("cannot read {}: {e}", ts_path.display()));
        let start = ts
            .find("export const APP_SYMBOL_GLYPHS")
            .expect("APP_SYMBOL_GLYPHS missing from symbol-glyphs.ts");
        let equals = start + ts[start..].find('=').expect("array assignment");
        let open = equals + ts[equals..].find('[').expect("array open");
        let close = open + ts[open..].find(']').expect("array close");
        let region = &ts[open + 1..close];
        let mut chars = Vec::new();
        let mut rest = region;
        while let Some(quote) = rest.find('"') {
            let after = &rest[quote + 1..];
            let end = after.find('"').expect("unterminated glyph string");
            let glyph = &after[..end];
            let mut iter = glyph.chars();
            let ch = iter.next().expect("empty glyph string");
            assert!(iter.next().is_none(), "multi-char glyph {glyph:?}");
            chars.push(ch);
            rest = &after[end + 1..];
        }
        assert_eq!(
            chars, APP_SYMBOL_GLYPHS,
            "APP_SYMBOL_GLYPHS drifted from symbol-glyphs.ts"
        );
    }

    #[test]
    fn generic_candidates_match_the_ts_lists() {
        let ts_path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/lib/export/svg-fonts.ts");
        let ts = std::fs::read_to_string(&ts_path)
            .unwrap_or_else(|e| panic!("cannot read {}: {e}", ts_path.display()));
        let start = ts
            .find("const GENERIC_CANDIDATES")
            .expect("GENERIC_CANDIDATES missing from svg-fonts.ts");
        let region = &ts[start..ts[start..].find("\n};").expect("unterminated object") + start];

        let ts_list = |key_token: &str| -> Vec<String> {
            let at = region.find(key_token).unwrap_or_else(|| {
                panic!("generic key {key_token:?} missing from the TS GENERIC_CANDIDATES")
            });
            let rest = &region[at + key_token.len()..];
            let body = &rest[rest.find('[').unwrap() + 1..rest.find(']').unwrap()];
            body.split('"')
                .enumerate()
                .filter(|(i, _)| i % 2 == 1)
                .map(|(_, name)| name.to_string())
                .collect()
        };

        for (kind, ts_key) in [
            ("sans", "\"sans-serif\":"),
            ("serif", "serif:"),
            ("mono", "monospace:"),
        ] {
            let ours = GENERIC_CANDIDATES
                .iter()
                .find(|(k, _)| *k == kind)
                .map(|(_, list)| *list)
                .unwrap();
            let ours: Vec<&str> = ours.to_vec();
            let theirs = ts_list(ts_key);
            assert_eq!(
                ours,
                theirs.iter().map(String::as_str).collect::<Vec<_>>(),
                "GENERIC_CANDIDATES[{kind:?}] drifted from svg-fonts.ts"
            );
        }
    }
}
