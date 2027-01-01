# Changelog

What changes for a person who uses Kinquiria, newest first. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html), and each one is built and published by GitHub from its tag
([ADR-0117](docs/decisions/0117-a-version-is-published-by-github-from-a-tag.md)).

## [Unreleased]

- Settings › About says the licence of the search model itself: EmbeddingGemma is under the Gemma Terms of Use, not MIT.
- In the results of a search, two sources that did not answer are named ("OpenAlex and Semantic Scholar did not"), as one
  already was. Of three or more the count is said, and the table under it names each.
- An output that was kept keeps its **Kept** sign when a cell is added or moved above its cell. Before, the sign was lost and
  the output was offered to be kept again.
- The manuscript no longer says **PDF up to date** when the next build would print something else with the same text: a
  claim with a new version, a corrected source of the library or a result kept again makes the PDF out of date, and it is
  built again by itself when automatic builds are on.
- With **Only from my sources**, what the sources do not hold is always said in your language: the English words "Not found
  in the selected sources:" stayed in the answer when the agent wrote them in bold, in a list or at the end of a paragraph.
- The agent no longer asks twice to add one cell to a notebook: a cell with no code in it (a "placeholder" to fill in
  afterwards) is refused before anyone is asked, and the agent is told to write the cell whole.
- In **Have it reviewed**, another level can be chosen while a panel is being suggested: the levels are no longer greyed for
  those seconds, and the suggestion that comes later does not put **Panel** back.
- **Open the notebook** from a kept figure, a kept table or a number of one opens the notebook at the cell that made it,
  not at the first one.
- In Spanish, Details says **Abrir el cuaderno**, with the word the rest of the application uses, not "notebook".
- **Choose another value…** on a number of a table of yours replaces it with what was written beside it (its uncertainty,
  its interval, its count), which were left from the number of before; Details then shows the number that was chosen, and
  no longer says that there is a newer one.
- In a manuscript, a passage inserted right after a word is tied to it (`life~\kqcite{…}`), as a citation already was.
- For people who want to take part: how to help without writing code, the licence of what is contributed, who decides
  and who is named, and forms to tell a use case or to say how a package behaved on Windows or macOS.

## [0.1.1] - 2026-12-31

- A package for Macs with an Intel processor, beside the one for Apple's processors. Like it, it is not signed.
- Known limit, on Windows only: started by another program (`kinquiria mcp <folder>`), the application writes one empty
  line before the protocol. A program that reads strictly may complain of it (#213).
- The notes of each version say why Windows and macOS warn about a program that is not signed, and what to do.
- A PNG or a photograph can be a panel of a figure of several panels: on Linux, choosing one closed the project.
- A provider whose sign-in is no longer offered (the login of another program is gone) is shown as not connected. Before,
  Welcome and the lists of Settings said that the computer could not be looked at.
- The pictures offered for a figure of several panels are those it takes: the copies that a build of the manuscript writes
  are not in the list any more.
- F1 on a page of Settings opens the guide of Settings, not the one of the first steps.

## [0.1.0] - 2026-12-31

The first version that can be downloaded: an AppImage for Linux.

### Library and literature

- References from BibTeX, RIS, CSL-JSON or a folder of PDFs, in one or more named libraries. Doubtful duplicates are
  decided by the person, and a reference can be copied to another library.
- References, tags and PDFs from the Zotero that is open on this computer; the next time, only what is new or changed.
  Nothing is written in Zotero.
- One search over OpenAlex, Crossref, arXiv, Semantic Scholar and PubMed, and over IEEE Xplore, Scopus and Web of Science
  with a key. Every search is kept.
- Open full texts are fetched from the sources that offer them, with every attempt recorded.
- Systematic reviews: protocol, screening, extraction and flow diagram. The report leaves as Word, as LaTeX or as a section of
  a manuscript, and the flow as a figure; the report says what is not decided and what could not be obtained.
- Keywords, preferred terms, themes, maps of the vocabulary and bibliometrics. A chart with nothing to draw says what the
  works lack.
- Search by meaning, with a model that runs on this computer and is installed only if asked for.
- Retractions, corrections and expressions of concern are looked for, and the date of the last look is shown.
- How other works cite a reference: the sentence of each citation and what it is for, read from Semantic Scholar when asked.

### Reading and data

- A PDF reader with highlights and notes on a passage, a figure, a table or an equation.
- A printed table becomes a CSV, a printed equation becomes LaTeX, and the points of a chart become a CSV with their
  uncertainty.
- Viewers for text, Markdown, CSV, images, video, HDF5, PDF, notebooks, manuscripts and maps.
- A chart of a table, saved as a picture or as its numbers.
- A figure of several panels for a journal, made of pictures of the project: rows, letters, the real size of everything
  beside what the journal asks for, and a caption the agent can propose from the runs that made the panels.

### Analysis

- Jupyter notebooks and scripts, run in Python environments made with pixi for the project. A kept figure or table
  remembers the run that made it.
- The agent can suggest a package that the code needs. You see what would change in the environment, and it is installed
  only if you accept.
- What the agent runs is isolated from the rest of the computer. If the system does not allow that, it does not run, and
  Settings says why and what to do.

### Claims and writing

- Claims with the evidence for and against them and the checks that were run, and open problems beside them; the problems can be filtered by theme, and a work that solves one says which others it leaves open.
- A LaTeX editor with the PDF beside it, SyncTeX in both directions, citations, values and figures taken from the project,
  comments, notes only for you, tracked changes and versions. A new manuscript begins from an article, a report or a thesis.
- The manuscript as one `.tex` for the journal, in a folder with its bibliography, its figures and its styles, which builds
  without the application.
- The manuscript as a Word document for a coauthor who writes in Word, with its figures, equations, numbers and list of works,
  in the styles of a Word file when one is given.
- A check before submission, and a review by other people sent and received as a file.
- Drafts of the letter to the editor and of the answer to the reviewers, point by point, that the person accepts or rejects.
- The writing voice of the project, learned from texts that the person chooses.

### Agent

- An optional agent with the model the person connects. It proposes; the person decides.
- What is named with "@" in a message (a reference, a note, a claim or a file) reaches the agent as it is at that moment.

### The application

- English and Spanish, light and dark, the size of the interface and its letters.
- A project is a folder. Its records are under `.kinquiria/`; an earlier project is moved to that layout when it is opened,
  after asking, with a copy kept. It can be renamed without renaming the folder.

### Known limits

- Tried on Linux only. The packages for Windows and macOS are not signed and nobody has used them for real work.
- IEEE Xplore, Web of Science and Springer Nature are written from their documentation and have not been tried with a real
  key.
- The text of a scanned PDF is read only when it is asked, and only when no page has text. Its prose comes out well; numbers,
  formulas and tables often do not.
