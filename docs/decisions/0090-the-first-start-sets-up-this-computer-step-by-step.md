# ADR-0090 — The first start sets up this computer step by step

**Date:** 2026-12-26
**Status:** Accepted. The maintainer asked for an assistant at the first start that works for each system; the shape below is open to change once it is used.
**Implementation:** built. The assistant is `packages/workbench-app/src/renderer/setup/SetupGuide.tsx`, the commands of each system `packages/workbench-server/src/system-install.ts`. Mockups: `docs/design/mockups/welcome.html`, `#setup…`; `settings-latex.html`, `#both&tectonic=ready`; the build in `files-manuscript.html`, `#lacks-package`, `#lacks-biber` and `#building-first`. The commands were run on Fedora only.
**Extends:** [ADR-0037](0037-launch-shows-welcome-and-never-reopens-the-last-project.md), [ADR-0066](0066-first-version-scope.md) (second amendment: what the application downloads)

## Context

Welcome lists what is missing on this computer. A person who has never used the application has to know what LaTeX, pixi or Biber are to read that list, and what it says of the system's own installers was written for two Linux families only.

LaTeX was tried on a real computer with a small TeX Live and with Tectonic 0.17.0:

- Tectonic does fetch packages as a document needs them. The first PDF took 125 s and 44 MB; the next one, 1.5 s and nothing. With no network it builds what it has already fetched.
- A small TeX Live stops at the first package it lacks. The application preferred it over Tectonic, repeated LaTeX's error, and gave no way out.
- Tectonic does not bring Biber, and only the Biber made for its own biblatex works. The one Fedora installs (2.22) is refused, as biblatex 3.17 wants 2.17. With `backend=bibtex` the same document builds.

## Decision

1. **The first start opens an assistant**, over Welcome, when no project was ever opened and it was not closed before. It can be left at any step, nothing in it is compulsory, and *Getting ready* opens it again.
2. **One subject on each step:** the agent, PDF of the manuscripts, notebooks, isolation, and the optional things. Each step says what the thing is for, what this computer has, and what works without it. A step with nothing to decide on this system (isolation outside Linux) is not shown.
3. **The rows, the question before a download and the states are those of Welcome and Settings**: one component, not a second set.
4. **The application runs no installer of the system.** What needs administrator rights is shown as the command of this system, to be copied and run by the person, and the application looks again. Commands exist for Fedora, Debian and Ubuntu, Arch, macOS and Windows, and what is made from them. On another system the programs are named and no command is made up.
5. **The person can choose between their LaTeX and Tectonic** when both are there (`manuscript.latex`). Their own is the one used until they say otherwise.
6. **A build that lacks something says what, and how to get it.** A missing package or Biber is named with the command of whoever keeps that LaTeX: the system's installer, or `tlmgr` for a TeX Live installed by hand. For Tectonic and Biber the answer is `backend=bibtex`, with no command that would not help. The first build with Tectonic says that it downloads packages and takes minutes.

## Alternatives

- **Run the installer with the system's password dialog.** It would save a copy and a paste, and it would make the application answer for changes to the whole computer.
- **Download Biber 2.17.** Its builds are kept in one place, need old libraries that a current Fedora does not have, and there is none for every system.
- **Use Tectonic whenever a package is missing.** The PDF would change its engine without the person knowing.

## Consequences

- Names of packages change with the systems. They are in one file (`system-install.ts`).
- On Debian, Arch, macOS and a TeX Live of one's own, a missing package is answered with the collections papers use, which are larger than the one package.
