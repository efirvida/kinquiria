# ADR-0103 — The figures and tables of the manuscript are in one place

**Date:** 2026-12-28
**Status:** Accepted as a starting point. It comes from comparing the application with others, which the maintainer asked for on 2026-12-28; its shape is open to change once people use it.
**Implementation:** built 2026-12-28.

## Context

The application knows of each kept figure and table whether its file changed, whether there is a newer one and whether its data changed. It said so one at a time, with the pointer over its name in the text. Before sending a manuscript a person has to know it of all of them, and which results are kept and never went in.

## Decision

1. **A list under the outline of the manuscript**, in its side panel: its figures and tables in the order a reader finds them, with the number LaTeX gives them and their caption. Pressing one goes to it. It reads the saved text, as the outline does.
2. **A mark on the ones that need a look**, with the reason in words: the file changed or is missing, there is a newer one, the data changed since, or the project does not have it. One that has nothing to say has no mark.
3. **Below, what is kept and not in the text.** Pressing one opens the window that inserts it, with it chosen. An earlier version of a result is not listed, nor is a picture that is a part of a figure of the text.
4. **Nothing is decided again.** Each state is the one the build and the insert window already give.
5. **A figure that is not from the project is listed with no mark.** The application does not know where it is from, and does not say it is wrong.

## Alternatives

- **A page of its own.** It would take the person out of the text, where the figures are.
- **In the kept results of Analysis.** That place is about whether a result comes out the same; the order and the numbers are of one manuscript.

## Consequences

- The side panel has one more section while a manuscript is open. The outline and the list take at most 30 % of its height each.
- A number is counted from the captions. A document class that numbers in another way shows another number in the PDF.
