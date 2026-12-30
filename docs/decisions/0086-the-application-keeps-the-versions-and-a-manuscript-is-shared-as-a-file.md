# ADR-0086 — The application keeps the versions, and a manuscript is shared as a file

**Date:** 2026-12-24
**Status:** Accepted by the maintainer on 2026-12-24, with its mockup (`docs/design/mockups/manuscript-history.html`). The maintainer had asked for a history as visual as that of an office suite, because Git is not for everyone, and how work is shared while the application is offline.
**Implementation:** V1 to V5 are built. A version also opens in a tab of its own, to read and to copy from; that tab is not kept when the project is closed. The application names the version before each check for submitting, once for the same text. The place of a PDF note is found by its words and those around them, compared with the text as it is read (`printed-passage.ts`): on a two-column paper made with pdfLaTeX, 139 of 150 marks put at random were placed, all of them right; the others were cells of tables, single signs and the date.
**Related:** [ADR-0034](0034-manuscript-review-comments-claims-and-pdf-preview-not-built.md), [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md), [ADR-0075](0075-a-simpler-shell-and-nothing-dead-on-screen.md), [ADR-0002](0002-recoverable-portable-ledger.md) (one writer).

## Context

Two things were missing, and the help spoke as if they were there.

- **Versions.** Saving writes over the file. Undo ends when the file is closed. The only history is that of Git, for whoever has set it up, and Git compares lines, while a paragraph of LaTeX is often one line.
- **Other people.** A comment has an author and a date, and can be answered and resolved. But the only way for a colleague to write one is to have the project's folder, by Git or a synchronised drive, and Kinquiria.

## Decision

### Versions

1. **Kept by the application, with nothing to set up.** No account, no Git, no words such as commit or branch. Git goes on working for whoever uses it, and is not needed for anything.
2. **Each save is a version** of a text of the project: manuscript, bibliography, note, script or notebook. The application saves by itself when the person stops typing, so the saves of ten minutes are one version, unless one takes out thirty words or more: what was there then stays apart. A change made by another program is seen when the file is next read, and kept as "changed outside Kinquiria".
3. **A version can be given a name** ("Sent to Ana", "Submitted"). A named version covers the whole manuscript: its text files, its bibliography and its figures. The application names some by itself: before the agent's changes are written, when a review copy is made, and when a submission is prepared.
4. **Old versions without a name are thinned**: all of the last day, one for each hour of the last week, one for each day after that. A named one is never removed by the application. The space used is shown, and the person can empty it.
5. **They are compared in the text**, word by word, with the marks that suggestions already have: added words underlined, removed words struck through, in the manuscript and not in two columns of code.
6. **Going back loses nothing.** One change, or the whole text, is brought back with a button. What was there becomes one more version.
7. **Kept in the project**, in `.kinquiria/history`: each content once, compressed, named by its hash, and one line for each version. It travels with the folder. It is left out of Git, which would keep everything twice.

### Sharing without a network service

8. **A review copy is one file** (`.kqreview`) that the person sends as they like. The application sends nothing. It holds the manuscript as it is at that moment, its figures, its PDF and, if the person leaves them in, the comments. Before it is written, a list says what goes in it. The library's documents, conversations, private notes, data and settings never do.
9. **Whoever receives it opens it in Kinquiria**, reads, comments and suggests changes, and gives a file back. They cannot change the text itself.
10. **What comes back is added, never written over.** Comments and answers are joined by their id; the same file opened twice adds nothing. Suggestions wait to be accepted one by one, with the name of their author. The place of each is looked for in the text as it is now; those whose words are gone are listed apart with the words they were on.
11. **Without Kinquiria, the PDF is enough.** A reviewer writes notes on the PDF with any reader. When it comes back, its notes and highlights become comments, each on its passage of the source. Those that cannot be placed are listed with their page.
12. **Each person has a name** in Settings, asked for the first time they comment or share. Until now the account of the computer was used.
13. **One writer still.** Two people writing the same text at once stays out, as ADR-0002 says.

## Notes on the implementation

- **2026-12-27: tables, and kept figures in a review copy.** Data in CSV or TSV keeps one version, the file as it was before its first change in the application ([ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md), amendment of the same day). Since the kept figures moved to the folder of the application, a manuscript that used one could not be made into a review copy: a path with a hidden folder was refused. That one folder is now accepted, with only files of the kinds a manuscript has.

## Alternatives

- **Git under a friendlier surface.** One history for everyone, and good tools. But it has to be installed, a conflict shows its machinery at the worst moment, it knows nothing of a version that covers a manuscript and not the rest, and an existing repository of the person would be filled with commits that are not theirs.
- **Hide comments until there is a service.** Simple and honest. But comments to oneself and those of the agent are useful today, and the review file needs no service.
- **A Word document as the only exchange.** Many co-authors would want it. Turning LaTeX into Word and back loses equations, references and linked values. Export alone is not built.
- **A service of ours.** Out of scope: the application is local.

## Consequences

- The project folder grows. Text is small when compressed; figures are kept only in named versions.
- The review copy is a file of somebody else: it is read as untrusted, never run, and nothing in it can choose where it is written.
- Collaboration stays open for simultaneous writing only.

## Units

| Unit | What |
|---|---|
| V1 | Store: versions of each save, names, thinning, restore |
| V2 | History beside the manuscript: list, comparison in the text, going back |
| V3 | Review copy: write, open, comment, give back, join |
| V4 | Notes of a returned PDF as comments |
| V5 | The person's name |
