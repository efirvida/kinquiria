# ADR-0113: A folder that already has work becomes a project where it is

- Status: Accepted (2026-12-29)
- Implementation: decisions 1 to 5 built 2026-12-29.
- Amends: ADR-0067 decision 5 (a new project is an empty folder), ADR-0025 (`locations.manuscript`)

## Context

A person who comes with a thesis half written has a folder: its `.tex` files, its class, its `.bib`, its figures and its PDFs, often under version control. *New project* makes an empty folder, and *Open project* refused theirs: "Create a project in an empty folder". The only way in was to make an empty project and copy the work into it, which breaks the history of the folder and leaves two copies.

We walked the whole way with two real works: a qualification exam of 18 `.tex` files, 282 references and 209 PDFs, and a book of 126 `.tex` files.

## Decision

1. ***Open project* takes any folder.** One that is not a project yet is looked at, and the application asks once whether to start a project there. Without a yes nothing is written.
2. **Only `.kinquiria` is added.** No file of the person is moved, renamed or changed. Cancelling, or a start that fails, leaves the folder as it was.
3. **The question says what was found**: the main document, its list of references and how many it has, and the PDFs. It is the person's check that this is the right folder. The main document is the `.tex` with a `\documentclass` that is nearest to the top, and among several the one that brings in most files. It is written in `locations.manuscript`, and it is what opens first.
4. **The references of its `.bib` come to the library if the person leaves the box marked.** The project begins with a library of its own, and not with those of the other projects of the person, which are one step away in the library manager. The references wait in *Documents to review*, as with any import. The `.bib` stays the list of the manuscript: a citation it holds is not a missing one, and no `refs.bib` is written beside it.
5. **A folder that is too wide is refused**: the personal folder of the person and the root of a disk hold more than one work.
6. **What the folder says of the writing is brought once**: the language (the one LTeX has in `.vscode/settings.json`, or the main one of `babel` or `polyglossia` in the main document) and the words the person taught to LTeX in VS Code. Those files are read and not changed.
7. **`.kinquiria` has its own `.gitignore`**, written when a project is made and never again. It leaves out the PDFs of the library (large, and with the rights of their publishers), the conversations with the agent, the permissions to run code and what is made again. The references, notes, comments and decisions are small text files and can go to the version control. Whoever wants more or less changes the file.

## Consequences

- A person sees their own document and their own PDF a few seconds after choosing the folder.
- The PDFs are only counted here. Reading 209 of them takes minutes and goes through *Import a folder of PDFs*.
- `.kinquiria` appears as a new folder to a version control. A copy taken from there has the references and not their PDFs.
