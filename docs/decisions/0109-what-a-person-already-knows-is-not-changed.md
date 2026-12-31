# ADR-0109 — What a person already knows is not changed

**Date:** 2026-12-29
**Status:** Accepted. The maintainer set it on 2026-12-29 as a general rule, after using the application.
**Implementation:** decisions 3, 4 and 6 are built. The rest is a rule for every screen, checked in a periodic round.

## Context

A scientist comes here from other programs: an editor of code, a notebook, a reference manager, an editor of LaTeX, a spreadsheet. Each of them taught keys, menus, places and names. Every time this application does the same thing in another way, the person pays for it, and learns to distrust the rest.

It had happened in small things. F1 opened the list of commands of the editor, when F1 is help in almost every program. The name of a new file was typed over the tree and not in its folder. A project opened in its library and not in its files.

[ADR-0064](0064-the-notebook-keeps-everything-a-jupyter-user-relies-on.md) already says this of the notebook. This is the same rule for the whole application.

## Decision

1. **What is learnt in similar programs works here in the same way:** keys, menus, gestures, the place of things and their names. Before a screen is drawn, it is looked at in its program of reference:

   | Here | Reference |
   |---|---|
   | Files, tabs, the editor of text and code, the terminal, folders of other computers | VS Code |
   | Notebooks | Jupyter |
   | Library, collections, import and export of references | Zotero and Mendeley |
   | Manuscript | VS Code with LaTeX Workshop, and Overleaf |
   | Tables | the spreadsheets |
   | The agent | the chats with models |

   Where two of them differ, the one of the row is followed. What is of the operating system (copy, save, close, help) is of the operating system.
2. **To do it in another way needs a reason that is written** in a decision that names the element and says what the person gains. That it is easier to build, or tidier, is not a reason.
3. **The first corrections.** A name is typed in its row of the tree, in the project and in a folder of another computer. *Duplicate* makes the copy and asks for its name there. A project that is opened begins in its files; an empty one begins in Start, and a copy to review in its manuscript. A window that is loaded again stays where it was.
4. **F1 is help, and Ctrl+Shift+P is the list of commands.** Help opens in every screen, also from its button in the title bar: the guide of the place and the tutorials, on the web site and in the language of the interface, and every command of the place with its keys. There is one list of commands, the one of Ctrl+K: Ctrl+Shift+P opens it with only the commands and, when a text is being written, with those of the editor first. The editor has no list of its own. The list has what every menu of the place on screen offers, and what is begun in the other places; each is found by its name and by other words for it, and what cannot be done from there says why. Help names the same menus. Ctrl+P opens the list to go to a file, and Ctrl+Shift+F searches in the files from any place.
5. **It is looked at periodically,** with each round of quality of the code: the functions are walked as by somebody who does not know the application. Three things are asked of each one: how far it is from where it is needed, whether its name says what it is for, and whether it behaves as in its program of reference. The worst is corrected first.
6. **The files and their tabs, as in VS Code.** Ctrl and Shift select several files, and what is asked of one of them (cut, copy, delete) is asked of all. Ctrl+X, Ctrl+C and Ctrl+V move and copy, also folders; dragging to a folder moves, and with Ctrl it copies. Files and folders dropped from the file manager of the system are copied to the folder where they are dropped, with another name when theirs is taken. What is moved is not asked first, as VS Code does: Ctrl+Z puts it back, and the status bar says so. A name that is taken there is refused; nothing is replaced. Ctrl+Tab goes to the file read before, Ctrl+PgUp and Ctrl+PgDn to the one beside, Ctrl+Shift+T opens again the one closed last, Ctrl+N begins a file, and Ctrl+, goes to Settings.

7. **A PDF opens with Select:** a drag selects words, as in Zotero, the browsers and every reader of PDF. It opened with Hand, by decision 13 of [ADR-0056](0056-pdf-reader-and-annotations.md): the first drag of the person selected nothing and nothing said why. Escape, and pressing again the tool in use, go back to Select; H takes the hand. A click where there is no word still takes a figure, a table or an equation whole, and a scan, which has no words, opens with Hand.
8. **A project is found as it was left** (2026-12-30). The tabs of Files and of Analysis are there the next time, each project with its own, without the files that are gone. Ctrl+K offers the last files, notebooks, scripts and references before anything is typed, except the one on screen. This is kept on the computer and not in the project: two people who share a folder do not share their tabs.
9. **Alt+← goes back and Alt+→ goes on, as in every browser** (2026-12-31), and so do the side buttons of a mouse: from a list to the text of a work, and back to the list as it was. On a Mac they are ⌘[ and ⌘]. A terminal keeps its own Alt+←, and with a dialog open nothing moves behind it.
10. **The right button works in every field and over every text that is selected** (2026-12-31), as in any program: Cut, Copy, Paste and Select all, and for a misspelled word, up to five right ones and *Add to dictionary*. It did nothing where a view had no menu of its own. The menu is of the system, in the language of the interface. The spelling is looked at in that language and in English, because much of science is written in English: before, it was only in the language of the computer, and a text in Spanish was underlined whole. On Linux and Windows the dictionary of each language is downloaded once, by the engine of the window, from Google's servers; what is written is not sent. A Mac uses its own.

## What it costs

- Some ideas of our own that may be better are not tried, or have to be argued for.
- The programs of reference change. The round looks at them as they are then.
