# The editor is a VS Code for scientific developers, LaTeX included (owner, 2026-11-25)

Product rule: the one Monaco editor (`ui/TextEditor.tsx`, ADR-0060 §6) must feel like VS Code to someone who lives in it, tuned for researchers who write code and LaTeX. Accessibility stays a requirement (ADR-0065: contrast, adjustable sizes). Everything below is a viewer/editor feature, not new chrome: each visible control needs a mockup page first (CLAUDE.md), drafted by the agent when the owner has not drawn it.

Sequence: after notebook-monaco T1 and U3 are merged (same files).

## Phase 1 — the editing basics people miss (one slice)
Folding (done), minimap (toggle), sticky scroll, bracket-pair colours and guides, indent guides, rulers, render whitespace (toggle), word wrap (Alt+Z), auto-closing and surround pairs, auto-indent on paste/type, trim trailing whitespace and final newline on save (setting), format on save off by default, snippet engine, word-based completion, go to symbol (Ctrl+Shift+O) and go to line, command palette inside the editor (F1) with the editor's own commands, replace in file, multi-cursor and column select, move/duplicate line, join lines, sort lines.
Status bar items become real: indentation (spaces/tabs, size) with "Convert indentation", encoding, end of line (LF/CRLF with conversion), language mode picker. Per-project `.editorconfig` read and honoured.

## Phase 2 — LaTeX writing (the manuscript viewer): LaTeX Workshop + LTeX, built in
The reference is VS Code with LaTeX Workshop and LTeX installed: all of the development power plus everything a scientific article needs. Beyond the list below: format document with latexindent (and a BibTeX tidy for refs.bib), build on save with the log parsed into the problems list, multi-file projects (`\input`/`\include`, main file detection) with project-wide labels and citations, `\includegraphics` path completion and image hover, table and equation helpers, journal template insertion and class-aware snippets, bibliography checks (unused or missing keys, duplicates), acronym and glossary support, track changes and comments (`todonotes`-style) in the gutter, and a PDF pane synced to the source.
Completion: `\cite{`/`\citep{` from refs.bib (key, author, year), `\ref{`/`\eqref{` from labels, `\begin{` environments with `\end{` auto-close, `\usepackage{` names, commands and math symbols; snippets (figure, table, equation, align, itemize, theorem); document outline (sections, labels) with go to definition on labels and citations; hover on a citation shows the reference; wrap selection in `\textbf{}`/`\emph{}`; math preview on hover; grammar and style checking as LTeX does in VS Code (LanguageTool through ltex-ls or an equivalent, per-document language, project dictionary and rules, `% LTeX:` magic comments honoured, offline by default, quick fixes in the lightbulb; also for Markdown and plain text), spell check being the first level of it; word count; error markers from the build log in the gutter and a problems list; SyncTeX forward and inverse search with the PDF; fold sections and environments by `\begin/\end` and `\section`.

## Phase 3 — scientific code
Python/R/Julia/YAML/JSON/TOML/Markdown/BibTeX highlighting through the language registry; JSON and YAML folding and schema hints for the project's own files (`project.yaml`); Markdown preview and table helpers; diff view for agent proposals (Monaco diff editor) in the same theme; breadcrumbs; multi-file find (Ctrl+Shift+F) over the project, with replace and preview; Peek of a file from a path or a `figures/x.png` string.

## Phase 4 — settings and keys
Settings > Editor page (mockup first): font family and ligatures, tab size, word wrap, minimap, whitespace, cursor style and blinking, line height, scroll beyond last line, keybinding scheme (VS Code default; Vim and Emacs modes as options), a keyboard shortcuts reference (Ctrl+K Ctrl+S) listing every command and key, user keybinding overrides.

## Rules
Each phase is its own worker task with: mockup first, tests, parity pair, allowlist with ADR, screenshots light and dark. The bundle stays lazy (the editor loads only when a text file opens); every Monaco contribution is an explicit import, as now.

## State, 2026-12-24
Phase 1 and most of phases 2 and 3 are built: see ADR-0060 (amendment 2026-12-24), ADR-0068 and `languages/index.ts`. Left:
- Phase 1: sticky scroll (97 kB more, which takes the editor's chunk to 3,434,721 bytes, over its budget of 3,400,000: the owner decides); `.editorconfig`; trim blanks and final newline on save.
- Phase 2: latexindent and a BibTeX tidy (programs that are not installed), SyncTeX, renaming a label (J11), acronyms, the visual editor.
- Phase 3: Markdown table helpers, schema hints for `project.yaml`, opening a path written in a text, breadcrumbs (a new region: needs a decision).
- Phase 4: the Settings page of the editor and of its keys; Vim and Emacs modes (each needs a library).
