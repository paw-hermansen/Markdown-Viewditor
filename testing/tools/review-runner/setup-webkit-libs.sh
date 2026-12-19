#!/usr/bin/env bash
# Make Playwright's WebKit run where system libraries are missing — without
# root. The bundle's MiniBrowser wrapper sets LD_LIBRARY_PATH to its own
# lib dirs and nothing else, so the fix is to place the missing libraries
# there:
#
#   1. distro libraries are fetched rootlessly (`apt-get download` +
#      `dpkg-deb -x`) and copied in;
#   2. whatever remains gets an empty soname stub. That is sound for the
#      two libraries this currently covers — `libjxl.so.0.8` (no Ubuntu
#      release packages this soname) and `libbacktrace.so.0` (shipped
#      static-only) — both are only reached from code paths the review
#      runner never runs (image decoding, crash backtraces). The stubs
#      print "no version information" once at launch; that is expected.
#
# Usage:
#   npx playwright install webkit
#   bash testing/tools/review-runner/setup-webkit-libs.sh
#
# CI runs the same script (`npx playwright install-deps webkit` cannot be
# assumed to cover these). Idempotent: already-present libraries are left
# alone.
set -euo pipefail

BUNDLE="$(ls -d "${HOME}"/.cache/ms-playwright/webkit-*/minibrowser-wpe 2>/dev/null | sort | tail -1 || true)"
if [[ -z "$BUNDLE" ]]; then
  echo "no Playwright WebKit bundle found — run: npx playwright install webkit" >&2
  exit 1
fi
LIB="$BUNDLE/lib"
BIN="$BUNDLE/bin/MiniBrowser"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

missing_libs() {
  LD_LIBRARY_PATH="$LIB" /lib64/ld-linux-x86-64.so.2 --list "$BIN" 2>/dev/null \
    | awk '/not found/ { print $1 }' | sort -u
}

# Soname → Ubuntu package (for whatever Ubuntu happens to ship).
declare -A PROVIDER=(
  [libavif.so.16]=libavif16
  [libgav1.so.1]=libgav1-1
  [libyuv.so.0]=libyuv0
  [liblzma.so.5]=liblzma5
)

for lib in $(missing_libs); do
  pkg="${PROVIDER[$lib]:-}"
  [[ -n "$pkg" ]] || continue
  (cd "$WORK" && apt-get download "$pkg" >/dev/null 2>&1) || continue
  deb="$(ls "$WORK"/"${pkg}"_*.deb 2>/dev/null | head -1 || true)"
  [[ -n "$deb" ]] || continue
  dpkg-deb -x "$deb" "$WORK/extracted"
  file="$(find "$WORK/extracted" -name "$lib*" -type f | head -1 || true)"
  if [[ -n "$file" ]]; then
    cp "$file" "$LIB/$lib"
    echo "[lib] $lib <- $pkg"
  fi
done

for lib in $(missing_libs); do
  echo 'static int unused;' > "$WORK/empty.c"
  gcc -shared -fPIC -o "$LIB/$lib" -Wl,-soname,"$lib" "$WORK/empty.c"
  echo "[stub] $lib (soname stub — see the header comment)"
done

# Smoke test through the bundle's own wrapper (it sets the lib path).
if "$BUNDLE/MiniBrowser" --version >/dev/null 2>&1; then
  echo "webkit MiniBrowser starts: ok"
else
  echo "webkit MiniBrowser still fails to start:" >&2
  missing_libs >&2 || true
  exit 1
fi
