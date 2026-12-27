<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Highlighted Languages](https://paw-hermansen.github.io/Markdown-Viewditor/HighlightedLanguages.html)
> — or open `HighlightedLanguages.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

# Highlighted Languages

Fenced code blocks are syntax-highlighted with
[highlight.js](https://highlightjs.org). The app registers **104 languages
under 246 fence IDs** — the table below lists every one of them.

## How Fence Languages Work

- The language of a fence is the **first whitespace-separated token** of its
  info string: in ` ```python {title} `, the language is `python`. The
  `{...}` attribute syntax belongs to the extension fences below — except
  for the plugin-level `{source}` attribute, which every fence understands
  ([Showing the Source](#showing-the-source)); ordinary code fences otherwise
  ignore attributes.
- A fence with an **unknown language tag renders as plain code**. Nothing
  breaks; the block simply is not highlighted.
- A fence with **no language tag is auto-detected** among the registered
  languages. The hand-written grammars in [Custom DSLs](#custom-dsls) opt out
  of auto-detection (`disableAutodetect`) so they never claim a stray prose
  or `text` block — tag those fences explicitly and they highlight fine.
- Inline code can be tagged too: `` `code`{:.python} `` highlights as Python
  inside a sentence.
- The authoritative list is the registry,
  `src/lib/highlight/registry.ts`; `testing/Highlight-Languages.md` holds one
  sample block per language for a visual pass.

## Bundled Languages

These ship inside highlight.js itself. Most have shorter aliases — the
full list of accepted fence IDs is in the second column.

| Language | Fence IDs |
| -------- | -------- |
| `ada` | `ada` |
| `apache` | `apache`, `apacheconf` |
| `applescript` | `applescript`, `osascript` |
| `arduino` | `arduino`, `ino` |
| `armasm` | `arm`, `armasm` |
| `autohotkey` | `ahk`, `autohotkey` |
| `awk` | `awk` |
| `bash` | `bash`, `sh`, `shell`, `shellscript`, `zsh` |
| `c` | `c`, `h` |
| `clojure` | `clj`, `clojure`, `edn` |
| `cmake` | `cmake`, `cmake.in` |
| `coffeescript` | `coffee`, `coffeescript`, `cson`, `iced` |
| `cpp` | `c++`, `cc`, `cpp`, `cxx`, `h++`, `hh`, `hpp`, `hxx` |
| `crystal` | `cr`, `crystal` |
| `csharp` | `c#`, `cs`, `csharp` |
| `css` | `css` |
| `d` | `d` |
| `dart` | `dart` |
| `delphi` | `delphi`, `dfm`, `dpr`, `pas`, `pascal` |
| `diff` | `diff`, `patch` |
| `django` | `django`, `jinja`, `jinja2` |
| `dockerfile` | `docker`, `dockerfile` |
| `dos` | `bat`, `batch`, `cmd`, `dos` |
| `elixir` | `elixir`, `ex`, `exs` |
| `erlang` | `erl`, `erlang` |
| `fortran` | `f90`, `f95`, `fortran` |
| `fsharp` | `f#`, `fs`, `fsharp` |
| `glsl` | `glsl` |
| `go` | `go`, `golang` |
| `graphql` | `gql`, `graphql` |
| `groovy` | `groovy` |
| `handlebars` | `handlebars`, `hbs`, `html.handlebars`, `html.hbs`, `htmlbars` |
| `haskell` | `haskell`, `hs` |
| `haxe` | `haxe`, `hx` |
| `http` | `http`, `https` |
| `ini` | `ini`, `toml` |
| `java` | `java`, `jsp` |
| `javascript` | `cjs`, `javascript`, `js`, `jsx`, `mjs` |
| `json` | `json`, `json5`, `jsonc` |
| `kotlin` | `kotlin`, `kt`, `ktm`, `kts`, `ktx` |
| `latex` | `latex`, `tex` |
| `less` | `less` |
| `lisp` | `lisp` |
| `livescript` | `livescript`, `ls` |
| `llvm` | `llvm` |
| `lua` | `lua`, `pluto` |
| `makefile` | `mak`, `make`, `makefile`, `mk` |
| `markdown` | `markdown`, `md`, `mkd`, `mkdown` |
| `matlab` | `matlab`, `octave` |
| `nginx` | `nginx`, `nginxconf` |
| `nim` | `nim` |
| `nix` | `nix`, `nixos` |
| `objectivec` | `mm`, `obj-c`, `obj-c++`, `objc`, `objective-c++`, `objectivec` |
| `ocaml` | `ml`, `ocaml` |
| `perl` | `perl`, `pl`, `pm` |
| `php` | `php` |
| `plaintext` | `plaintext`, `text`, `txt` |
| `pony` | `pony` |
| `powershell` | `powershell`, `ps`, `ps1`, `pwsh` |
| `processing` | `pde`, `processing` |
| `prolog` | `prolog` |
| `properties` | `properties` |
| `protobuf` | `proto`, `protobuf` |
| `python` | `gyp`, `ipython`, `py`, `python` |
| `r` | `r` |
| `ruby` | `gemspec`, `irb`, `podspec`, `rb`, `ruby`, `thor` |
| `rust` | `rs`, `rust` |
| `scala` | `scala` |
| `scheme` | `scheme`, `scm` |
| `scss` | `scss` |
| `smalltalk` | `smalltalk`, `st` |
| `sml` | `sml` |
| `sql` | `sql` |
| `swift` | `swift` |
| `tcl` | `tcl`, `tk` |
| `thrift` | `thrift` |
| `twig` | `craftcms`, `twig` |
| `typescript` | `cts`, `mts`, `ts`, `tsx`, `typescript` |
| `vbnet` | `vb`, `vbnet` |
| `vbscript` | `vbs`, `vbscript` |
| `verilog` | `sv`, `svh`, `v`, `verilog` |
| `vhdl` | `vhdl` |
| `vim` | `vim`, `vimscript` |
| `wasm` | `wasm` |
| `x86asm` | `x86asm` |
| `xml` | `atom`, `html`, `plist`, `rss`, `svg`, `wsf`, `xhtml`, `xjb`, `xml`, `xsd`, `xsl` |
| `xquery` | `xpath`, `xq`, `xqm`, `xquery` |
| `yaml` | `yaml`, `yml` |

## Custom DSLs

Hand-written grammars for languages highlight.js does not ship. They follow
the same theme and export rules as everything else (see the
[Custom Themes token reference](CustomThemes.md#highlightjs-token-reference)).

| Language | Fence IDs |
| -------- | -------- |
| `agda` | `agda` |
| `baml` | `baml` |
| `clingo` | `asp`, `clingo`, `dlv` |
| `colang` | `co`, `colang` |
| `fstar` | `fst`, `fstar`, `fsti` |
| `gptscript` | `gptscript` |
| `idris` | `idr`, `idris`, `idris2` |
| `isabelle` | `isabelle`, `isar` |
| `lean4` | `lean`, `lean4` |
| `lmql` | `lmql` |
| `mermaid` | `mermaid` |
| `metamath` | `metamath` |
| `modelfile` | `modelfile`, `ollama` |
| `pddl` | `pddl` |
| `smtlib` | `smt`, `smtlib`, `z3` |
| `tla` | `tla`, `tlaplus` |

## Extension Fences (Not Highlighted)

Some fence IDs belong to the extension system and are **rendered, not
highlighted** — the code block becomes a diagram, formula or structure
instead. These IDs are reserved: a highlight grammar never sees them.

| Fence IDs | Renders as | Guide |
| --- | --- | --- |
| `mermaid` | Diagrams and charts | [Mermaid Diagrams](Mermaid.md) |
| `math` | KaTeX formulas | [Math Formulas](Math.md) |
| `smiles`, `smi` | Molecular structures | [Molecular Structures](Smiles.md) |
| `vega-lite`, `vegalite` | Vega-Lite charts | [Vega-Lite Charts](VegaLite.md) |
| `:::` containers | Layout grids and cells | [Layout Blocks](Layout.md) |

### Showing the Source

To display an extension fence's **source** instead of rendering it, add the
`{source}` attribute after the language:

```math {source}
\frac{1}{2}
```

The source is highlighted wherever a grammar exists: `math` shows LaTeX,
`vega-lite` shows JSON, and `mermaid` shows diagram source with the Mermaid
source grammar (the `mermaid` block in [Custom DSLs](#custom-dsls) above is
exactly that). `smiles` source has no grammar and shows as plain code. `:::`
layout blocks are directive containers and have no source form.

`{source}` is plugin-level: it never reaches extension options, and a fence
carrying it behaves as an ordinary code block everywhere — find and replace,
compatibility-level warnings included.

Two older workarounds still work: wrap the fence in a longer outer fence
(four backticks — what the [Math guide](Math.md) does to show its examples),
or tag the block with a plain language instead (` ```latex ` for formulas,
` ```json ` for charts).

## Tags We Deliberately Do Not Claim

Fence tags that mean different things to different people are avoided or
pinned so their meaning never depends on registration order:

- `mm` stays **Objective-C++** (highlight.js's own alias) — Metamath uses
  only `metamath`.
- `gpt` is *not* a GPTScript alias — people use it for chat transcripts.
  Use `gptscript`.
- `asp` is an **alias**, not the primary: answer set programming is
  `clingo` (or `dlv`), so Active Server Pages readers are never surprised
  by a primary tag.
- `js`/`jsx`/`mjs`/`cjs` and `ml` are pinned (`javascript` and `ocaml`
  respectively) because two grammars claim them each — the pin decides, not
  the loading order.

## In the Editor

The editor pane does **not** syntax-highlight source yet (a future
editor-polish track). What it does do for structured text:

- **Frontmatter zone** — YAML frontmatter between `---` delimiters at the
  very top of a document is tinted as a metadata block.
- **YAML lint** — malformed frontmatter YAML is underlined at the offending
  line, because broken YAML silently corrupts the frontmatter/skill card,
  the derived document title and export options. An empty frontmatter body
  is fine.

Frontmatter is what the Viewer shows as the frontmatter/skill card at the
top of the page.

## Pretty Symbols

Code blocks can display familiar source forms as their math symbols — `Nat`
becomes `ℕ`, `->` becomes `→` — while the source and the editor keep the real
text. Open **Settings** from the gear icon at the top right of the app toolbar
(between the update indicator and About), with `Ctrl+,` (`Cmd+,` on macOS), or
from the command palette. Under **Code blocks → Pretty symbols** choose:

| Mode | What changes |
| ---- | ------------ |
| **Off** (default) | Nothing — code shows exactly what was written |
| **Names** | `Nat Int Rat Real Complex` → `ℕ ℤ ℚ ℝ ℂ`; `And Or Not Iff` → `∧ ∨ ¬ ↔` |
| **Names + operators** | also `-> <= >= !=` → `→ ≤ ≥ ≠` |

Substitution is guided by the highlighter's own token classes, so it is safe
by construction: names substitute in type/keyword spans, operators in
operator spans and plain code — **never inside comments or strings**, and
never inside a longer identifier (`NatExpr` stays `NatExpr`). Lean 4 is the
first language with a table; Isabelle's `\<…>` symbol escapes are the natural
next one.

Deliberately *not* substituted (wrong, not pretty): `=>` → `↦` (`=>` is
mandatory in `match` arms and cannot be told apart from fun-arrows), `fun` →
`λ` (Mathlib disallows `λ`), and subscript sugar like `x1` → `x₁`.

Pretty symbols work in every rendered surface: the live Viewer, HTML and
HTML-bundle exports, DOCX/ODT, and the Typst PDF. The webview/HTML surfaces
and the PDF use the bundled `Viewditor Symbols` subset font (a renamed
DejaVu Sans Mono subset covering the app's generated symbols, including
`ℕ ℤ ℚ ℝ ℂ`, `∧ ∨ ¬ ↔`, `→ ≤ ≥ ≠`, checkboxes and list markers) so those
glyphs render identically on every machine; DOCX/ODT leave the same glyphs
to the word processor's font fallback.

A `{source}` fence opts out: `lean4 {source}` always shows the raw source
(it still gets syntax highlighting, but `Nat` / `->` stay as written) even
when a pretty mode is selected. DOCX/ODT/Typst exports behave the same way.

Copying from the Viewer copies the pretty form (`ℕ`); the saved source and
the editor keep `Nat`. Find and Replace matches the **source** form and marks
it over the symbol the Viewer shows — see
[Find and Replace](FindAndReplace.md).

## See Also

- [Custom Themes](CustomThemes.md) — styling `.hljs-*` tokens
- [Markdown Examples](Examples/Examples.md) — code blocks in context
- `testing/Highlight-Languages.md` — a sample block per language
