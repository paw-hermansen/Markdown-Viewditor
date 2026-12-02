#!/usr/bin/env python3
"""Raster-bench driver: run testing/tools/raster-bench in WebKitGTK.

Same engine stack as the app's wry webview on Linux (the engine the export
pipeline actually runs in), mirroring testing/tools/zoom-sweep conventions.

Requirements:
  - Linux with `gir1.2-webkit2-4.1` and `python3-gi`
  - `npm run dev` running (default: http://localhost:5173)
  - a display; use `xvfb-run -a python3 raster-bench.py` when headless

Usage:
  python3 raster-bench.py [--url URL] [--out FILE] [--timeout SECONDS]

Prints a summary to stdout and writes the full JSON result to --out
(default: /tmp/opencode/raster-bench-webkit.json).
"""

import argparse
import json
import os
import sys
import time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

DEFAULT_URL = "http://localhost:5173/"
DEFAULT_OUT = "/tmp/opencode/raster-bench-webkit.json"

POLL_MS = 500

# Kick the harness module inside the loaded app page (idempotent — the
# module guards against double import via window.__RASTER_BENCH_STARTED__).
START_HARNESS = (
    "import('/testing/tools/raster-bench/bench.ts').then(() => 'started', "
    "(e) => { window.__RASTER_BENCH__ = { error: 'import failed: ' + String(e) }; "
    "window.__RASTER_BENCH_DONE__ = true; })"
)


def run_js(webview: WebKit2.WebView, script: str) -> str | None:
    """Evaluate `script` in the page and return its string result, or None."""
    result = {}

    def done(_webview, res):
        try:
            js_result = webview.run_javascript_finish(res)
        except Exception:
            result["value"] = None
            return
        value = None
        # WebKit2 >= 2.22 exposes get_js_value(); older API: get_value().
        try:
            jsv = js_result.get_js_value()
            if jsv is not None and not jsv.is_undefined():
                value = jsv.to_string()
        except AttributeError:
            try:
                jsv = js_result.get_value()
                if jsv is not None:
                    value = jsv.to_string()
            except Exception:
                value = None
        result["value"] = value

    webview.run_javascript(script, None, done)
    deadline = time.time() + 10
    while "value" not in result and time.time() < deadline:
        Gtk.main_iteration_do(False)
        time.sleep(0.01)
    return result.get("value")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--out", default=DEFAULT_OUT)
    parser.add_argument("--timeout", type=float, default=600.0)
    args = parser.parse_args()

    win = Gtk.Window(title="raster-bench")
    win.set_default_size(1024, 768)
    webview = WebKit2.WebView()
    win.add(webview)
    win.show_all()
    webview.load_uri(args.url)

    state = {"done": False, "json": None}
    started = time.time()

    def poll() -> bool:
        elapsed = time.time() - started
        if elapsed > args.timeout:
            print(f"ERROR: timeout after {args.timeout:.0f}s", file=sys.stderr)
            Gtk.main_quit()
            return False
        # Only start once the real page is loaded — an import on
        # about:blank fails with "no base URL".
        if run_js(webview, "location.href.startsWith('http') ? 'y' : 'n'") == "y":
            run_js(webview, START_HARNESS)
        status = run_js(
            webview,
            "document.getElementById('raster-bench-status')?.textContent ?? ''",
        )
        done_flag = run_js(webview, "window.__RASTER_BENCH_DONE__ === true")
        print(f"[{elapsed:6.1f}s] status: {status}", file=sys.stderr)
        if done_flag == "true":
            state["json"] = run_js(
                webview, "JSON.stringify(window.__RASTER_BENCH__)"
            )
            state["done"] = True
            Gtk.main_quit()
            return False
        return True

    GLib.timeout_add(POLL_MS, poll)
    Gtk.main()

    if not state["done"] or not state["json"]:
        return 1

    result = json.loads(state["json"])
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=2)
    print_summary(result, args.out)
    return 0


def print_summary(result: dict, out_path: str) -> None:
    if "error" in result:
        print(f"harness error: {result['error']}")
        return
    phase0 = result["phase0"]
    spike = result["spike"]
    print(f"engine: {result['meta']['userAgent']}")
    print(f"full result: {out_path}")
    print()
    print("Phase 0 — stage means (ms) per formula:")
    for dom in ("small", "padded"):
        agg = phase0["aggregate"][dom]
        wall = phase0["wallTimeProxyMs"][dom]
        print(f"  DOM={dom}  corpus wall time {wall:.0f} ms")
        for key, s in agg.items():
            print(f"    {key:18s} mean {s['meanMs']:8.2f}  sum {s['sumMs']:9.1f}")
    print()
    svg = result["svgRaster"]
    print(f"SVG raster ({svg['engine']}): mean per call {svg['meanPerCallMs']:.2f} ms")
    for run in svg["runs"]:
        print(
            f"  {run['name']:12s} mean {run['meanMs']:8.2f} ms"
            f"  cached {run['cachedMs']:6.2f} ms  ({run['bytes']} B)"
        )
    print()
    v = spike["verdict"]
    print("Spike #2:")
    print(f"  batchTranslationIdentical (C↔B): {v['batchTranslationIdentical']}")
    print(f"  spikeFidelityIdentical   (A↔C): {v['spikeFidelityIdentical']}")
    print(f"  C↔B differing pixels: {v['cbDifferingPixels']}  max channel delta: {v['cbMaxChannelDelta']}")
    probe = spike["fractionalProbe"]
    print(
        f"  fractional probe (0 vs 0.5 px): differing pixels {probe['differingPixels']}"
        f"  max channel delta {probe['maxChannelDelta']}"
    )
    ba = result["batchAcceptance"]
    bv = ba["verdict"]
    print()
    print("Phase 2 acceptance (batch vs single, Typst profile):")
    print(f"  identical: {bv['identical']}")
    print(
        f"  differing pixels: {bv['differingPixels']}  max channel delta:"
        f" {bv['maxChannelDelta']}  dims mismatched: {bv['dimsMismatched']}"
    )
    print(
        f"  corpus: {ba['singlesMs']:.0f} ms sequential singles ->"
        f" {ba['batchMs']:.0f} ms one batch"
    )
    ca = result["cacheAcceptance"]
    print()
    print("Phase 5 acceptance (cross-export cache, 20-formula corpus):")
    print(
        f"  first pass {ca['firstMs']:.0f} ms -> second pass {ca['secondMs']:.0f} ms"
        f" ({ca['speedup']:.1f}x)  hit bytes identical: {ca['hitBytesIdentical']}"
    )


if __name__ == "__main__":
    sys.exit(main())
