<!-- export: skip -->
> **Note** — this documentation uses Markdown extensions (math, chemistry,
> diagrams, layouts) that not every Markdown viewer renders correctly. Read
> this page rendered in your browser: [Highlighted Languages](https://paw-hermansen.github.io/Markdown-Viewditor/HighlightedLanguages.html)
> — or open `HighlightedLanguages.md` in [Markdown Viewditor](https://github.com/paw-hermansen/Markdown-Viewditor).
<!-- export: !skip -->

# Highlighted Languages

Fenced code blocks are syntax-highlighted with
[highlight.js](https://highlightjs.org). The app includes **112 languages
under 258 fence IDs** — the full list is in the
[Language Reference](#language-reference).

## Writing Highlighted Code

Put a language tag after the opening backticks of a fence. The code on the
right is written with the Markdown on the left:

::: {cols=2 border}
````markdown
```python
def greet(name: str) -> str:
    return f"Hello, {name}!"

print(greet("Ada"))  # Hello, Ada!
```
````
|||
```python
def greet(name: str) -> str:
    return f"Hello, {name}!"

print(greet("Ada"))  # Hello, Ada!
```
:::

### Language Tags and Aliases

- The language is the **first word** after the opening backticks. Extra text
  after it is ignored (except the `{source}` attribute described under
  [Showing the Source](#showing-the-source)).
- Most languages accept short aliases: `py` for Python, `js` and `jsx` for
  JavaScript, `ts` and `tsx` for TypeScript, `sh` for Bash, `yml` for YAML,
  `rs` for Rust. The [Language Reference](#language-reference) lists every
  accepted tag.
- A fence with an **unknown tag renders as plain code** — nothing breaks; the
  block simply is not highlighted.
- A fence with **no tag is auto-detected**. A few specialized languages are
  not considered by auto-detection; tag those explicitly.
- Inline code can be tagged too: `` `code`{:.python} `` highlights as Python
  inside a sentence.

### Examples

A few examples of highlighted code blocks.

**Python** (`python`, `py`)

```python
from dataclasses import dataclass

@dataclass
class Point:
    x: float
    y: float

    def distance_to(self, other: "Point") -> float:
        """Euclidean distance between two points."""
        return ((self.x - other.x) ** 2 + (self.y - other.y) ** 2) ** 0.5
```

**JavaScript and TypeScript** (`javascript`/`js`, `typescript`/`ts`)

```typescript
type Point = { x: number; y: number };

function distance(a: Point, b: Point): number {
  // Pythagorean theorem
  return Math.hypot(b.x - a.x, b.y - a.y);
}

console.log(distance({ x: 0, y: 0 }, { x: 3, y: 4 })); // 5
```

**Rust** (`rust`, `rs`)

```rust
fn main() {
    let numbers = vec![1, 2, 3, 4];
    let sum: i32 = numbers.iter().sum();
    println!("sum = {sum}"); // sum = 10
}
```

**Diff** (`diff`, `patch`)

```diff
--- a/greet.py
+++ b/greet.py
@@ -1,3 +1,3 @@
 def greet(name: str) -> str:
-    return f"Hello, {name}!"
+    return f"Hello, {name}! Welcome!"
```

## Blocks That Render Instead of Highlighting

Some fence IDs belong to the extension system. They are **rendered, not
highlighted** — the block becomes a diagram, formula, chart or layout rather
than code. These IDs are reserved: the syntax highlighter never sees them.

| Fence IDs | Renders as | Guide |
| --- | --- | --- |
| `mermaid` | Diagrams and charts | [Mermaid Diagrams](Mermaid.md) |
| `math` | KaTeX formulas | [Math Formulas](Math.md) |
| `smiles`, `smi` | Molecular structures | [Molecular Structures](Smiles.md) |
| `vega-lite`, `vegalite` | Vega-Lite charts | [Vega-Lite Charts](VegaLite.md) |
| `:::` containers | Layout grids and cells | [Layout Blocks](Layout.md) |

### Showing the Source

To display an extension block's source instead of rendering it, add the
`{source}` attribute after the language (the explicit `{source=true}` form is
equivalent):

````markdown
```math {source}
\frac{1}{2}
```
````

It renders as syntax-highlighted LaTeX:

```math {source}
\frac{1}{2}
```

The source is highlighted wherever a grammar exists: `math` as LaTeX,
`vega-lite` as JSON, and `mermaid` with the Mermaid source grammar. `smiles`
has no source grammar and appears as plain code; `:::` layout blocks have no
source form.

Set it positionally for the following blocks with the block's directive, for
example `<!-- mermaid: source=true -->`; `source=false` or `!source` turns it
back off.

A `{source}` fence behaves like an ordinary code block everywhere, including
find and replace. As shortcuts, you can also tag the block with a plain
language instead (`latex` for formulas, `json` for charts) or wrap the fence
in a longer outer fence.

## Lean4 Pretty Symbols

Code blocks can display familiar source forms as their math symbols — `Nat`
becomes `ℕ` and `->` becomes `→` — while the source and the editor keep the
real text.

Open **Settings** from the gear icon at the top right of the app toolbar
(between the update indicator and About), with `Ctrl+,` (`Cmd+,` on macOS), or
from the command palette. Under **Code blocks → Pretty symbols** choose:

| Mode | What changes |
| ---- | ------------ |
| **Off** (default) | Nothing — code shows exactly what was written |
| **Names** | `Nat Int Rat Real Complex` → `ℕ ℤ ℚ ℝ ℂ`; `And Or Not Iff` → `∧ ∨ ¬ ↔` |
| **Names + operators** | also `-> <= >= !=` → `→ ≤ ≥ ≠` |

- Substitution follows the highlighter's tokens, so it never changes comments
  or strings, or part of a longer name (`NatExpr` stays `NatExpr`). Lean 4 is
  currently the only language with a symbol table. Not every symbol is
  rewritten: for example `=>` and `fun` are left alone because they have other
  meanings in Lean.
- Pretty symbols appear in the live Viewer and in HTML, DOCX/ODT and Typst PDF
  exports.
- A `{source}` fence opts out: `lean4 {source}` always shows the raw source,
  still syntax-highlighted, even when a pretty mode is selected (exports
  included).
- Copying from the Viewer copies the pretty form (`ℕ`); the saved file and the
  editor keep `Nat`. Find and Replace matches the **source** form and marks it
  over the symbol the Viewer shows — see
  [Find and Replace](FindAndReplace.md).

## Language Reference

Every supported language and the fence IDs that select it. The first column is
the language name; the second lists every accepted fence ID, aliases included.

| Language | Fence IDs |
| -------- | --------- |
| `abnf` | `abnf` (for syntax diagrams see [Mermaid - Railroad Diagrams](Mermaid.md)) |
| `ada` | `ada` |
| `agda` | `agda` |
| `apache` | `apache`, `apacheconf` |
| `applescript` | `applescript`, `osascript` |
| `arduino` | `arduino`, `ino` |
| `armasm` | `arm`, `armasm` |
| `autohotkey` | `ahk`, `autohotkey` |
| `awk` | `awk` |
| `baml` | `baml` |
| `bash` | `bash`, `sh`, `shell`, `shellscript`, `zsh` |
| `bnf` | `bnf` (to show visually see ) |
| `c` | `c`, `h` |
| `clingo` | `asp`, `clingo`, `dlv` |
| `clojure` | `clj`, `clojure`, `edn` |
| `cmake` | `cmake`, `cmake.in` |
| `coffeescript` | `coffee`, `coffeescript`, `cson`, `iced` |
| `colang` | `co`, `colang` |
| `coq` | `coq` |
| `cpp` | `c++`, `cc`, `cpp`, `cuda`, `cxx`, `h++`, `hh`, `hpp`, `hxx` |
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
| `ebnf` | `ebnf` (for syntax diagrams see [Mermaid - Railroad Diagrams](Mermaid.md)) |
| `elixir` | `elixir`, `ex`, `exs` |
| `erlang` | `erl`, `erlang` |
| `fortran` | `f90`, `f95`, `fortran` |
| `fsharp` | `f#`, `fs`, `fsharp` |
| `fstar` | `fst`, `fstar`, `fsti` |
| `glsl` | `glsl` |
| `go` | `go`, `golang` |
| `gptscript` | `gptscript` |
| `graphql` | `gql`, `graphql` |
| `groovy` | `groovy` |
| `handlebars` | `handlebars`, `hbs`, `html.handlebars`, `html.hbs`, `htmlbars` |
| `haskell` | `haskell`, `hs` |
| `haxe` | `haxe`, `hx` |
| `http` | `http`, `https` |
| `idris` | `idr`, `idris`, `idris2` |
| `ini` | `ini`, `toml` |
| `isabelle` | `isabelle`, `isar` |
| `java` | `java`, `jsp` |
| `javascript` | `cjs`, `javascript`, `js`, `jsx`, `mjs` |
| `json` | `json`, `json5`, `jsonc` |
| `julia` | `julia` |
| `kotlin` | `kotlin`, `kt`, `ktm`, `kts`, `ktx` |
| `latex` | `latex`, `tex` |
| `lean4` | `lean`, `lean4` |
| `less` | `less` |
| `lisp` | `lisp` |
| `livescript` | `livescript`, `ls` |
| `llvm` | `llvm` |
| `lmql` | `lmql` |
| `lua` | `lua`, `pluto` |
| `makefile` | `mak`, `make`, `makefile`, `mk` |
| `markdown` | `markdown`, `md`, `mkd`, `mkdown` |
| `matlab` | `matlab`, `octave` |
| `mermaid` | `mermaid` |
| `metamath` | `metamath` |
| `modelfile` | `modelfile`, `ollama` |
| `nginx` | `nginx`, `nginxconf` |
| `nim` | `nim` |
| `nix` | `nix`, `nixos` |
| `objectivec` | `mm`, `obj-c`, `obj-c++`, `objc`, `objective-c++`, `objectivec` |
| `ocaml` | `ml`, `ocaml` |
| `pddl` | `pddl` |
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
| R | `r` |
| `ruby` | `gemspec`, `irb`, `podspec`, `rb`, `ruby`, `thor` |
| `rust` | `rs`, `rust` |
| `sas` | `sas` |
| `scala` | `scala` |
| `scheme` | `scheme`, `scm` |
| `scss` | `scss` |
| `smalltalk` | `smalltalk`, `st` |
| `sml` | `sml` |
| `smtlib` | `smt`, `smtlib`, `z3` |
| `sql` | `sql` |
| `stan` | `stan`, `stanfuncs` |
| `stata` | `ado`, `do`, `stata` |
| `swift` | `swift` |
| `tcl` | `tcl`, `tk` |
| `thrift` | `thrift` |
| `tla` | `tla`, `tlaplus` |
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

## See Also

- [Custom Themes](CustomThemes.md) — styling `.hljs-*` tokens
- [Math Formulas](Math.md), [Mermaid Diagrams](Mermaid.md),
  [Molecular Structures](Smiles.md), [Vega-Lite Charts](VegaLite.md),
  [Layout Blocks](Layout.md) — blocks that render instead of highlighting
- [Markdown Examples](Examples/Examples.md) — code blocks in context
