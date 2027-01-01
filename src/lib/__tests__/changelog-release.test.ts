import { describe, it, expect } from "vitest";
import {
  CHANGELOG_PREAMBLE,
  updateChangelog,
} from "../../../scripts/changelog-release.mjs";

const withPreamble = (rest: string): string => `${CHANGELOG_PREAMBLE}\n${rest}`;

const release = {
  version: "1.8.0",
  date: "2027-01-01",
  commitLog: "- fix: generated entry (1234567)",
};

describe("updateChangelog", () => {
  it("promotes curated [Unreleased] notes into the release heading", () => {
    const content = withPreamble(`## [Unreleased]

- feat: curated note

## [1.7.1] - 2026-11-26

- fix: previous release
`);

    expect(
      updateChangelog(content, {
        ...release,
        commitLog: "- raw commit title (abcdef0)",
      }),
    ).toBe(
      withPreamble(`## [Unreleased]

## [1.8.0] - 2027-01-01

- feat: curated note

## [1.7.1] - 2026-11-26

- fix: previous release
`),
    );
  });

  it("falls back to the commit log when [Unreleased] is empty", () => {
    const content = withPreamble(`## [Unreleased]

## [1.7.1] - 2026-11-26

- fix: previous release
`);

    expect(updateChangelog(content, release)).toBe(
      withPreamble(`## [Unreleased]

## [1.8.0] - 2027-01-01

- fix: generated entry (1234567)

## [1.7.1] - 2026-11-26

- fix: previous release
`),
    );
  });

  it("adds [Unreleased] and the release entry when [Unreleased] is missing", () => {
    const content = withPreamble(`## [1.7.1] - 2026-11-26

- fix: previous release
`);

    expect(updateChangelog(content, release)).toBe(
      withPreamble(`## [Unreleased]

## [1.8.0] - 2027-01-01

- fix: generated entry (1234567)

## [1.7.1] - 2026-11-26

- fix: previous release
`),
    );
  });

  it("builds a full changelog from the preamble", () => {
    expect(
      updateChangelog(CHANGELOG_PREAMBLE, {
        version: "0.1.0",
        date: "2026-08-04",
        commitLog: "- Initial release",
      }),
    ).toBe(`${CHANGELOG_PREAMBLE}
## [Unreleased]

## [0.1.0] - 2026-08-04

- Initial release
`);
  });

  it("keeps blank-line separated note groups intact", () => {
    const content = withPreamble(`## [Unreleased]

- fix: first group

- feat: second group

## [1.7.1] - 2026-11-26

- old
`);

    expect(updateChangelog(content, release)).toContain(`## [1.8.0] - 2027-01-01

- fix: first group

- feat: second group

## [1.7.1] - 2026-11-26`);
  });
});
