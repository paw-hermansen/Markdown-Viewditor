# Versioning & Releases

For the step-by-step release flow — what each workflow produces and where
a human approves — see [`RELEASING.md`](../../RELEASING.md). This guide
holds the reference details.

## Versioning

Releases are fully automated via GitHub Actions:

1. Go to **Actions → Version Bump → Run workflow** and select bump type (patch/minor/major)
2. Review and merge the auto-created PR
3. The release builds automatically on Linux, Windows, and macOS

The `release` environment restricts who can trigger version bumps.

### Release Pipeline

The release process spans these workflows:

1. **version-bump.yml** — Runs `scripts/version-bump.sh --files-only` to update version files, creates a `release/v{version}` branch, commits, and opens a PR to `main`. The changelog update is delegated to `scripts/changelog-release.mjs`: curated `## [Unreleased]` notes are promoted into `## [X.Y.Z] - date` (with a fresh empty `## [Unreleased]` left above), falling back to the commit log since the previous tag when `Unreleased` is empty.
2. **release-gate.yml** — Runs the full test suite on that PR. The branch protection rule on `main` must require this check for `release/v*` PRs, so failures are fixed on the release branch before merge and a tag never points at unvalidated code.
3. **tag-release.yml** — Triggered when the `release/v*` PR is merged to `main`. Creates and pushes a lightweight `v{version}` tag.
4. **release.yml** — Triggered by the tag push. Builds platform binaries (Linux, Windows, macOS) and creates a GitHub Release.
5. **release-msix.yml** — Triggered by the same tag push. Builds a multi-arch (x64 + arm64) MSIX bundle for Microsoft Store distribution.

### Branch protection on `main`

`main` requires these status checks to pass before merging:

- **Refresh docs HTML** — regenerates and, when needed, commits the docs
  HTML (`ci.yml`).
- **Checks & Tests (Frontend)** — `npm run check`, `npm run lint`,
  `npm test`.
- **Lint & Tests (Backend)** — `cargo clippy` (all targets and features,
  warnings denied) and `cargo test`.
- **Review Runner Gates (export matrix)** — the per-PR Chromium review
  runner (`ci.yml`): the export matrix catches render/export regressions
  before merge.
- **Full Test Suite (release gate)** — the whole full suite, on
  `release/v*` PRs only.

The full suite is in the required list _because_ of how `release-gate.yml`
is written: the workflow triggers on every PR to `main`, but its job
carries `if: startsWith(github.event.pull_request.head.ref, 'release/v')`.
On ordinary PRs the job reports _skipped_, and GitHub counts a skipped
job as passed for required checks — the requirement costs those PRs
nothing. On `release/v*` PRs the job runs the real suite and must pass
before the release branch merges. Since `tag-release.yml` only tags
merged `release/v*` branches, that merge requirement _is_ the release
gate. Dropping the check would let an unvalidated release branch merge
and get tagged.

Two rules keep required checks from blocking unrelated PRs:

1. **Never add workflow-level `paths:`/`branches:` filters to `ci.yml` or
   `release-gate.yml`.** A required check that never reports blocks the
   PR forever. The safe pattern — used by both workflows — is: the
   workflow always triggers on PRs to `main` and a job-level `if`
   decides. A skipped job passes the gate; a missing check does not.
2. **Never require checks that do not report on every PR.** The
   Platform Cargo (PR) jobs (`cargo test (windows-latest)`, …) trigger
   only on `src-tauri/**` changes, so requiring them would hang every
   frontend-only PR; cross-platform Rust is covered by the full suite's
   `cargo-platform` job instead. The full suite's own jobs (review
   runner per OS, zoom-sweep, bundle-size, font-degraded,
   cargo-platform, coverage, audit, perf) run weekly, by hand, or on
   release PRs only. `coverage`, `audit` and `perf` are informational by
   design and must never gate.

An infrastructure outage (e.g. macOS runner capacity) can then only ever
block a `release/v*` PR — re-run the failed jobs when capacity frees up.

### Release gates

The full test suite ([`full-test-suite.yml`](../../.github/workflows/full-test-suite.yml))
is the tier that does not run on every PR: the review runner across all
shipped OS/arch with contact sheets and PDF font gates, the Mermaid zoom
sweep, the bundle-size gate below, the degraded (DejaVu-less) font
export, platform cargo tests, coverage, audits and the raster-bench
trend. Run it by hand from **Actions → Full Test Suite → Run workflow** — pick
a branch in the "Use workflow from" dropdown to run it against a PR's
code (e.g. after a major library update), or `gh workflow run "Full Test
Suite" --ref <branch>`. The entry appears there once `full-test-suite.yml` is
on `main`; until then GitHub registers no manual run for it. It also
runs weekly. The per-PR tier (lint, check, vitest,
cargo, Chromium review gates) lives in `ci.yml`; see
[test-automation.md](test-automation.md) for the full map.

Bundle size budget (amd64 deb): 18 MB

The `bundle-size` job parses that line and fails when the `.deb` exceeds
it. It sits above the current ~15.6 MB artifact and far below the ~10 MB
that embedding the Typst font set would add — the regression the budget
exists to catch. Windows and macOS bundle sizes are still a manual S9.3
check.

### Microsoft Store Distribution

The MSIX bundle is built using [`@choochmeque/tauri-windows-bundle`](https://github.com/Choochmeque/tauri-windows-bundle).
Configuration lives under `src-tauri/gen/windows/`:

- `bundle.config.json` — MSIX identity, publisher, capabilities, extensions
- `AppxManifest.xml.template` — manifest template with `{{PLACEHOLDER}}` variables
- `Assets/` — Store icon tiles (scale/targetsize variants)

Build locally: `npm run tauri:windows:build -- --arch x64,arm64`

The MSIX workflow produces a `.msixbundle` artifact containing both x64 and arm64 builds.
Upload it manually to [Partner Center](https://partner.microsoft.com/) for Store submission.
Microsoft re-signs MSIX packages for free — no code signing certificate needed.

Store identity values (from Partner Center):

- `Package/Identity/Name`: `PawHermansen.MarkdownViewditor`
- `Package/Identity/Publisher`: `CN=15E8FDBE-19B2-435E-B9C3-FF697C5E3B1B`
