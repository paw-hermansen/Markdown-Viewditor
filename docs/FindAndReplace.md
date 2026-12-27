<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Find and Replace](https://paw-hermansen.github.io/Markdown-Viewditor/FindAndReplace.html)
> — or open `FindAndReplace.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

# Find and Replace

Find and replace searches the active document from a small dialog that
floats over the editor and viewer. It works the same in every view mode:
Edit, Split and Viewer always show the same matches and the same count,
and the same highlights — the dialog never depends on how the document
is being displayed.

## Quick Start

Press `Ctrl+F`, type a phrase, and press `Enter` to step through the
matches. Given this line:

```markdown
The recipe needs **two** eggs and ~~three~~ cups of flour.
```

searching `two eggs` finds one match — the search matches what you see
in the document, so the `**` between the words does not get in the way.
Press `Ctrl+H` to add the replace row, type a replacement and click
**Replace** to rewrite one match at a time, or **Replace All** for the
whole document in one undo step.

## Opening and Closing

| Key                     | Action                                          |
| ----------------------- | ----------------------------------------------- |
| `Ctrl+F`                | Open the dialog with just the search field      |
| `Ctrl+H`                | Open with the replace row, or toggle it away    |
| `Enter` / `Shift+Enter` | Next / previous match (also `F3` / `Shift+F3`)  |
| `Esc`                   | Close the dialog                                |

On macOS the chords follow platform convention instead: `⌘F` finds,
`⌥⌘F` replaces, `⌘G` / `⇧⌘G` step through matches (the `F3` and `⌘H`
chords belong to Mission Control and Hide there). Throughout the app,
including the About dialog's shortcut tables, `Ctrl` displays as `⌘`,
`Shift` as `⇧` and `Alt` as `⌥` on macOS.

- The replace row is added and removed with `Ctrl+H`. Opening with
  `Ctrl+F` always shows just the search field, whatever was open when
  you last closed.
- The dialog remembers your query and replacement text after closing.
- Select some text first and press `Ctrl+F` to search for it
  (single-line selections).
- Closing returns the cursor to wherever you were working.

## What Is Matched

### What you see

A plain query matches the document as it reads, across the markdown
that formats it. All of these find `hello world` in the source below:

```markdown
He said *hello* **world** twice.
He said hello
world across a wrapped line.
```

Whitespace is flexible the way the rendered page is: `hello world`
matches `hello  world` and a line break inside a wrapped sentence.

### What is written

Markdown syntax is searchable too — type it exactly as it appears in
the source. Searching `**world**` finds the literal characters in the
first line above, including the asterisks. The find bar shows where the
match lives with a *"matched in source"* chip, since the viewer has no
asterisks to point at.

### Regular expressions

The `.*` toggle switches to regular expressions matched against the raw
markdown source. `^` and `$` match line starts and ends. See
[Regular Expressions](#regular-expressions) below.

## The Highlight and the Chip

Everything about a match describes one region — the region replace
rewrites:

| Surface          | Shows                                    |
| ---------------- | ---------------------------------------- |
| Editor highlight | the region as written in the source      |
| Viewer highlight | the region's visible text                |
| Chip             | the region's source text                 |
| Replace          | rewrites exactly this region             |

For a plain match the region is just the matched text. It grows to
whole formatting elements when a match reaches into one — replacing
part of an element without the rest would leave stray `**` behind:

```markdown
Sizes: **small**, ***big-deal***.
```

Searching ` big` finds one match. It reaches into `***big-deal***` (the
space before it and its opening `***`), so the chip shows
`***big-deal***`: the editor highlights that whole span, the viewer
highlights `big-deal`, and replacing with ` huge` yields:

```markdown
Sizes: **small**, huge.
```

The `***` are consumed with the match — nothing orphaned remains.

## Replace

- **Replace** rewrites the current match and moves to the next one.
  Clicking it repeatedly steps through the document.
- **Replace All** rewrites every match as a single undo step.
- Replace edits the document itself: the viewer refreshes immediately,
  in every view mode.
- `Ctrl+Z` / `Ctrl+Shift+Z` (or `Ctrl+Y`) undo and redo, wherever the
  cursor is (`⌘Z` / `⇧⌘Z` on macOS).

Because a replace may consume formatting (above), the chip previews the
exact source that will be rewritten before you commit to it.

## Options

| Option              | What it does                                        | Example                                   |
| ------------------- | --------------------------------------------------- | ----------------------------------------- |
| Match case          | Distinguishes `Word` from `word`                    | `Word` finds one of `Word word`           |
| Whole word          | Matches only at word boundaries                     | `word` skips `password`                   |
| Regular expression  | Treats the query as a pattern over the raw source   | `v\d+` finds `v2` and `v10`               |

The options apply to all kinds of matching, and the match counter reads
`No results` or `Invalid pattern` when nothing matches or the pattern
does not compile.

## Regular Expressions

With the `.*` toggle on, the query is a regular expression over the raw
markdown source, and the replacement understands capture templates:

| Template | Replaces with            |
| -------- | ------------------------ |
| `$1`…`$9` | the corresponding capture group |
| `$&`     | the whole match          |
| `$$`     | a literal `$`            |

```markdown
Due 2026-12-08.
```

Searching `(\d{4})-(\d{2})-(\d{2})` with `.*` on and replacing with
`$3/$2/$1` produces `Due 08/12/2026.`

## Quirks

- **Matches that cut formatting replace the whole element.** Searching
  ` big` in `***big-deal***` and replacing would rewrite the entire
  `***big-deal***` — the chip always shows this beforehand.
- **The viewer highlights the visible form of a source match.** Searching
  `**world**` marks `world` in the viewer (the asterisks are not rendered
  there) while the editor marks the full `**world**`.
- **A match with no visible form outlines its block.** A heading's `# `
  prefix or text inside a math formula exists only in the source, so its
  block is outlined instead of highlighted.
- **Pretty symbols mark the display form.** With pretty symbols on
  ([Highlighted Languages](HighlightedLanguages.md#lean4-pretty-symbols)), a code
  block may show `ℕ` where the source says `Nat`: searching `Nat` matches and
  the mark lands on the symbol the viewer shows. The symbol itself (`ℕ`)
  exists only in the display, so it is not searchable. Replace rewrites the
  source form.
- **Footnote bodies, raw HTML blocks and diagram sources match
  literally.** The formatting-insensitive search covers the document
  body; inside those regions the query must match the source text
  exactly (or use a regex).
- **The dialog scales with the app zoom.** When space runs out its rows
  wrap to extra lines and the bar scrolls inside itself instead of
  spilling out of the window.
- **Matches refresh as you type.** Editing the document re-runs the
  search; the counter and highlights follow along.
- **The search covers the active document only.** Switching tabs keeps
  your query and applies it to the new document.
