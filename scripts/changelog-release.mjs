/**
 * Release-time CHANGELOG.md update, called by scripts/version-bump.sh.
 *
 * Follows the Keep a Changelog flow the repository documents:
 * - If the first `## [...]` heading is `## [Unreleased]` and has content,
 *   its notes are promoted into `## [version] - date` and a fresh empty
 *   `## [Unreleased]` is left above it. The generated commit log is not
 *   appended (it would duplicate the curated notes).
 * - If `## [Unreleased]` is empty or missing, the release section is generated
 *   from the commit log since the previous tag, and `## [Unreleased]` is
 *   ensured above it. A release can never end up without an entry.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const CHANGELOG_PREAMBLE = `# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
`;

/**
 * @param {string} line
 * @returns {boolean}
 */
const isHeading = (line) => /^## \[/.test(line);

/**
 * @param {string} line
 * @returns {boolean}
 */
const isBlank = (line) => line.trim() === "";

/**
 * @param {string[]} lines
 * @returns {string[]}
 */
function trimBlankEdges(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && isBlank(lines[start])) start += 1;
  while (end > start && isBlank(lines[end - 1])) end -= 1;
  return lines.slice(start, end);
}

/**
 * @param {string} text
 * @returns {string[]}
 */
function toLogLines(text) {
  const trimmed = text.replace(/\r\n/g, "\n").trim();
  return trimmed === "" ? [] : trimmed.split("\n");
}

/**
 * @param {string} content
 * @returns {string[]}
 */
function toLines(content) {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (normalized.endsWith("\n")) lines.pop();
  return lines;
}

/**
 * @typedef {{ version: string, date: string, commitLog: string }} ReleaseInfo
 */

/**
 * Apply a release to CHANGELOG.md content.
 *
 * @param {string} content
 * @param {ReleaseInfo} info
 * @returns {string}
 */
export function updateChangelog(content, { version, date, commitLog }) {
  const releaseHeading = `## [${version}] - ${date}`;
  const logLines = toLogLines(commitLog);
  const lines = toLines(content);
  const firstHeading = lines.findIndex(isHeading);

  /** @type {string[]} */
  let out;

  if (firstHeading === -1) {
    const preamble = trimBlankEdges(lines);
    out = preamble.length > 0 ? [...preamble, ""] : [];
    out.push("## [Unreleased]", "", releaseHeading);
    if (logLines.length > 0) out.push("", ...logLines);
  } else if (lines[firstHeading].trim() === "## [Unreleased]") {
    const nextHeading = lines.findIndex(
      (line, index) => index > firstHeading && isHeading(line),
    );
    const body = trimBlankEdges(
      lines.slice(
        firstHeading + 1,
        nextHeading === -1 ? lines.length : nextHeading,
      ),
    );
    const rest = nextHeading === -1 ? [] : lines.slice(nextHeading);

    out = [
      ...lines.slice(0, firstHeading),
      "## [Unreleased]",
      "",
      releaseHeading,
    ];
    if (body.length > 0) {
      out.push("", ...body);
    } else if (logLines.length > 0) {
      out.push("", ...logLines);
    }
    if (rest.length > 0) out.push("", ...rest);
  } else {
    out = [...lines.slice(0, firstHeading)];
    if (out.length > 0 && !isBlank(out[out.length - 1])) out.push("");
    out.push("## [Unreleased]", "", releaseHeading);
    if (logLines.length > 0) out.push("", ...logLines);
    out.push("", ...lines.slice(firstHeading));
  }

  return out.join("\n").replace(/\n+$/, "") + "\n";
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const [file, version, date] = process.argv.slice(2);
  if (!file || !version || !date) {
    console.error(
      "Usage: node scripts/changelog-release.mjs <CHANGELOG.md> <version> <date>",
    );
    process.exit(1);
  }

  const path = resolve(file);
  const existing = existsSync(path)
    ? readFileSync(path, "utf8")
    : CHANGELOG_PREAMBLE;
  const updated = updateChangelog(existing, {
    version,
    date,
    commitLog: process.env.RELEASE_COMMIT_LOG ?? "",
  });
  writeFileSync(path, updated);
}
