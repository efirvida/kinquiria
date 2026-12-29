# ADR-0111 — Writing LaTeX without knowing all of it

**Date:** 2026-12-29
**Status:** Accepted. The maintainer asked for it on 2026-12-29, after writing in the application.
**Implementation:** built.

## Context

After a backslash the editor of a manuscript offered only what this application puts in: figures, tables and values that the project keeps, citations, notes. Who did not know the command of LaTeX for a table, or the environment for several equations, had to look for it elsewhere. The editors that people come from (VS Code with LaTeX Workshop, Overleaf) offer commands, environments and whole pieces to fill in. They offer them by name: they help who knows what it is called.

The PDF beside the text could be hidden, but only from the menu of the state of the build, and it was back the next time. Nobody found it.

## Decision

1. **After a backslash the list has, in this order:** what the application puts in, the pieces ready to fill in, and the commands of LaTeX. With nothing typed yet, the commands are left out: there are too many.
2. **Each row says in words what it is for,** in the language of the application, and those words are searched too. `\bold` finds `\textbf`. A symbol is shown as it looks.
3. **A piece is written with its places to fill in,** gone through with Tab, as the snippets of VS Code. What it needs is added to the preamble in the same edit: the line of its package, and that of the theorem. The same is done for a command. In a file with no preamble nothing is added, and the row says which package it needs.
4. **Between braces the list has what goes there:** environments, written with their end; the one to close; packages; kinds of document; labels of the manuscript; pictures and `.tex` files of the project, as an address from the main file.
5. **What is already in the text is offered too:** the commands of the person. One that is written whole goes first, so that Enter does not change it for another.
6. **The commands of `natbib` and `biblatex` are offered only where their package is.** Adding one of them changes how every citation is written, and that is for the person to decide.
7. **The pieces are switched off in Settings › Writing.** The commands and the names stay.
8. **The PDF is hidden and shown with a button beside its state,** with Ctrl+Alt+V (the key with which LaTeX Workshop shows it) and from the menu. The text has all the width, and it stays so on this computer. *Show in the PDF* brings it back.

The words are our own list, some 250, and not a copy of the lists of another editor: each one has its explanation.

## What it costs

- The list has to be kept. A command that is not in it is offered from its second use, with no explanation.
- A package that is loaded in another file of the manuscript is not seen: its line could be written twice. LaTeX accepts that when it has no options.
