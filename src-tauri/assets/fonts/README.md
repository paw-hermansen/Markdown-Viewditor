# Embedded font allowlist

These faces are embedded into the binary (`include_bytes!` in
`src/commands/typst_export.rs`) and registered in the Typst compile font
book **before** system fonts. They are byte-identical copies of the same
files shipped in `typst-assets 0.15.1` (`files/fonts/`), vendored here so
the crate's `fonts` feature — which embeds 17 faces, ~10 MB — can stay
disabled.

| Face                          | Role                                                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `DejaVuSansMono.ttf`          | code-block face (the `generate.ts` code-font default); covers U+2610–2612 so `__checkmarks__` (☐☑) resolves to one deterministic family |
| `DejaVuSansMono-Bold.ttf`     | bold code tokens                                                                                                                        |
| `LibertinusSerif-Regular.otf` | serif rescue for the "unknown/generic → serif" fallback guarantee                                                                       |

Everything else resolves per machine against the system font book
(fontdb fallback in the font runtime) — the 2026-11-30 Fonts decision of
`.opencode/plans/typst-pdf-export.md` §2: cross-machine wrapping may
differ and is accepted.

Licenses: see `LICENSE-*.txt` next to each face and the entries in
`THIRD-PARTY-LICENSES.md` (Libertinus Serif: SIL OFL 1.1; DejaVu Sans
Mono: Bitstream Vera / Arev). Adding or removing a face here must update
all three places in the same commit (and the About dialog's component
list).
