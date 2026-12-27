# ADR-0098 — Slides and a poster begin from the manuscript, as another LaTeX file

**Date:** 2026-12-27
**Status:** Accepted. Its shape was decided while it was built and is open to change once it is used.
**Implementation:** built 2026-12-27.
**Extends:** [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md)

## Context

A talk or a poster says what the manuscript says, with the same figures and the same numbers. They are usually copied by hand into another program, where a number that changes later stays as it was and nobody knows it.

## Decision

1. **It is another `.tex` beside the manuscript**, `main-slides.tex` or `main-poster.tex`, and never written over one that is there. It is opened, edited, built and reviewed like any manuscript.
2. **What it takes keeps its macros.** A value, a figure, a table and a citation are those of the project, so a change of the data reaches the slides as it reaches the text.
3. **It takes what can be told without judging:** the title, the authors, and for each section the sentences that give a value of the project, its figures and its tables. A section that gives no value has the first sentence of its first three paragraphs. Abstract, acknowledgements, declarations and appendices are left out.
4. **It is a beginning.** Nothing is summarised or reworded. The person shortens it, or asks the agent to suggest it in the file, where each change waits to be accepted.
5. **Slides use Beamer. A poster is one A3 page of three columns with only what every LaTeX has**, to be printed at 283 % for an A0: the classes made for posters are not in many installations.
6. **An aside that points at what is not there goes**, such as "(Eq. 3)" where the equation is not shown.

## Alternatives

- **PowerPoint.** The numbers and the figures would be copies again.
- **The agent writes the slides from the start.** It would choose and reword before the person has seen anything, and its cost is paid each time. It is of use after, on a file that is there.
- **To choose the sentences in a window.** The file is already the place where a sentence is taken out.

## Consequences

- Slides made from a text with no values put in are only an outline.
- What the manuscript defines for its own pages (margins, headings, spacing) is left out. A package that does not get on with Beamer and is not in our list makes the build say so.
