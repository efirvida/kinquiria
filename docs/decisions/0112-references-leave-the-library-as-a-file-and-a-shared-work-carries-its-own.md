# ADR-0112 — References leave the library as a file, and a shared work carries its own

**Date:** 2026-12-29
**Status:** Accepted. The maintainer asked for it on 2026-12-28: a work that is shared without the part of the library that supports it is incomplete, and a library has to be exportable, as in Zotero and Mendeley.
**Implementation:** decisions 1 to 4 are built. Decisions 5 and 6 are not.
**Amends:** [ADR-0093](0093-the-package-to-deposit-is-an-ro-crate-folder.md), decision 5
**Extends:** [ADR-0096](0096-what-is-to-read-and-what-i-take-from-it.md), [ADR-0109](0109-what-a-person-already-knows-is-not-changed.md)

## Context

References came in from `.bib`, `.ris`, Zotero and folders of PDFs, and left one at a time, as text to paste. The package to deposit left out every folder of a library, so whoever opened it had the claims and the manuscript and not what they rest on.

Every reference manager lets a person take several references and do one thing with all of them. Here the table selected one.

## Decision

1. **Several references are selected as in a list of files:** Ctrl adds one or takes it out, Shift takes all in between, Ctrl+A takes the whole list, also what was not scrolled to. The panel at the side says how many they are and has a button for each thing that can be done: copy their citations, export, mark as to read, add to a theme, copy to another library, delete. A right-click has the same.
2. **A list or a selection is exported as BibTeX, RIS or CSL-JSON**, the three formats that the other managers read. Each reference goes with the key by which a manuscript of the project cites it, its abstract and its keywords, so what is exported comes back whole. *Export this list* takes what the filters leave: a library, a theme, what is to read.
3. **The person says where the file is kept.** Nothing is written in the project.
4. **What is to read has a row beside the libraries**, and the themes of a reference are in its details, with the way to add it to another one.
5. **The package of a work has the references that it uses**: those of its manuscript, its claims and its notes, as a file of references, with the passages that the claims rest on, each with its place. A passage is a quotation, and it is as long as the one the person marked.
6. **A whole library can be given to another person who uses the application**: its references with their history, themes and vocabulary, in one file that is opened as a library.
7. **A PDF never goes in silence.** It is somebody else's. The person puts it in, and the application says which ones have an open licence and which have none that it knows.

## Alternatives

- **Only BibTeX.** It loses the kind of some works, and Word users do not have it. RIS and CSL-JSON cost little beside it.
- **Boxes to tick in each row.** They take a column for something that is done now and then, and no program of reference has them.
- **The whole library in the package of a work.** It has works that have nothing to do with it, and says what else the person reads.

## Consequences

- The number of an issue is not kept by the library, so it is not exported either.
- To delete several references is to delete each one: those that a claim rests on stay, and the application says which and why.
