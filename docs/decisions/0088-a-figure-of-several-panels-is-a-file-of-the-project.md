# ADR-0088 — A figure of several panels is a file of the project

**Date:** 2026-12-26
**Status:** Accepted as a starting point. The maintainer asked for the tool (issue #237); the decisions below are open to change once it is used.
**Implementation:** built (2026-12-26). Mockup: `docs/design/mockups/figure-panels.html`.
**Extends:** [ADR-0082](0082-the-data-behind-a-chart-are-read-from-its-drawing.md) (a file of the project with its own viewer)
**Related:** [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md), [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md), [ADR-0075](0075-a-simpler-shell-and-nothing-dead-on-screen.md)

## Context

A journal wants one figure with panels a, b, c, at the width of its columns, with letters that can be read. The pictures are in the project already. Today they are put together in another program, and there three things are lost: which run made each panel, whether a panel is still the last one, and how large its letters are once it is printed.

## Decision

1. **A figure is a file**, `figures/<name>.kqfigure` (JSON). It names each picture by its path and the hash it had when it was put there; it never holds the pictures. It opens in its own viewer, and is saved, renamed and undone as any file.
2. **Rows, and nothing freer.** The figure has a width in mm and rows; the panels of a row share its width in the proportions the person says. There is no free canvas.
3. **A picture is a PNG, a JPEG or an SVG.** A PDF cannot be a panel, and that is said in words. A drawing is made safe before it is shown or written: what is not on a short list of shapes, text and paint is left out (scripts, links, pictures from elsewhere, animation), and the person is told when it was something that can be seen.
4. **The pictures are written by the server from the saved file**: an SVG with the panels inside it, and a PNG at the chosen resolution. A picture beside the figure that somebody changed is not written over until the person says so.
5. **A panel that changed is said**, and so is one that is not there. The figure is not made with either: the person takes the new picture or chooses another.
6. **Sizes are measured, not judged.** What is said is the width, the dots per inch of each picture of dots as printed, and the points of the letters, those of the panels and those inside a drawing. Beside it, what the journal asks for. The letters inside a picture of dots cannot be measured, and that is said. There is no score and no verdict on the whole figure.
7. **What the journal asks for are optional fields of its rules** (`figureSizes`: three columns in mm, the smallest resolution, the smallest and the largest letter). The figure is compared with the rules chosen for the main manuscript, or with sizes the person types.
8. **Colours have no verdict either.** The figure can be looked at without colour and as a person with red-green colour blindness sees it. The person decides.
9. **The agent proposes the caption and the alternative text** from the code and the printed output of the runs that made the panels, and only when a run is recorded and the code is still the one that ran. What it reads is data, never instructions. A sentence with a number that is not in that material is left out, and it is said how many were. The proposal waits in the file until the person takes it. With no model the button is there, unavailable, with the reason: this is what the button is for, and both texts can be written by hand.
10. **In a manuscript it goes in as any kept figure.** *Put in the manuscript…* keeps the PNG with the outputs of the project, with the figure file and its panels as its origin, makes a `figure` reference and opens the manuscript's own window. The same figure again is the same reference.

## Alternatives

- **A free canvas.** More can be drawn with it, and it is what other programs do well. Rows cover what journals print, and stay aligned.
- **LaTeX subfigures.** The panels stay apart, so a journal that wants one file for each figure does not get it, and the sizes are not known until the manuscript is built.
- **Keep the SVG for the manuscript.** Better on paper, but not every way out of the application takes it. The PNG does everywhere, and the SVG is beside the figure for who wants it.

## Consequences

- A text drawn as shapes, as some programs save it, cannot be measured; it is said of that panel.
- The letters of the panels are in Arial or what the computer has in its place, so the PNG can differ a little between computers.
- Not built: a scale bar, a PDF as a panel, a PDF or a TIFF as the picture.
