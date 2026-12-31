# ADR-0081 — Things are put into the text by looking at them

**Date:** 2026-12-23
**Status:** Accepted. The maintainer asked for it: a window with a search and a preview reached from the completion, the same for figures and anything else that can be referenced, and a bar for what is not standard LaTeX.
**Implementation:** built, `viewers/manuscript/` (`InsertDialog`, `Preview`, `InsertBar`, `CitePopup`, `useCompletions`).
**Extends:** [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md) decision 8, [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md)
**Related:** [ADR-0075](0075-a-simpler-shell-and-nothing-dead-on-screen.md)

## Context

The completion after `\cite{` lists keys with an author and a year. It is quick for a person who knows the key, and useless for one who remembers what the paper was about. The macros of the application (`\kqfigure`, `\kqvalue`…) are not LaTeX that anybody knows beforehand: they were found only in a submenu of the right-click menu.

## Decision

1. **One window for every kind** (citation, passage, label, value, figure, table): a search and a list at the left, and at the right what the chosen one is. A source shows its title, authors, abstract, whether a retraction was reported and how often the manuscript cites it; a figure, its picture; a table, its first rows; a value, its number and its claim; a passage, its words, source and page; a label, its LaTeX. What is not known is left out, never guessed.
2. **The LaTeX that will be written is folded** under *What goes into the text*.
3. **The completion leads to the window.** Its last row is *Search and preview…*, also when nothing matches, and what was typed becomes the search. The window then writes only the name, inside the command that is there. `\kqcaption{` has no such row: it takes a figure or a table, and is written together with them.
4. **After `\`** the completion offers the six kinds, narrowed by the letters typed, by the name in the person's language or by the command. It closes when nothing matches, and does not open after a line break (`\\`), in a comment, or over a command already written.
5. **A bar over the text** has the same six and nothing else: plain LaTeX stays in the menus and the keys. In a narrow pane only the icons are left. *Insert bar* in the "…" menu hides it, and that is remembered on the computer.
6. **The quick way stays.** The keys, the list after `\cite{` and the right-click menu work as before.
7. **A figure or a table that nobody named goes in with its caption to be written** (2026-12-31). What a cell gives is kept with a name that says where it is from (`life-cell-2-output-1`): as a caption it would reach the reader of the paper. In its place the words *What the figure shows* are written and selected, and the caret stays in the text. One with a name of its own takes it with `\kqcaption`, as before.

## Alternatives

- **A bar with the usual LaTeX too** (bold, lists, sections). It repeats what every editor has and hides what only this one does.
- **A panel that is always open.** The dock is already shared by the agent, the details and the review.
- **A bigger completion list with the abstract in it.** It covers the text being written, and has no room for a picture or a table.
