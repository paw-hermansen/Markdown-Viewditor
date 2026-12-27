#!/usr/bin/env python3
"""Build the bundled Viewditor Symbols font subset.

Maintainer-only tool (requires fontTools/pyftsubset, not a runtime dependency).
It subsets DejaVu Sans Mono 2.37 to exactly the glyph manifest in
`src/lib/export/symbol-glyphs.ts` plus `.notdef`, renames the family/full/
PostScript names to Viewditor Symbols, and preserves the original copyright/
license name records (Bitstream Vera notice + DejaVu public-domain note).

Usage:
  python3 scripts/build-symbol-font.py [SOURCE] [--output PATH] [--download]

SOURCE is a local DejaVuSansMono.ttf (version 2.37), a path to the
dejavu-fonts-ttf-2.37.zip archive, or an http(s) URL to either. With no
SOURCE, common system locations are tried; `--download` fetches the pinned
DejaVu 2.37 release archive from SourceForge.

Output defaults to src/lib/styles/fonts/ViewditorSymbols.ttf.
"""

from __future__ import annotations

import argparse
import io
import re
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

try:
    from fontTools.subset import Options, Subsetter
    from fontTools.ttLib import TTFont
except ImportError:  # pragma: no cover - maintainer tool guard
    sys.exit(
        "fontTools is required: python3 -m pip install fonttools "
        "(or run with the environment that has pyftsubset installed)"
    )

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_TS = ROOT / "src/lib/export/symbol-glyphs.ts"
DEFAULT_OUTPUT = ROOT / "src/lib/styles/fonts/ViewditorSymbols.ttf"
REQUIRED_VERSION = "2.37"
DEJAVU_ZIP_URL = (
    "https://downloads.sourceforge.net/project/dejavu/dejavu/2.37/"
    "dejavu-fonts-ttf-2.37.zip"
)
COMMON_SOURCES = (
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"),
    Path("/usr/share/fonts/TTF/DejaVuSansMono.ttf"),
    Path("/usr/local/share/fonts/DejaVuSansMono.ttf"),
)
FAMILY_NAME = "Viewditor Symbols"
POSTSCRIPT_NAME = "ViewditorSymbols"


def read_manifest() -> list[str]:
    """Parse the literal `APP_SYMBOL_GLYPHS` array out of the TS manifest."""
    text = MANIFEST_TS.read_text(encoding="utf-8")
    match = re.search(
        r"export const APP_SYMBOL_GLYPHS\s*:\s*string\[\]\s*=\s*\[(.*?)\];",
        text,
        re.DOTALL,
    )
    if not match:
        raise SystemExit(f"APP_SYMBOL_GLYPHS array not found in {MANIFEST_TS}")
    glyphs = re.findall(r'"([^"]+)"', match.group(1))
    if not glyphs:
        raise SystemExit("APP_SYMBOL_GLYPHS parsed empty")
    for glyph in glyphs:
        if len(glyph) != 1:
            raise SystemExit(f"manifest entry is not a single glyph: {glyph!r}")
    return glyphs


def download_bytes(url: str) -> bytes:
    print(f"Downloading {url} ...")
    with urllib.request.urlopen(url, timeout=120) as response:
        return response.read()


def resolve_source(source: str | None, download: bool) -> Path:
    """Return a local TTFont source path (downloading/extracting if needed)."""
    tmp_dir = Path(tempfile.mkdtemp(prefix="viewditor-symbol-font-"))

    def extract_zip(data: bytes) -> Path:
        archive = tmp_dir / "dejavu-fonts.zip"
        archive.write_bytes(data)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            for name in zf.namelist():
                if name.endswith("/DejaVuSansMono.ttf") or name == "DejaVuSansMono.ttf":
                    target = tmp_dir / "DejaVuSansMono.ttf"
                    target.write_bytes(zf.read(name))
                    return target
        raise SystemExit("DejaVuSansMono.ttf not found inside archive")

    if source:
        if source.startswith(("http://", "https://")):
            data = download_bytes(source)
            if source.lower().endswith(".zip"):
                return extract_zip(data)
            target = tmp_dir / "DejaVuSansMono.ttf"
            target.write_bytes(data)
            return target
        path = Path(source).expanduser()
        if not path.exists():
            raise SystemExit(f"source font not found: {path}")
        if path.suffix.lower() == ".zip":
            return extract_zip(path.read_bytes())
        return path

    for candidate in COMMON_SOURCES:
        if candidate.exists():
            return candidate
    if download:
        return extract_zip(download_bytes(DEJAVU_ZIP_URL))
    raise SystemExit(
        "DejaVu Sans Mono 2.37 source not found. Pass a local path to "
        "DejaVuSansMono.ttf, or use --download.\n"
        f"Required source: DejaVu Sans Mono {REQUIRED_VERSION}\n"
        f"Pinned archive: {DEJAVU_ZIP_URL}"
    )


def font_version(font: TTFont) -> str:
    for record in font["name"].names:
        if record.nameID == 5:
            return record.toUnicode()
    return ""


def rename_font(font: TTFont) -> None:
    name_table = font["name"]
    original = list(name_table.names)
    combos = sorted(
        {
            (record.platformID, record.platEncID, record.langID)
            for record in original
            if record.nameID == 1
        }
    )
    for record in original:
        if record.nameID in (1, 3, 4, 16):
            name_table.setName(
                FAMILY_NAME,
                record.nameID,
                record.platformID,
                record.platEncID,
                record.langID,
            )
        elif record.nameID == 6:
            name_table.setName(
                POSTSCRIPT_NAME,
                record.nameID,
                record.platformID,
                record.platEncID,
                record.langID,
            )
    # Ensure a typographic-family record exists for every family language.
    for platform_id, encoding_id, language_id in combos:
        name_table.setName(FAMILY_NAME, 16, platform_id, encoding_id, language_id)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", help="DejaVuSansMono.ttf (2.37) or zip/URL")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument(
        "--download",
        action="store_true",
        help="download the pinned DejaVu 2.37 archive when no local source is found",
    )
    args = parser.parse_args()

    glyphs = read_manifest()
    source = resolve_source(args.source, args.download)
    font = TTFont(source)
    version = font_version(font)
    if REQUIRED_VERSION not in version:
        raise SystemExit(
            f"DejaVu Sans Mono {REQUIRED_VERSION} is required; "
            f"{source} reports {version!r}"
        )

    cmap = font.getBestCmap()
    missing = [glyph for glyph in glyphs if ord(glyph) not in cmap]
    if missing:
        raise SystemExit(
            "source font lacks manifest glyphs: "
            + " ".join(f"{glyph}(U+{ord(glyph):04X})" for glyph in missing)
        )

    options = Options()
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    subsetter = Subsetter(options=options)
    subsetter.populate(unicodes=[ord(glyph) for glyph in glyphs])
    subsetter.subset(font)

    wanted = {ord(glyph) for glyph in glyphs}
    remaining = set(font.getBestCmap())
    if remaining != wanted:
        extra = sorted(remaining - wanted)
        absent = sorted(wanted - remaining)
        raise SystemExit(
            f"subset cmap mismatch: extra={extra} missing={absent}"
        )

    rename_font(font)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    font.save(args.output)
    print(
        f"Wrote {args.output} ({args.output.stat().st_size} bytes, "
        f"{len(glyphs)} glyphs + .notdef)"
    )


if __name__ == "__main__":
    main()
