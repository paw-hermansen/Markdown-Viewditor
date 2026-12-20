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

1. **version-bump.yml** — Runs `scripts/version-bump.sh --files-only` to update version files, creates a `release/v{version}` branch, commits, and opens a PR to `main`.
2. **release-gate.yml** — Runs the full test suite on that PR. The branch protection rule on `main` must require this check for `release/v*` PRs, so failures are fixed on the release branch before merge and a tag never points at unvalidated code.
3. **tag-release.yml** — Triggered when the `release/v*` PR is merged to `main`. Creates and pushes a lightweight `v{version}` tag.
4. **release.yml** — Triggered by the tag push. Builds platform binaries (Linux, Windows, macOS) and creates a GitHub Release.
5. **release-msix.yml** — Triggered by the same tag push. Builds a multi-arch (x64 + arm64) MSIX bundle for Microsoft Store distribution.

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
