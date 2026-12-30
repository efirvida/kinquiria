# ADR-0114 — What a LaTeX lacks for a document is said before a build

**Date:** 2026-12-29
**Status:** Accepted (2026-12-29; asked by the maintainer; built)
**Related:** [ADR-0090](0090-the-first-start-sets-up-this-computer-step-by-step.md); [ADR-0113](0113-a-folder-that-already-has-work-becomes-a-project-where-it-is.md); `docs/design/mockups/files-manuscript.html` (`#lacks`, `#lacks-one`, `#lacks-how`, `#not-loaded`)

## Context

A person opens a thesis on a computer with a small LaTeX, or pastes a table copied from another document. The build stops at the first package that is not there, with a log that is hard to read. Since ADR-0090 a failed build names all that is missing at once; the person still has to build, wait and fail to know it.

## Decision

1. **The document is looked at when it is opened, each time it is saved or a file of the project changes, and when the person comes back to the window while something is missing.** Nothing is asked for and nothing is built.
2. **Two things are said, in one line over the text.** The packages and classes that the document loads and this LaTeX does not have; and the commands and environments it uses whose package it does not load, which is what a pasted piece usually brings.
3. **Each has its way out.** *How to install* opens the problems panel, with the line where each package is named and the command of the system's own installer (ADR-0090: the person runs it). *Add the package* writes the `\usepackage` in the preamble. *Not now* hides the line until there is another thing to say.
4. **Only what is sure is said.** A package loaded inside a condition, one that is loaded only if it is there, and one that an installed package asks for are left to the build. With a package missing, nothing is said of the commands, because it may bring them.
5. **With Tectonic no package is missing**, since it fetches them.

## Consequences

- The names of commands and their packages are a table of the application (`tex-commands.ts`). A command that is not in it is not noticed before the build.
- It was tried on 20 real documents by other people and the maintainer: what it said before the build was what LaTeX stopped at, and it said nothing of the ones that build.
- A look takes some 100 ms the first time and 20 ms after, because what is installed is read once.
