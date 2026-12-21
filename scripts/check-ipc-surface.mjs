#!/usr/bin/env node
/**
 * IPC surface check: every Tauri command registered in
 * `src-tauri/src/lib.rs` (`generate_handler!`) must have at least one
 * frontend caller — an `invoke("<name>")` literal in `src/` or `testing/`.
 *
 * Registered-but-uncalled commands are dead IPC surface: they still run
 * when invoked from the webview (this repo once shipped a recursive
 * `delete_file` nobody called). Unknown invoke literals are reported as
 * warnings only: they may target plugin commands.
 *
 * Run: node scripts/check-ipc-surface.mjs  (wired into `npm run lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL("..", import.meta.url)));
const rustEntry = join(root, "src-tauri", "src", "lib.rs");

/** Registered command names from `generate_handler![...]`. */
function registeredCommands() {
  const src = readFileSync(rustEntry, "utf8");
  const match = src.match(/generate_handler!\[([\s\S]*?)\]/);
  if (!match) {
    console.error(
      "check-ipc-surface: no generate_handler![] block in src-tauri/src/lib.rs",
    );
    process.exit(2);
  }
  return match[1]
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !entry.startsWith("//"));
}

/** `#[tauri::command]`-annotated function names in src-tauri/src. */
function definedCommands() {
  const names = new Set();
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (full.endsWith(".rs")) {
        const src = readFileSync(full, "utf8");
        for (const m of src.matchAll(
          /#\[tauri::command\][\s\S]{0,120}?\bfn\s+(\w+)/g,
        )) {
          names.add(m[1]);
        }
      }
    }
  };
  walk(join(root, "src-tauri", "src"));
  return names;
}

/** Frontend files scanned for `invoke("…")` literals. */
function invokeLiterals() {
  const names = new Map(); // command -> [files]
  const re = /\binvoke(?:<[^>]*>)?\(\s*["'`]([^"'`]+)["'`]/g;
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (/\.(ts|svelte|js|mjs)$/.test(full)) {
        const src = readFileSync(full, "utf8");
        for (const m of src.matchAll(re)) {
          const files = names.get(m[1]) ?? [];
          files.push(relative(root, full));
          names.set(m[1], files);
        }
      }
    }
  };
  for (const dir of ["src", "testing"]) {
    walk(join(root, dir));
  }
  return names;
}

const registered = registeredCommands();
const defined = definedCommands();
const invoked = invokeLiterals();

const dead = registered.filter((name) => !invoked.has(name));
const unregistered = [...defined].filter((name) => !registered.includes(name));

for (const name of dead) {
  console.error(
    `check-ipc-surface: registered command "${name}" has no frontend caller (invoke literal) — remove it from generate_handler! or wire it up`,
  );
}
for (const name of unregistered) {
  console.warn(
    `check-ipc-surface: #[tauri::command] "${name}" is not registered in generate_handler!`,
  );
}
for (const [name, files] of invoked) {
  if (!registered.includes(name) && !name.startsWith("plugin:")) {
    console.warn(
      `check-ipc-surface: invoke("${name}") has no registered command (checked ${files.join(", ")})`,
    );
  }
}

if (dead.length > 0) {
  process.exit(1);
}
console.log(
  `check-ipc-surface: ok (${registered.length} registered commands, all invoked from the frontend)`,
);
