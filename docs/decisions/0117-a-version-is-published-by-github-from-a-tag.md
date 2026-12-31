# ADR-0117 — A version of the application is published by GitHub, from a tag

**Date:** 2026-12-31
**Status:** Accepted (2026-12-31; the maintainer asked for a download page with the programs that the workflows build; built, no version published yet)
**Related:** [ADR-0066](0066-first-version-scope.md); issues #19 and #213; `.github/workflows/release.yml`, `.github/workflows/package.yml`

## Context

The application could only be started from its source. The workflow `package.yml` already built an AppImage and started it on four clean systems, but what it made was kept for a few days and reached nobody. The website needs a file to offer, and a person needs to know that the file is the one that was published.

Issue #19 asked how the application is versioned, and whether the packages of the repository are ever published on npm.

## Decision

1. **The version is that of `packages/workbench-app/package.json`, and follows Semantic Versioning.** While it is 0.x, a change of the second number may ask something of the person (a project that is migrated); the changelog says so.
2. **A version is published by pushing its tag, `v` and the version.** The workflow refuses a tag that is not the version of the application. Nothing that is offered for download is built on a person's computer.
3. **A tag with a hyphen (`v0.2.0-rc.1`) is a preview**: GitHub marks it so, and the website does not offer it as the version to download.
4. **Linux is what must pass.** The AppImage is built, started in a system that has nothing of ours, and only then published. Windows and macOS are built from the same tag and attached when their build passes; they are not signed, and the download page says that they are little tried (#213).
5. **A list of SHA-256 sums goes with the files**, so that a download can be compared.
6. **The notes of a version are its section of `CHANGELOG.md`.** Before a tag, "Unreleased" is given its number and date.
7. **The packages of the repository are not published on npm.** They are parts of the application, with no promise to anybody else, and stay private at 0.0.0. If one is ever useful alone, that is a new decision.
8. **The website reads the version from a small file** (`src/release.json` of `kinquiria-web`, written by `npm run release` from what GitHub published). The site is static and asks GitHub for nothing when a page is read.

## Alternatives

- **A build for every push to `main`, offered as "the latest".** A person would download something that nobody chose to give out, and two people with "the latest" would have different programs.
- **electron-builder publishing by itself, with updates inside the application.** It needs signed packages on two of the three systems, and an application that changes itself is a promise about safety that is not ready. The application says when there is a newer version, and the person downloads it.
- **Packages of each distribution (deb, rpm, Flatpak).** One AppImage is one thing to build and to try; ADR-0066 and its measurements stand.

## Consequences

- A release is one command of the maintainer, and it is public and cannot be taken back in practice: it needs the maintainer's yes each time.
- Signing for Windows and macOS stays open in #213.
