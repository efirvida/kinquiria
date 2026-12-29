# ADR-0102 — An example to open comes with the application

**Date:** 2026-12-28
**Status:** Accepted as a starting point. It comes from comparing the application with others, which the maintainer asked for on 2026-12-28; its shape is open to change once people use it.
**Implementation:** built 2026-12-28.

## Context

Whoever opens the application for the first time sees an empty project. What makes it different (a claim that rests on a sentence of an article, a figure that says which data it came from) is seen only after days of work, or with a model that is paid for.

## Decision

1. **The first page offers an example.** The person chooses a folder, a copy goes there, and it opens at the page that says what is in it. The copy is theirs, as any other project.
2. **It is a small and finished study**, not a tour: four articles with sentences marked in them, data, a notebook and a script, two kept results, two accepted claims, a draft that waits, a map and a manuscript.
3. **Looking at it needs no model, no network and no other program.** To run the code again or to build the PDF it needs what any project needs.
4. **Only what may be given away goes in it.** The data and the four articles are under Creative Commons Attribution licences, and its first page names them.
5. **Its records are written by the application**, by a script that anybody can run again (`workbench-server/scripts/make-example.mjs`). They name "example" as the person who made them. A test opens it with each version and looks for every passage again.

## Alternatives

- **To download it.** It would keep the package 5 MB smaller, and fail for whoever has no network at that moment.
- **A tour that points at the buttons.** It explains the screen and not the work, and has to be written again with each change of the screen.
- **To make it when it is opened.** It would always be in the format of today, and it would take many seconds on the first visit.

## Consequences

- The package is 5 MB larger.
- What the person accepts from then on has their name, beside the claims of "example".
