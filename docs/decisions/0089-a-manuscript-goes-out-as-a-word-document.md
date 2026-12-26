# ADR-0089 — A manuscript goes out as a Word document

**Date:** 2026-12-26
**Status:** Accepted as a starting point. The export was named in [ADR-0013](0013-desktop-workbench.md) and drawn in the mockup of the manuscript; the decisions below are open to change once it is used.
**Implementation:** built (2026-12-26). Mockup: `docs/design/mockups/files-manuscript.html`, `#export-word`.
**Extends:** [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md) (one `.tex` for a journal)
**Related:** [ADR-0066](0066-first-version-scope.md) (programs the application downloads), [ADR-0086](0086-the-application-keeps-the-versions-and-a-manuscript-is-shared-as-a-file.md)

## Context

The manuscript is LaTeX (ADR-0013). Many coauthors write in Word, and some journals ask for a Word file. Pandoc is the program that reads LaTeX and writes Word well: text, equations that can be edited, tables, footnotes, citations. By itself it loses things a paper needs. Tried on a paper written with `elsarticle`: a reference to an equation or a table printed the name of its label, `\cref` of two figures printed both names, a table with a column of `siunitx` was not a table, the institutions of the authors were gone, and a figure in PDF was put in the document as a PDF, which Word does not show.

## Decision

1. **It goes out and does not come back.** The dialog says it. The manuscript stays in LaTeX; a review by somebody who has the application is a file of ADR-0086.
2. **It starts from the one `.tex` made for a journal**, so what the project puts in the text is already text, and only what the manuscript names is read.
3. **What Pandoc does not know is written before it reads.** Sections, figures, tables and equations are counted as the standard classes count them; the number is written where it is printed and in each reference, in the language of the document. A reference to something that is not counted (an item, a theorem) is left to Pandoc. Columns of numbers become columns to the right, each author gets the mark of their institution, and the institutions are written after the front matter.
4. **A figure in PDF or SVG becomes a picture** at 300 dots per inch. A figure that cannot be drawn (PostScript) leaves its name in its place, and the person is told which.
5. **Citations are by number or by author and year**, as the manuscript does it: its package or its bibliography style says it. By number, the style is one of the application's own, close to what journals share, and a sentence that named the authors still names them. It is not the exact style of the journal, and nothing says that it is.
6. **Its look is that of Word, or of a Word file the person gives**, whose styles, margins and headers it takes. The mockup first offered "the style of the journal"; the application has no such file for any journal, so it is not offered.
7. **Pandoc is downloaded when the person asks**, like the other programs of ADR-0066: one pinned release, checked before use, removable in Settings. It is the **WebAssembly build**: one file of 19 MB for every computer. It runs in a process of its own that sees one temporary folder, with no other file and no network. A Pandoc of the person's is not used: another version makes another document.
8. **Pandoc is GPL.** It is a separate program that the person downloads from its authors, with its licence. It is not part of the application, and *Licences* says so.

## Alternatives

- **The native Pandoc.** Twice the download, a file for each system, and it reads any file that the text names. It gains about one second.
- **Write the Word file ourselves.** Equations alone are a project, and it would be worse for years.
- **Take the numbers from the last build** (`.aux`). They are those of the PDF, but there may be no build, or an old one; the count is right or wrong in a way that can be seen in the text.
- **Fetch the citation style of the journal.** Another download from another place, for a file that is converted for a coauthor. It can be added when somebody needs it.

## Consequences

- Drawings made in the text (TikZ) and packages that print by themselves do not reach Word.
- Numbers follow the standard classes: a class that counts in Roman numerals gets Arabic ones.
- Suggestions and comments that are open do not go; the dialog counts them.
