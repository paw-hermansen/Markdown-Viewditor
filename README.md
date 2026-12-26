# Markdown Viewditor

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](../../releases/latest)

Markdown Viewditor is an advanced and fast, cross-platform Markdown viewer and editor for technical minds - turning plain-text notations across science, engineering, data, and AI into publication-ready documents.

![Screendump](screendumps/Screendump.png)

## Get Markdown Viewditor

**From a store** (recommended — installs and updates itself):

- **[Microsoft Store](https://apps.microsoft.com/detail/9pp5rxvx3llh)** — Windows 10 and 11
- **[Snap Store](https://snapcraft.io/markdown-viewditor)** — Ubuntu, Debian, Fedora, Manjaro and more:
  `sudo snap install markdown-viewditor`

**Direct downloads** — the GitHub [Releases page](../../releases/latest) has install
packages for Windows, macOS, and Linux:

| Your machine                              | File to download                                                                         |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| Windows 64-bit (almost all PCs)           | `MarkdownViewditor_*_x64-setup.exe` (recommended) or `MarkdownViewditor_*_x64_en-US.msi` |
| macOS — Apple Silicon (M1–M4) and Intel   | `MarkdownViewditor_*_universal.dmg`                                                      |
| Linux Debian/Ubuntu… — Intel/AMD          | `MarkdownViewditor_*_amd64.deb`                                                          |
| Linux Debian/Ubuntu… — ARM (Raspberry Pi) | `MarkdownViewditor_*_arm64.deb`                                                          |
| Linux Fedora/RHEL… — Intel/AMD            | `MarkdownViewditor-*.x86_64.rpm`                                                         |
| Linux Fedora/RHEL… — ARM                  | `MarkdownViewditor-*.aarch64.rpm`                                                        |

Not sure which processor your Linux box has? `uname -m` answers: `x86_64` is
Intel/AMD, `aarch64` is ARM.

<details>
<summary>Install steps and first-launch notes</summary>

**Windows** — open the downloaded `.exe` and follow the setup program. If
Windows shows a blue **"Windows protected your PC"** message, click **More
info** and then **Run anyway**: the app is not code-signed (to keep releases
free), so this warning is expected and harmless. The `.msi` is the same app
as a classic Windows Installer package.

**macOS** — open the `.dmg` and drag **Markdown Viewditor** onto the
**Applications** folder. On first launch macOS refuses to open the app (it is
not code-signed): click **OK**, then right-click the app in Finder, choose
**Open**, and click **Open** again. In a terminal the one-time command is:

```bash
xattr -dr com.apple.quarantine "/Applications/Markdown Viewditor.app"
```

**Linux** — double-click the downloaded package and install it in your
distribution's graphical package installer, or from a terminal (in the folder
you downloaded to):

- `.deb`: `sudo apt install ./MarkdownViewditor_*_amd64.deb`
- `.rpm`: `sudo dnf install ./MarkdownViewditor-*.x86_64.rpm`

</details>

**Updates** — Windows, macOS and Linux (deb/rpm) builds update in place via
**Help → About → Check for Updates** (auto-check is optional). Microsoft
Store and Snap installs update through the store's own update routine.
(`*.sig` files and `latest.json` on the Releases page feed the built-in
updater.)

## Plain Text In, Publication Out

Everything you write is portable plain text — no proprietary markup, no
presentation baked into the source. The look is decided by themes: pick one
of the eight built-in dark/light themes or bring your own CSS, and the same
document follows along. That is what makes documents written in Markdown
Viewditor durable: the meaning lives in the text, the appearance is a
setting.

The same source rendered with two of the built-in themes:

|                                                      |                                                    |
| ---------------------------------------------------- | -------------------------------------------------- |
| ![Light theme](screendumps/examples/theme-light.png) | ![Dark theme](screendumps/examples/theme-dark.png) |

## What It Does

### Writing and navigation

- **Live preview** — the rendered document updates as you type; three view
  modes (editor, split, view) with **scroll sync**
- **Tabs** — open several documents at once (multi-select in the Open dialog,
  several files on the command line); each tab keeps its own view mode, split
  ratio and undo history, and the tabs come back after a restart
- **Zoom** — scale the app (70%–300%) with `Ctrl +` / `Ctrl -` / `Ctrl 0`,
  `Ctrl`+mouse wheel, or the status bar control
- **Find and replace** — search, highlight and replace in every view mode
  ([guide](https://paw-hermansen.github.io/Markdown-Viewditor/FindAndReplace.html))
- **YAML frontmatter** — rendered as a card, including AI agent
  [SKILL.md](https://agentskills.io) files; raw HTML works alongside the
  markdown

### Technical notation

Plain-text notations from science, engineering and data, rendered
beautifully — the images below are produced by the app.

- **Math and chemical formulas** — KaTeX with
  [mhchem](https://mhchem.github.io/MathJax-mhchem/): equations, isotopes and
  physical units, in the delimiter styles of all major AI chatbots.
  [Math Formulas](https://paw-hermansen.github.io/Markdown-Viewditor/Math.html) ·
  [Chemical Formulas](https://paw-hermansen.github.io/Markdown-Viewditor/Chemistry.html)

  ![Math](screendumps/examples/math.png)

- **Mermaid diagrams** — flowcharts, sequence, class, state, ER, Gantt, pie,
  mind maps and more, with themes that follow the app.
  [Mermaid Diagrams](https://paw-hermansen.github.io/Markdown-Viewditor/Mermaid.html)

  ![Mermaid](screendumps/examples/mermaid.svg)

- **Molecular structures** — organic chemistry from plain-text SMILES
  ([smiles-drawer](https://github.com/reymond-group/smilesDrawer)), with
  scale, alignment and color options per block.
  [Molecular Structures](https://paw-hermansen.github.io/Markdown-Viewditor/Smiles.html)

  ![Molecular structure](screendumps/examples/smiles.svg)

- **Vega-Lite charts** — line, bar and scatter charts from raw
  [Vega-Lite](https://vega.github.io/vega-lite/) JSON: layers, transforms
  (trend lines, smoothing), log/time scales, KaTeX labels — self-contained,
  never fetching from the network.
  [Vega-Lite Charts](https://paw-hermansen.github.io/Markdown-Viewditor/VegaLite.html)

  ![Vega-Lite chart](screendumps/examples/vega-lite.svg)

- **Layout blocks** — `:::` containers with `|||` cells put text side by side
  with structures, charts, math and tables, in rows or grids.
  [Layout Blocks](https://paw-hermansen.github.io/Markdown-Viewditor/Layout.html)

  ![Layout](screendumps/examples/layout.png)

### Made for AI-generated markdown

Paste math from any major AI chatbot and it just renders — each model's
delimiter style is supported:

| Delimiter (inline) | Delimiter (block)                                 | As used by                       |
| ------------------ | ------------------------------------------------- | -------------------------------- |
| `\( … \)`          | `\[`<br>&thinsp; `…` <br>`\]`                     | ChatGPT, Claude                  |
| `$ … $`            | `$$` `…` `$$`                                     | Copilot / GitHub, Gemini, Claude |
|                    | `\begin{align}`<br>&thinsp; `…` <br>`\end{align}` | Many                             |
|                    | ` ```math`<br>&thinsp; `…` <br>` ``` `            | Many                             |

Pandoc delimiter rules (opening `$` not followed by space; closing `$` not
followed by digit) prevent false positives with prices like `$5 and $10`.

### Publishing

- **Export** — self-contained HTML, ODT (most word processors), DOCX and
  PDF/Print; diagrams export as inline vector SVG, and every export can use
  the current theme or a neutral printer-friendly style
- **Themes** — 8 built-in dark/light themes plus custom CSS themes
- **Markdown compatibility levels** — target a Markdown dialect and get soft
  editor warnings (see below)

## Documentation

The guides are **[rendered on GitHub Pages](https://paw-hermansen.github.io/Markdown-Viewditor/)**
— open them in a browser or in Markdown Viewditor. Their `.md` sources live
in [docs/](docs/); they use math, diagrams and layouts that plain Markdown
viewers (including GitHub) can't display.

| Guide                                                                                                 | Description                                                  |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| [Markdown Examples](https://paw-hermansen.github.io/Markdown-Viewditor/Examples/Examples.html)        | Syntax reference for all supported markdown features         |
| [Math Formulas](https://paw-hermansen.github.io/Markdown-Viewditor/Math.html)                         | KaTeX math rendering and delimiter syntax                    |
| [Chemical Formulas](https://paw-hermansen.github.io/Markdown-Viewditor/Chemistry.html)                | mhchem equations and physical units                          |
| [Mermaid Diagrams](https://paw-hermansen.github.io/Markdown-Viewditor/Mermaid.html)                   | Diagram types, host options and export behavior              |
| [Molecular Structures](https://paw-hermansen.github.io/Markdown-Viewditor/Smiles.html)                | SMILES input, display options and export behavior            |
| [Vega-Lite Charts](https://paw-hermansen.github.io/Markdown-Viewditor/VegaLite.html)                  | Charts from raw Vega-Lite JSON: layers, labels, themes       |
| [Layout Blocks](https://paw-hermansen.github.io/Markdown-Viewditor/Layout.html)                       | Side-by-side cells in rows and grids: widths, borders, scale |
| [Find and Replace](https://paw-hermansen.github.io/Markdown-Viewditor/FindAndReplace.html)            | Search, highlight and replace in every view mode             |
| [Custom Themes](https://paw-hermansen.github.io/Markdown-Viewditor/CustomThemes.html)                 | Creating and installing custom CSS themes                    |
| [Highlighted Languages](https://paw-hermansen.github.io/Markdown-Viewditor/HighlightedLanguages.html) | Syntax highlighting: every fence ID and how it works         |

There is also a gallery of **[example documents](https://paw-hermansen.github.io/Markdown-Viewditor/index.html)**
— lab reports, essays and summaries rendered in the app's themes.

## Markdown Compatibility Levels

The status bar exposes a level selector and a per-feature checklist so you can
target a compatibility level. When the document uses syntax that the chosen
level doesn't enable, the editor shows a lint warning on the relevant line and
the status bar shows an amber `⚠ N` badge. Rendering is never restricted —
this is a portability indicator, not a hard limit.

![Compatibility Levels](screendumps/CompatibilityLevels.png)

| Level    | Enabled features                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Basic    | CommonMark core only (untoggleable)                                                                                                               |
| GitHub   | Tables, strikethrough, task lists, bare-URL autolinks, footnotes, raw HTML, `$…$` math, Mermaid diagrams                                          |
| Advanced | All of GitHub + YAML frontmatter, LaTeX delimiters (`\(…\)`, `\[…\]`), `\ce{…}` chemistry, `==highlight==`, extension settings, SMILES structures |
| Custom   | Whatever you toggle on                                                                                                                            |

Raw HTML is a toggle because it is the most practically relevant portability
knob (GitHub sanitizes a subset, many renderers strip it, and it's a security
surface): default off at Basic, on at GitHub+Advanced. The `<https://…>`
autolink form is CommonMark basic and never triggers the "autolinks" toggle —
that toggle is for bare-URL autolinks.

## Themes

### Examples of Built-in themes

![Github Dark](screendumps/ThemeGithubDark196.png)
![Atom One Dark](screendumps/ThemeAtomOneDark196.png)
![Nord Light](screendumps/ThemeNordLight196.png)
![Github Light](screendumps/ThemeGithubLight196.png)

### Custom Themes

See the [Custom Themes guide](https://paw-hermansen.github.io/Markdown-Viewditor/CustomThemes.html)
for the full reference, and example themes in [docs/themes/](./docs/themes/).
To make a new custom theme available in the app, copy a custom theme `.css`
file to the themes directory:

| Platform | Path                                                                               |
| -------- | ---------------------------------------------------------------------------------- |
| Linux    | `~/.local/share/io.github.paw-hermansen.markdown-viewditor/themes/`                |
| macOS    | `~/Library/Application Support/io.github.paw-hermansen.markdown-viewditor/themes/` |
| Windows  | `%APPDATA%\io.github.paw-hermansen.markdown-viewditor\themes\`                     |

Theme type (dark/light) is auto-detected from the CSS content.

The example custom theme [Custom Theme Bubblegum](docs/themes/theme-bubblegum.css):

![Custom Theme Bubblegum](screendumps/ThemeCustomBubblegum196.png)

## AI-Augmented Development

This application was built with the help of [OpenCode](https://opencode.ai),
an AI-powered coding assistant. Development used different AI models, some free
and some paid. Also most of the documentation was written by AI.

I'm a Senior Software Developer and I wrote my first software back in the
1970's. Yes, around the time when smoking was normal, everyone said "10-4", were
fascinated by Lava Lamps, and listened to Disco music. Phones were anchored to a
geographic location instead of to a person and nobody had yet invented the Internet.
I've been building software for a living my entire career until I retired in 2025.

I'm still coding for fun and I couldn't find a Markdown viewer and editor
that I liked, so I used the summer 2026 to write the Markdown desktop app
that is perfect for me and at the same time to test if AI coding assistants
are any good.

It turned out that my AI assistant was surprisingly knowledgeable and understood
what I meant (most of the time). Sometimes my assistant lacked intelligence
and experience and therefore it required constant supervision
and guidance from an experienced software developer - which in my experience is also true
for many human programmers.

Read more details on [my homepage](https://pawhermansen.dk/2026/09/13/what-is-wrong-with-ai-and-how-to-have-fun-doing-ai-augmented-coding/).

## Project Quick Start

Want to build from source instead? See [CONTRIBUTING.md](CONTRIBUTING.md) for
the full development setup. The short version:

1. **Install Rust** (required for Tauri) — see [rustup.rs](https://rustup.rs) for Windows, macOS, and Linux installers, then restart your terminal
2. **Install platform dependencies** — see the [Build Prerequisites](CONTRIBUTING.md#build-prerequisites) section (Linux requires extra system libraries)
3. **Install dependencies** and start the dev server:

```bash
npm install
npm run tauri dev
```

Markdown Viewditor targets desktop platforms (Linux, macOS, and Windows). Android and iOS are not release targets: while Tauri v2 could build for them, they are untested and unsupported.

All contributions are welcome! Anyone may [open an issue](../../issues) (bug reports and suggestions alike) or submit a pull request — whether human-created, AI-created, or any mix of both. All pull requests will be reviewed and approved or denied by the maintainer.

Please read the [Contributing Guide](CONTRIBUTING.md) for the PR workflow, checklists, and development setup, and the [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

For technical documentation on architecture, coding conventions, and the release pipeline, see [AGENTS.md](AGENTS.md).

## License

MIT — see [LICENSE](LICENSE) for details.
