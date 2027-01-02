# Releasing Markdown Viewditor

What to run, what each workflow produces, and where a human is required.
Reference details live in [`.agents/guides/release.md`](.agents/guides/release.md);
the manual tests are [`testing/TEST-PLAN.md`](testing/TEST-PLAN.md).

```mermaid
flowchart TD
    A["🧑‍💻 GitHub → run workflow 'Version Bump'<br/>select patch / minor / major"] --> B["Product: branch release/vX.Y.Z + PR to main<br/>(version bumps + CHANGELOG entry)"]
    B --> C["CI on the PR<br/>frontend & backend tests + Review Runner Gates"]
    B --> D["Release Gate → Full Test Suite<br/>Products: review artifacts per OS,<br/>zoom sweep, bundle-size gate,<br/>degraded-font PDF, platform cargo"]
    C --> E{"all checks green?"}
    D --> E
    E -->|"fail: fix on the release branch — checks re-run"| C
    E --> F["🧑‍💻 Manual test pass (TEST-PLAN)<br/>npm run test:review → out/latest.html<br/>+ manual-plan.md<br/>S0 delta + always-core + risk rows<br/>+ full pass on the rotation platform"]
    F --> G["🧑‍💻 Approve: merge the release PR<br/>(the only approval — the merge creates the tag)"]
    G --> H["Tag Release → pushes tag vX.Y.Z"]
    H --> I["Release Build"]
    H --> K["Release MSIX"]
    H --> L["Release Snap"]
    I --> J["Product: the GitHub Release —<br/>deb (amd64 + arm64), Windows installers,<br/>macOS universal DMG, updater signing,<br/>changelog body"]
    K --> M["Product: MSIX bundle artifact (x64 + arm64)"]
    L --> N["Product: Snap packages (amd64 + arm64)"]
    M --> O["🧑‍💻 Upload the MSIX to Partner Center<br/>(Microsoft re-signs)"]
```

## What each workflow produces

| Workflow                     | Product                                                                                                   | Used for                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Version Bump**             | branch `release/vX.Y.Z` + PR (version bumps + `CHANGELOG.md` entry)                                       | the review unit everything validates                    |
| **CI** (on the PR)           | green checks (tests, Review Runner Gates)                                                                 | merge                                                   |
| **Release Gate** (on the PR) | the Full Test Suite: `review-runner-*` artifacts per OS, zoom-sweep report, coverage, perf                | required for merge; artifacts feed the manual test pass |
| **Tag Release**              | tag `vX.Y.Z`                                                                                              | input for the three build workflows below               |
| **Release Build**            | the GitHub Release: `.deb` (amd64 + arm64), Windows installers, macOS universal DMG, signed updater files | what users download                                     |
| **Release MSIX**             | `.msixbundle` artifact (x64 + arm64)                                                                      | Partner Center upload                                   |
| **Release Snap**             | Snap packages (amd64 + arm64)                                                                             | Snap Store                                              |

## Steps

1. **On GitHub, run workflow `Version Bump` and select the bump type**
   (patch / minor / major). → branch `release/vX.Y.Z` and a PR to `main`
   containing the version bumps and the new `CHANGELOG.md` entry.
2. **Check the PR diff** — versions and changelog entry are right. The bump
   promotes the curated `## [Unreleased]` notes into the new version's section
   (leaving a fresh empty `## [Unreleased]` above it); if `Unreleased` was
   empty, the section is generated from the commit log since the previous tag.
3. **Wait for the PR checks** — frontend/backend tests and **Review
   Runner Gates** (the export matrix), and the **Release Gate**, which
   runs the Full Test Suite across every OS/arch: dual-engine review,
   zoom sweep, bundle-size gate, degraded-font PDFs, platform cargo
   tests, coverage, audit and the perf trend. Its `review-runner-*`
   artifacts hold the review sheets and exports per platform.
4. **Do the manual test pass** (before merging) —
   [`testing/TEST-PLAN.md`](testing/TEST-PLAN.md):
   - run `npm run test:review` per platform; open
     `testing/tools/review-runner/out/latest.html` and work from the
     `manual-plan.md` it writes;
   - always: the S0 delta review, 1.1–1.3 + 1.8, 7.1 + 7.7 + 7.7b, 8.5;
   - the risk rows `manual-plan.md` names (code changed since the last
     release tag);
   - the **full pass on the platform `manual-plan.md` names** (round-robin
     Linux → Windows → macOS, so every platform is fully covered within
     three releases). A risky change takes a full pass on the affected
     platform(s) regardless of the rotation.
5. **Approve: merge the release PR.** This is the release's only manual
   approval — the tag exists _because_ the PR merged, and branch
   protection requires the Release Gate, so a tag never points at
   unvalidated code.
6. **Watch the fan-out** (Tag Release pushes `vX.Y.Z`, then calls three
   build workflows): **Release Build** publishes the GitHub Release,
   **Release MSIX** uploads the `.msixbundle` artifact, **Release Snap**
   builds the Snaps.
7. **Upload the MSIX artifact to Partner Center** (Microsoft re-signs
   it) and submit for the Store.
8. **Spot-check** the published installers open and install. The detailed
   look already happened in step 4.

## If something fails

- **A gate fails on the release PR:** fix it on the release branch and
  push — the checks re-run and the PR re-validates. Nothing is tagged
  until it merges. To verify a fix before pushing again, run the Full
  Test Suite by hand against the release branch: **Actions → Full Test
  Suite → Run workflow**, pick the branch in "Use workflow from" (or
  `gh workflow run "Full Test Suite" --ref release/vX.Y.Z`).
- **The PR already merged but the build fails:** the tag exists; fix
  forward with a new `Version Bump` (patch). Never re-tag.
- **A manual test fails:** fix on the release branch like a gate failure;
  the manual rows you already passed can be skipped on the re-pass unless
  the fix touched their area (`manual-plan.md` will say).
