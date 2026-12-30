# ADR-0112 — References leave the library as a file, and a shared work carries its own

**Date:** 2026-12-29
**Status:** Accepted. The maintainer asked for it on 2026-12-28: a work that is shared without the part of the library that supports it is incomplete, and a library has to be exportable, as in Zotero and Mendeley.
**Implementation:** built.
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
5. **The package of a work has the references that it uses**: those that its manuscripts cite, those that its accepted claims rest on, and those on the maps that go in. They are a BibTeX file with the keys of the project, and `claims.md` has each accepted claim with the passages it rests on, each with its page. A passage is a quotation, and it is as long as the one the person marked. A draft and a map that stays out say nothing. Projects that share a library share its claims: one that rests on notes that this project does not have goes only when it is about a reference that the work names. The abstracts stay out too: they are of who published them. The description for programs names each work as a `citation`.
6. **A whole library can be given to another person who uses the application**: its references with their history, themes and vocabulary, in one `.kqlibrary` file that is opened as a library. It keeps its id, so that a work that is shared too finds its references, unless who opens it has a library with that id: then it is added beside theirs. The index, the ledger and what a person thinks of a reference (what is to read, notes, claims) stay. So do the names of the folders of the computer, and each entry as a reference manager wrote it: it has their folders and what the person wrote for themselves, in fields that each program names its own way. What was read of the entry goes, without its field of notes. Who made each change goes, and so do the references that were deleted, because the history has them: the dialog says both.
7. **A PDF never goes in silence.** It is somebody else's. The person puts it in, and the application says which ones anybody can read, with the advice to look at their licence, and which belong to who published them. What can be read by anybody cannot always be given again. When the article itself says that it is distributed under a Creative Commons licence, that is said (2026-12-29: four of the five articles of the study used for the trial did, and the page said that they belonged to who published them). Which licence it is, and what it asks for, is for the person to read: some forbid a commercial use or a change.

## Alternatives

- **Only BibTeX.** It loses the kind of some works, and Word users do not have it. RIS and CSL-JSON cost little beside it.
- **Boxes to tick in each row.** They take a column for something that is done now and then, and no program of reference has them.
- **The whole library in the package of a work.** It has works that have nothing to do with it, and says what else the person reads.

- **The folder of the library as it is, in a .zip.** It says where each file was on the computer, has the articles and their text, and is mostly small files: more than a .zip holds when the library is large.

## Consequences

- The records of a library go as one text for each kind, and are written again when it is opened. Each is checked as it is when a library is read, and one that is wrong refuses the whole file.

- The number of an issue is not kept by the library, so it is not exported either.
- To delete several references is to delete each one: those that a claim rests on stay, and the application says which and why.
