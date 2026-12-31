# ADR-0068 — The manuscript preprocessor: before the compiler runs, every reference of the project becomes a LaTeX macro with a generated definition

**Date:** 2026-12-07
**Status:** Accepted (2026-12-08, decided under the maintainer's rule that logical decisions are made, not asked: units M4a–M4f, M5, M6 and M7 are built and verified; reversible by the maintainer). It amends ADR-0013 d.6, ADR-0063 d.4 and ADR-0062 d.7.
**Implementation:** units M4a–M4f, named in decision 10, are built (see Status). When this was written only what Context names existed: the generated `refs.bib` and the scan of `\cite` keys.
**Note (2026-12-30):** *Context* tells what there was on 2026-12-07. What it calls not built was built by this record and by the steps of ADR-0063, under other names (`packages/workbench-server/src/reference-index.ts`, `reference-uses.ts`, `kq-references.ts`).
**Amends:** [ADR-0013](0013-desktop-workbench.md) decision 6 (the file `gs-values.tex`, the macro `\gsval` and "one macro per cited value": the generated file now covers every kind of reference, and its name and prefix change, subject to open question 2); [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md) decision 4 (for LaTeX a reference is named by a macro, not by `{{cite:<referenceId>}}`; the Markdown path of `packages/writing` keeps the placeholder); [ADR-0062](0062-the-notebook-as-a-workplace-dock-variables-completions-notes-and-kept-outputs.md) decision 7 ("a manuscript includes the file where it is": it includes a copy the build makes, see decision 7 below and Option D); [ADR-0066](0066-first-version-scope.md) decision 2 (it lists "reference type renderers (ADR-0063 steps 3–4)" as out of the first version) and its amendment of 2026-12-07, point 5 (values), see open question 1.
**Related:** [ADR-0006](0006-structural-locators.md) (locators), [ADR-0008](0008-external-discovery-connector.md) (identity is never a key), [ADR-0016](0016-ledger-and-code-harness.md) (the ledger is the only epistemic authority; a reference is not a claim), [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md) decision 2 (edits may not change `\cite`, `\ref`, `\label` or `\gsval`), [ADR-0023](0023-pre-submission-readiness.md) decision 4 (reference integrity), [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (provenance), [ADR-0064](0064-the-notebook-keeps-everything-a-jupyter-user-relies-on.md), [ADR-0067](0067-the-application-keeps-its-files-in-one-hidden-folder.md) decisions 3 and 6.

## Context

The maintainer's request, 2026-12-07 (translated): *"we must have a preprocessor before sending the content to the LaTeX compiler, so that the manuscript can use all the references we have created, for example a reference made as an image of a plot of a notebook; that is documented; what is not documented is the manuscript preprocessor before the LaTeX compilation."*

Checked on 2026-12-07. Every line number is in the working tree at commit 2e2a983.

**What the build does today.**

- `manuscript.build` (`packages/workbench-server/src/manuscript.ts:266-373`) confines the path (:276), chooses a tool (:278), refuses a second build of the same file (:281-282), writes the bibliography (:286-293), runs the tool in the `.tex`'s own folder (:307-315) and copies the PDF beside the `.tex` (:336-358).
- The tool is `latexmk` or Tectonic only (`manuscript-build.ts:11`, `:45-53`). The computer of these checks has `pdflatex`, `bibtex`, `pdftotext` and `pdfimages` and neither of the two, so the build answers "unavailable" here until the application installs a tool.
- Nothing between :293 and :307 prepares anything but `refs.bib`. There is no stage that reads a reference.

**`refs.bib` is written, since commit 5979c29.**

- First line `GENERATED_MARK` (`bibliography.ts:21-22`); a `refs.bib` whose first line differs is not ours and is never written over (`:40`, `:59`, `:85-88`); written to a temporary name and renamed (`:92-95`); a write error is a note, and the build still runs (`:96-99`).
- The keys come from `collectCitations` (`citations-scan.ts:222-287`): `\cite` commands of natbib and biblatex (`:179-181`) in the `.tex` and in every file reached by `\input`, `\include` or `\subfile` (`:182`, `:281`, paths relative to the main file's folder), with comments, verbatim environments and `\verb` skipped (`:132-177`).
- A key that matches no source is returned by name (`bibliography.ts:78-83`) in `unresolvedCitations` (`methods.ts:64-65`, comment at :1834-1840). Nothing in the app reads that field (grep over `packages/workbench-app/src`, 2026-12-07): the keys are returned and shown nowhere.

**There are two grammars of `\cite` today.** The server's (`citations-scan.ts:179-181`) and the editor's, for the completion list (`packages/workbench-app/src/renderer/viewers/manuscript/citations.ts:1-3`). They are separate regular expressions with different name lists. A third macro grammar would be a third copy.

**`gs-values.tex` is not written by any code.** A search of `packages/*/src` for `gs-values` and `gsval` (2026-12-07) finds only `BuildPanel.tsx:5-12`, which tells the person that the build writes it. That is false today. The mockups draw it: the value pill (`docs/design/mockups/manuscript-editor.js:351-366`, with an `is-missing` state "not in the ledger"), the token grammar (`:369`, `:403`), the Insert menu items *Citation from library…*, *Reference to label…*, *Value from ledger…*, *Figure from artifact…*, *Table from run…* (`:1226-1230`, menu items only; no page draws the pickers behind them), the context menu on a value (`context-menus.html:211-`; `manuscript-editor.js:1167`), the Build panel's line (`files-manuscript.html:322`, `files-manuscript-build.html:407`, `:418`) and the `generated` tag on `refs.bib` (`files-manuscript.html:170`) and on `gs-values.tex` (`manuscripts-sidepanel.js:26`). The mockup's example is `\gsval{C-004/mean}` (`manuscript-editor.js:37`).

**What a reference is, and what is built.**

- The types in code are eight: `source-passage`, `figure`, `table`, `cell`, `answer`, `file`, `link`, `note` (`packages/core/src/reference.ts:17-26`). ADR-0063 decision 3 lists seven; `note` comes from its amendment of 2026-11-04 ("a free note … can be cited too, and renders with its own words").
- A `figure` or `table` anchor holds the kept file's project path and its `sha256:` hash: "what the reference is, wherever the file sits" (`reference.ts:41-52`). A `source-passage` holds a library source or a project file, and an ADR-0006 locator (`:32-39`). An `answer` is "never evidence" (`:61-66`).
- What is built: the types, checks, file format and identity in core (`reference.ts`, ADR-0063 step 1); `references.create` with its three producers (`methods.ts:2035`, `server.ts:919`, `references.ts`); the notes it writes. What is not built: `ReferenceStore`, `AnchorResolver` and `ReferenceRenderer` (no such names in `packages/*/src`), the event `references.changed` (no match), and the index of uses (`packages/harness/src/workspace.ts:3-9` and `:21-22` index notes, proposals, claims and library references only). ADR-0063's own header says steps 3–4 are not built and that no mockup draws a reference's renders.
- A kept output is a file in `artifacts/` with a sidecar `<file>.artifact.json` (`notebook-notes.ts:213-260`): `keepable` keeps a PNG or SVG as `figure`, the HTML table of a DataFrame as CSV (`table`), and text (`:81-119`); the record has `hash`, the notebook, cell index and id, output, execution count, environment and lock digest (`:121-142`). `intact` says whether the file still has the recorded bytes (`:173-179`). A reference made from a kept output is `figure` or `table` with `artifact`, `hash`, `notebook`, `cell`, `run`, `output` (`:324-345`). The sidecar is still in `artifacts/`; ADR-0067 decision 6 moves it inside the hidden folder in Phase L, not done.

**What `packages/writing` already decides, for Markdown.** It resolves `{{cite:}}`, `{{value:<id>#<field>}}` and `{{claim:}}` (`writing.ts:76`, `:176-282`) and `{{figure:}}` and `{{table:}}` (`build.ts:45`, `:101-136`). Its rules: a value comes from the last admitted revision of an entity, "never from drifted bytes"; whatever cannot be resolved "stays visible in the output and is reported; a value is never guessed" (`writing.ts:5-7`); codes `entity_unknown`, `entity_drifted`, `field_missing`, `not_scalar`, `source_unknown`, `artifact_unknown`, `artifact_missing`, `artifact_drifted` (`:22-37`). A figure whose bytes no longer hash to the recorded hash is not copied (`build.ts:121-128`); a table is the CSV turned into text (`:81-86`); copied files go to `figures/<id>.<ext>` (`:129`); the build writes `build-manifest.json` (`:155-158`). It has its own CSV parser (`build.ts:47-77`), though `@kinquiria/formats` has `parseCsv` and the app uses it. It reads the ledger's `artifact` entities, not the notebook's sidecars. It is used by `research build` only (ADR-0066 settlement 5). The workbench server does not depend on the ledger package (`packages/workbench-server/package.json`: `@kinquiria/writing` at line 44, no `@kinquiria/ledger`), so the server reads no ledger today.

**Limits that bear on the design (from knowledge; to verify by a build in M4b and M4c).** `pdflatex` and Tectonic include PNG, PDF and JPEG; neither includes SVG without a converter. Tectonic has no shell escape (ADR-0066, amendment of 2026-12-07, point 2) and the build passes `--untrusted` (`manuscript-build.ts:67`). A PDF page number from a locator is the page's index in the file (ADR-0006 :25, `core/locator.ts:96`), which is not the number printed on the page.

**A check made for the macro prefix.** A search of the TeX tree installed on this machine (`/usr/share/texlive`, `/usr/share/texmf*`: `.sty`, `.cls`, `.def`, `.tex`, `.clo`, `.cfg`) for `\kq` or `\KQ` followed by a letter or `@` found nothing, and no file name begins with `kq`. That tree is a part of CTAN, not all of it. See decision 3.

## Decision

1. **The preprocessor is a stage of the build.** It runs in `manuscript.build`, after the bibliography is written and before the tool starts (between `manuscript.ts:293` and `:307`), for every build route (latexmk, Tectonic, and whatever M0 adds), because they all go through that one method. It **reads** the manuscript and the files it brings in, the project's references, the artifacts, the library and the ledger. It never edits a `.tex` file or any file of the person's. It writes only what decision 4 lists. `packages/writing`'s Pandoc route (`research build`) is not changed.

2. **The manuscript names a reference with a LaTeX macro**, so the `.tex` is valid LaTeX as the person saved it. Line numbers in errors and, later, SyncTeX stay true because the compiler reads the person's file and not a copy. A coauthor without the application compiles it as long as the generated files travel with it (ADR-0013 decision 6). The `{{…}}` way of `packages/writing` is rejected for LaTeX (Option B).

3. **One grammar of the macros, in one module** (unit M4a): a pure module in `@kinquiria/formats` (which already holds the LaTeX structure reader `latex-outline.ts` and is imported by both the server and the app). It takes over what `citations-scan.ts` and the editor's `citations.ts` each have today (comments, verbatim, `\input` following, the `\cite` names) and adds the macros below. The preprocessor's scanner, the editor's completion and pills, and the Insert menu all use it, so what the editor inserts is what the build resolves. The macros (prefix `kq`, see decision 11):

   | Macro | Argument | Names |
   | --- | --- | --- |
   | `\cite{key}` and its family | a citation key | a library source (already built; not a `kq` macro) |
   | `\kqcite[note]{R-xxxxxxxx}` | a reference id (`reference.ts:131`: `R-` and eight hex digits) | a passage of a library source |
   | `\kqfigure[includegraphics options]{R-xxxxxxxx}` | a reference id | a kept figure; only the graphic |
   | `\kqtable{R-xxxxxxxx}` | a reference id | a kept table; the `tabular` |
   | `\kqcaption{R-xxxxxxxx}` | a reference id | the reference's title, escaped, for use inside the person's own `\caption{}` |
   | `\kqvalue{<entity>/<field>}` | a ledger entity id, a slash, a field path | one admitted scalar |

   The person writes the surrounding `figure` or `table` environment, the `\caption` and the `\label` themselves, in their own `.tex`; the Insert menu writes that environment (decision 9). The slash in `\kqvalue` is the mockup's spelling (`manuscript-editor.js:37`); `packages/writing` writes `#` (`writing.ts:244`). One spelling is kept, the slash, and `packages/writing` keeps `#` for Markdown; see open question 2.

4. **The preprocessor writes generated files only.** All of them in one folder beside the main `.tex` (decision 7), except `refs.bib`, which keeps its place.
   - `refs.bib` (built). It also gains the sources of the `\kqcite` references, so the person never types their keys.
   - **`kq-generated/references.tex`**, the definitions file. The manuscript inputs it once, in its preamble: `\input{kq-generated/references}`. It holds a fixed part (the macros of decision 3 and the failure behaviour of decision 6) and one definition per reference the manuscript uses, with the file it points at or the reason it cannot be resolved.
   - **Materialized artifacts**: for each figure or table used, a copy under `kq-generated/figures/<referenceId>.<ext>`, or the generated table `kq-generated/tables/<referenceId>.tex`.
   - **Marker.** Text files begin with the generated marker, as `refs.bib` does (`bibliography.ts:21-22`), in `%` comment form. A binary file cannot carry a first line, so each copied figure has a sidecar `<file>.kq.json` whose first key says it is generated, with the hash of the copy, the hash of the source and the provenance of the kept output (notebook, cell, run, environment, from `ArtifactRecord`). A binary is the application's only if that sidecar exists and the file still has the hash the sidecar records. The sidecar also travels with the folder, so a coauthor can see where a figure came from.
   - **Never over a file the application did not generate.** A file with the name but without the marker (or with a changed hash) is left as it is and reported in words, as `refs.bib` is (`bibliography.ts:37-38`).
   - **Removal.** A file that no reference of the manuscript uses any more is removed only if it carries the marker and is unchanged, and only if the previous build of this manuscript wrote it. That list is a record of the application, kept in the build's hidden folder (`.workbench/build/<path>/` today, `manuscript.ts:65`; `.kinquiria/` after Phase L), not beside the `.tex`.

5. **Rendering is by reference type** (ADR-0063 decisions 3, 4 and 8: the type fixes how a manuscript renders it, and a type is one registry entry). Where ADR-0063 does not say, this record says "not decided" and lists it as an open question. It does not invent.

   | Type (or source) | In the manuscript | The preprocessor generates | In the PDF | Built |
   | --- | --- | --- | --- | --- |
   | Library source | `\cite{key}` | the source's entry in `refs.bib` | the citation, as the bibliography style makes it | yes (M1, M2) |
   | `source-passage` of a library source | `\kqcite[note]{R-…}` | a definition that expands to `\cite[p.~N]{key}`, N from the locator's `page=` fragment; the source's entry in `refs.bib` | a citation with the page | no |
   | `source-passage` of a project file (`reference.ts:35`: `target.file`) | `\kqcite{R-…}` | a "cannot be resolved" definition (decision 6): a project file has no citation key | the mark | not decided how it should read |
   | `figure` | `\kqfigure[width=.9\linewidth]{R-…}` inside the person's `figure` | the copy and its sidecar; a definition `\includegraphics[#1]{kq-generated/figures/R-….png}` | the image; with `\caption{\kqcaption{R-…}}` the reference's title | no |
   | `table` | `\kqtable{R-…}` inside the person's `table` | `kq-generated/tables/R-….tex`: a `tabular` made from the kept CSV | the table as text, not as an image | no |
   | value (ledger) | `\kqvalue{C-004/mean}` | a definition holding the admitted scalar as text | the number | no |
   | `note` | not decided | not decided | ADR-0063's amendment says only: "it can be cited too, and renders with its own words" | no |
   | `cell` | not decided | not decided | ADR-0063 decision 3: "renders as a listing or a pointer"; which one is not said | no |
   | `answer` | not decided | not decided | decision 3: "renders only as quoted, attributed to the agent and not as evidence"; how it is typeset is not said | no |
   | `file`, `link` | not decided | not decided | decision 3 names them and says nothing of their render | no |

   Details per type:

   - **Figure.** ADR-0063 decision 3 says "the file with caption and a back-pointer to the run". The file is the copy of the kept file. The caption is the reference's title (`\kqcaption`) unless the person writes their own; where the person's words (the note's body) become the caption is not decided. The label for `\ref` is the person's own `\label` in their `figure` environment. The back-pointer is in the copy's sidecar and in a comment above the definition in `references.tex`. Whether it is also printed in the PDF is not decided. Only PNG is supported in the first units. A kept SVG (`notebook-notes.ts:99-106`) cannot be included by `pdflatex` or Tectonic: it gets the mark of decision 6 with the reason "SVG cannot be included in LaTeX", and no conversion is made silently (open question 5).
   - **Table: a generated `tabular`, not an image.** A kept table is a CSV (`notebook-notes.ts:107-109`), so there is no image of it to include. A `tabular` keeps text as text: it is searchable and takes the document's font, and a journal can still edit it. The cost: a wide table can overflow the page, a long one makes a long PDF, and the person wraps it in the environment they want (`table*`, `\small`). The conversion uses `parseCsv` of `@kinquiria/formats`, not a third parser, and escapes TeX's special characters in one function shared with `\kqcaption`. A row limit, with a visible line saying that rows were left out, is for M4d to measure. The kept CSV comes from HTML with its tags stripped (`notebook-notes.ts:57-71`); formatting the notebook showed is already lost there.
   - **Value.** The macro takes an admitted scalar of the ledger and nothing else, with the rules of `writing.ts:244-282`: the entity must be admitted, its bytes must match the admitted revision, the field must exist and be a scalar. The value is written as `String(v)` as `writing.ts:281` does. Number formatting (grouping, units, significant figures; the mockup's value is `231 400`, `manuscript-editor.js:57`) is not decided; until it is, formatting is the person's own LaTeX around the macro. A number that comes from a notebook's kept output and is not in the ledger may **not** be used through `\kqvalue`: ADR-0016 decision 2 makes the ledger "the only epistemic authority", ADR-0062 decision 7 says a kept output "does not touch the ledger … a note or a kept output is not a claim for", and ADR-0063 decision 5 says a reference "is not a claim". Open question 3.
   - **Source passage.** The page is the locator's `page=N` fragment, which is the PDF's page index. The printed page may differ. Open question 4. The quote of the locator is not printed; whether a quotation can be typeset is not decided.

6. **Nothing is silent.** Every failure is reported by name in the build result and drawn in the PDF where the thing was meant to be, as LaTeX draws `??` for an unknown `\ref`. The definitions file defines, for each failing reference, a definition that prints a boxed `?? <id>: <reason>` and issues a package warning, so the log carries the same words with the line of the person's `.tex`. A reference with no definition at all (the file was not input) fails as any undefined macro does, with LaTeX's own error. The build **runs** in every case below, because a PDF with loud marks is more useful than none, and because a refusal would hide which of many references are fine. It is refused only where it already is (`manuscript.ts:281-282`, and a manuscript that cannot be read). A refusal belongs to a submission check, which is what ADR-0023 decision 4 ("reference integrity") is for.

   | Case | Build | In the PDF | In the result |
   | --- | --- | --- | --- |
   | `\cite` key that matches no source | runs (as today) | LaTeX's `?` and its warning | `unresolvedCitations` (built, `methods.ts:64`) |
   | `\kq…` names no reference of the project | runs | `?? R-…: unknown reference` | new `unresolvedReferences`, each with id, macro and reason |
   | An artifact's current hash is not the reference's `hash` (changed since kept) | runs; the bytes are **not** copied (`writing.ts:5-7`, `build.ts:121-128`) | `?? R-…: changed since kept` | same list |
   | The artifact file is missing | runs | `?? R-…: file missing` | same list |
   | A value not admitted, drifted, absent field or not a scalar | runs | `?? C-004/mean: <writing.ts code in words>` | same list |
   | SVG figure; a type with no LaTeX rendering; a passage of a project file | runs | `?? R-…: <reason>` | same list |
   | A macro is used and the manuscript does not input the definitions file | runs; the scan cannot prove the file missing (a class file may input it) | LaTeX's "Undefined control sequence" | a note in words naming the missing `\input` |
   | A file of ours cannot be written, or a file we did not generate is in the way | runs (as `bibliography.ts:85-88`, `:96-99`) | the marks above | a note in words |

   The Build panel shows the lists. It shows none of `unresolvedCitations` today, so the panel needs a mockup page for the lists (the mockup draws compiler error lines, `files-manuscript-build.html:342-344`, and no list of unresolved references).

7. **Where the generated files live.** Beside the main `.tex`, in one folder, `kq-generated/`, tagged `generated` in the Files tree as the mockup tags `refs.bib` (`files-manuscript.html:170`). Paths in the definitions are relative to the main file's folder, which is the compiler's working directory (`manuscript.ts:310`) and the base of `\input` (`citations-scan.ts:281`). The auxiliary files of the compiler stay in the hidden build folder, as today (`manuscript.ts:302`).

   This is an exception to ADR-0067 decision 3, which says "a record the application writes and reads goes inside, whatever its format". Both readings, so the maintainer can choose:
   - **Reading A (decision 3 as written):** everything generated goes into `.kinquiria/`, and the manuscript inputs `.kinquiria/…`. It keeps the project root clean. It makes LaTeX read a hidden folder, and the tools that skip hidden folders when copying or synchronising (ADR-0067, Negative) would drop the generated files, so the coauthor's copy would not compile. It also puts the person's compile inputs where a person is told not to go.
   - **Reading B (proposed):** the files LaTeX must read are inputs of the manuscript and not records the application reads back. They sit beside the `.tex`, as `refs.bib` and the built PDF already do (ADR-0067 decision 3 itself keeps "a built PDF" outside). Only what the application reads back stays inside: the list of files the last build wrote, the compiler's auxiliary files.

   The copy's sidecar `<file>.kq.json` sits beside the copy, unlike the artifact's own sidecar that ADR-0067 decision 6 moves inside, for the same reason: it has to travel with the figure.

8. **Uses are derived** (ADR-0063 decision 12). The preprocessor's scan says which references and values each manuscript uses. That result is what the workspace index reads to answer "which manuscripts use this reference". Nothing new is stored for it. The index change (`harness/workspace.ts` knows nothing of references yet) belongs with ADR-0063 step 2, and the scan result is shaped for it in M4a.

9. **The editor side is named here and built in its own units.** Completion and the Insert menu write the macros (and the one `\input` line the first time, by the person's act in the editor, never by the build). The value pill and the figure preview are drawn over them. The pill exists in the mockup for `\gsval` (`manuscript-editor.js:351-366`) and follows the new macro name. ADR-0022's invariant ("an edit may not change … `\gsval{}`") follows the new names. The pickers behind *Figure from artifact…*, *Table from run…*, *Value from ledger…* and *Reference to label…* have no mockup page: by [the rule that a screen follows its mockup](../../ARCHITECTURE.md#the-mockups-are-the-specification), they wait for the maintainer.

10. **First version, in units** (each one built and verified on its own):
    - **(a) M4a** the grammar and the scanner as one module (decision 3). No visible change. First: nothing. Mockup missing: no. Verified: the existing tests of `citations-scan.ts` and of the editor's completion pass unchanged on the new module, plus tests for each macro (comments, verbatim, `\input`); a by-hand build of the M2 sample with `pdflatex` and `bibtex` still resolves its citations.
    - **(b) M4b** the definitions file and the unresolved-reference behaviour (decisions 4 and 6): `kq-generated/references.tex`, the marker rule, removal, `unresolvedReferences` in the result and its lines in the Build panel. First: M4a. Mockup missing: yes, the Build panel's lists. Verified with a real build: a sample that uses `\kqfigure{R-00000000}` (unknown) builds, `pdftotext` finds `?? R-00000000` in the PDF, the log has the warning with the right line of the `.tex`; the folder is copied to an empty directory and built there without the application, with the same result (Tectonic's `--untrusted` to be checked too). Until M0 the real build is by hand with `pdflatex`.
    - **(c) M4c** figures from kept notebook artifacts, end to end (the maintainer's example): `\kqfigure` resolves a `figure` reference, the copy and its sidecar are written, a changed kept file gives the mark. First: M4b; the kept-artifact reader (read through the layout module of Phase L when it exists). Mockup missing: yes, the picker behind *Figure from artifact…* and the preview over `\kqfigure`. Verified: a fixture project with a kept PNG and its sidecar builds and `pdfimages -list` shows one image; the PNG is changed and the build shows the mark and copies nothing; once on the maintainer's own project, with a plot from a real kernel.
    - **(d) M4d** tables: the generated `tabular`. First: M4c (the materializing code). Mockup missing: yes, the picker behind *Table from run…*. Verified: a kept CSV with a comma, a quote and an accent builds; `pdftotext` finds the cells; a CSV over the row limit shows the line that says rows were left out.
    - **(e) M4e** values from the ledger. First: the server reads the ledger (it has no dependency on it today); `writing.ts`'s value rules extracted to one function used by both paths; the maintainer's answer on the prefix (open question 2). Mockup missing: the pill exists; the picker behind *Value from ledger…* does not. Verified: a fixture ledger with one admitted entity builds with its number in the PDF; editing the ledger file gives the "drifted" mark; an unknown entity gives the "not admitted" mark.
    - **(f) M4f** source passages with locators: `\kqcite` to `\cite[p.~N]{key}`. First: M4a and the keys of M1 (built). Mockup missing: the reference picker. Verified: a build with a passage reference shows the citation and its page, and the source is in `refs.bib` without the person typing its key.
    - **Waited, and is built (2026-12-30), but for the formatting of numbers, which stays as the program wrote them:** the types `note`, `cell`, `answer`, `file`, `link`; SVG conversion; number formatting; the printed page; the index of uses (decision 8); a "flatten for submission" export (see Consequences).

11. **Names.** The product's prefix is `kq` (the product is Kinquiria; `packages/workbench-app/src/renderer/product.ts` holds the name, and the code already uses `kq-file`, `@kinquiria` and `.kinquiria`). Macros: `\kqcite`, `\kqfigure`, `\kqtable`, `\kqcaption`, `\kqvalue`. Internal macros use `\kq@…`. The folder is `kq-generated/` and the definitions file `kq-generated/references.tex`. Collisions: to verify. By knowledge, no widely used LaTeX package defines a command beginning `\kq`; the search of this machine's installed TeX tree found none (Context); the full CTAN was not checked, there being no network. The check to make when there is one is a search of CTAN's package sources for `\kq`. `\gsval` and `gs-values.tex` are the old prefix (`gs`, before the rename). Seven mockup files use them (`manuscript-editor.js`, `context-menus.html`, `files-manuscript.html`, `files-manuscript-build.html`, `manuscripts-sidepanel.js`, `manuscript-comment.html`, `styleguide.html`), and so do ADR-0013 decision 6, ADR-0022 decision 2, the amendment of ADR-0066 (point 5) and `docs/design/identity.md:224` (grep of `docs/`, 2026-12-07). This record edits none of them: the mockups are the maintainer's ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)), and the ADRs get a line when this is accepted. Until the maintainer decides (open question 2), the code uses no `gs` name.

    Sketch of the definitions file's fixed part, to be tested by a real build in M4b (not tested):

    ```tex
    % Generated by the application from the project's references, library and ledger. Do not edit: every build rewrites this file.
    \makeatletter
    \providecommand\kq@bad[2]{\fbox{\textbf{??~#1: #2}}\PackageWarning{kq}{#1: #2}}
    \providecommand\kq@call[2]{\@ifundefined{kq@#1}{\kq@bad{#1}{not defined by the last build}}{\csname kq@#1\endcsname#2}}
    \newcommand\kqfigure[2][]{\kq@call{fig@#2}{{#1}}}
    % one line per reference used, for example:
    \@namedef{kq@fig@R-1a2b3c4d}#1{\includegraphics[#1]{kq-generated/figures/R-1a2b3c4d.png}}
    \@namedef{kq@fig@R-5e6f7a8b}#1{\kq@bad{R-5e6f7a8b}{changed since kept}}
    \makeatother
    ```

## Options considered

### Option A — Macros and generated files (selected)

- **Pros:** the `.tex` is valid LaTeX, so error lines and SyncTeX stay true; a coauthor compiles without the application when the generated files travel; every compiler reads the same files; a failure is visible in the PDF and in the log; the person's file is never edited by the build (ADR-0013 decision 7).
- **Cons:** the person's `.tex` carries `\kq…` macros and one `\input`; the manuscript folder grows by a generated folder; the macro layer is TeX code that must work in `pdflatex`, Tectonic and `latexmk`.
- **Rejected because:** not rejected.

### Option B — Rewrite the source into a temporary copy with the placeholders expanded (the `{{…}}` way of `packages/writing`)

- **Pros:** any expansion is possible, including text and listings that a macro cannot make; no generated files beside the manuscript; no `\input` line; a single flat output a journal could take; it is the way `packages/writing` already works for Markdown (`writing.ts:76`, `:284-290`), with its drift rules written and tested.
- **Cons:** the `.tex` the person saves is not LaTeX: `{{cite:R-…}}` reads to TeX as groups and prints nothing, silently. Errors are reported against the copy's line numbers, and SyncTeX would map to the copy. A coauthor cannot compile the source without the application. Two documents exist, the one edited and the one compiled.
- **Rejected because:** line numbers, SyncTeX and the coauthor's compile all break, and the source stops being valid LaTeX.

### Option C — No preprocessor: the person writes `\includegraphics{artifacts/…}` and `\cite` by hand

- **Pros:** nothing to build; valid LaTeX; works for a figure today, as ADR-0062 decision 7 says ("a manuscript includes the file where it is").
- **Cons:** nothing checks that the file is still what was kept; a table or a value has no such path; a moved or renamed file breaks silently; the project's references are not "used", so no use is derived (ADR-0063 decision 12); the path depends on where the person put `artifacts/`, which ADR-0067 decision 5 leaves free.
- **Rejected because:** it does not make the references usable, which is the maintainer's request.

### Option D — The macros, but no copy: `\kqfigure` points at the kept file where it is

- **Pros:** no duplicate bytes (figures can be large, and this machine's disk is nearly full); no copy that can go stale; it is what ADR-0062 decision 7 says.
- **Cons:** the manuscript's folder is not self-contained: the path leaves it (`../artifacts/…`, or wherever the person's structure puts it), so a coauthor who gets the manuscript folder lacks the figures; the compiler may be asked to read outside the folder; the drift check still has to be made on every build, and the compiler would still use bytes that may have changed.
- **Rejected because:** the coauthor and the drift rule. It is the cheaper option on disk, and the maintainer may prefer it; it changes decision 7 of this record and nothing else.

### Option E — Convert every reference to an image or PDF before inclusion

- **Pros:** one inclusion path (`\includegraphics`) for every type; tables look exactly as the notebook showed them.
- **Cons:** tables stop being text; needs a renderer (a browser or a converter) the application does not ship; values as images are absurd.
- **Rejected because:** only the figure type is an image, and a kept table is a CSV.

## Consequences

### Positive

- A reference made anywhere in the application, including a plot of a notebook, can be used in a manuscript, and the build says when it cannot.
- The editor and the build share one grammar; the `\cite` grammar stops being in two places.
- The person's `.tex` is never rewritten by the build.
- The scan gives the index its uses without a store.

### Negative

- **Version control.** The generated folder holds copies of figures and generated TeX. Whether to commit them is the person's choice: committing them lets a coauthor compile without the application (ADR-0013 decision 6); ignoring them keeps the repository small, and the coauthor then has the source and not the figures. The application does not decide. It writes `kq-generated/` whole on every build, so a committed copy changes only when a reference changes.
- **Journals that want one flat file.** Submission systems often take one `.tex` with the figures in a flat folder. A later *flatten for submission* export would resolve every macro into the TeX it stands for and gather the files. It is named here and not designed. *Built 2026-12-26:* `manuscript.flatten` (`flat-manuscript.ts`), from the menu of the manuscript, Export › One .tex for the journal.
- **Coauthors.** One without the application compiles the folder as long as `kq-generated/` and `refs.bib` travel with it. One who edits the `.tex` and removes a macro changes what is used; the next build in the application drops the unused copy. One who edits a generated file loses the edit on the next build, as the marker says.
- **Engines.** Tectonic, `latexmk`, and a plain `pdflatex` with `bibtex` all read the same generated files. That the fixed macros work in each is checked by a real build in M4b, and Tectonic's `--untrusted` mode is part of that check.
- **One main manuscript per folder.** `refs.bib` already assumes it (`bibliography.ts:50`: two manuscripts in one folder rewrite each other's `refs.bib`). The generated folder inherits the same limit, and the removal rule (decision 4) is scoped to the files the manuscript's own last build wrote so that it cannot delete another's. Two manuscripts in one folder are not decided.
- **A drifted figure is not shown.** A person who edited a kept PNG by hand gets the mark until they keep it again. That follows `writing.ts` ("never from drifted bytes") and is stricter than showing the new bytes.
- **SVG.** The notebook keeps SVG figures (`notebook-notes.ts:99-106`) that this stage cannot include in the first version.
- The Build panel's false line about `gs-values.tex` (`BuildPanel.tsx:5-12`) stays false until M4b, and its mockup line (`files-manuscript.html:322`) names a file that this record renames.

### Neutral

- `packages/writing` keeps the `{{…}}` placeholders for the Markdown route and `research build`. The two routes agree on drift and on unresolved items by sharing rules, and not by sharing syntax.
- The notebook's kept artifacts and the ledger's `artifact` entities stay two things (`build.ts:107` reads the ledger's; this record reads the notebook's).

## Compliance

**Implementation:** see the head of this record. A unit is done when its check in decision 10 passes with a real build, and a UI part also needs its mockup and the comparison with it in both themes.

## Open questions for the maintainer

1. **Scope in 0.1.0.** ADR-0066 decision 2 puts "reference type renderers … (ADR-0063 steps 3–4)" out of the first version, and decision 3 freezes new ADRs and mockups outside the journey. Its amendment of 2026-12-07 puts the bibliography and values in, and you have now asked for figures. *Recommendation:* M4a–M4c before 0.1.0 (your example), M4e (values; point 5 of the amendment already promises it) as soon as the server reads a ledger, M4d and M4f in order after, none of them blocking the release; and amend decision 2 of ADR-0066 with one line when this record is accepted.
2. **Prefix and the old names.** `\gsval` and `gs-values.tex` carry the old prefix and are drawn in seven mockup files and named in three ADRs and `identity.md` (decision 11). *Recommendation:* `kq` as in decision 11, `\kqvalue{C-004/mean}` and `kq-generated/references.tex`, you change the mockups, and the ADRs get a line. The alternative is to keep `\gsval` as an alias of `\kqvalue`, which is one more definition and leaves the old prefix in manuscripts for good. Also yours: the id separator, `/` as in the mockup or `#` as in `packages/writing`; *recommendation:* `/`.
3. **A number from a notebook that is not in the ledger.** May `\kqvalue` print it, marked as not admitted? *Recommendation:* no. ADR-0016 decision 2 makes the ledger the only authority and the ledger is not in the first version's UI (ADR-0066 decision 2), so until it is, a number from a notebook is either typed by the person or enters through a kept table or figure. The fork is that a person without a ledger then types numbers by hand, which ADR-0013 decision 6 sets out to avoid.
4. *(Answered 2026-12-30, see the amendment at the end.)* **Page of a passage.** The locator's page is the PDF's page index, not the printed one. *Recommendation:* print the PDF page as it is, let the person override it through the macro's optional argument, and say in the sidecar which it was. The alternative is to ask the person for the printed page when making the reference, which needs a field no mockup draws.
5. **SVG figures.** Refuse them with the mark (first version), or rasterize them to PNG at a stated resolution with the sidecar saying so (`sharp` is in the package)? *Recommendation:* refuse in the first version, and later change what the notebook keeps (matplotlib can give a PDF, which LaTeX includes) before converting anything.

## Not decided (listed so that they are not invented)

- How `note`, `cell`, `answer`, `file` and `link` render in LaTeX (ADR-0063 decision 3 and its amendment say a word each and stop there).
- Where a figure's caption comes from beyond the reference's title, and whether the back-pointer to notebook, cell and run is printed in the PDF.
- A passage of a project file (`reference.ts:35`) in a manuscript.
- Number formatting of a value; the row limit and column alignment of a table.
- Two main manuscripts in one folder.
- What a manuscript shows for a reference after its source is deleted from the library.

## Amendment (2026-12-24): `\kqnote`

A sixth macro, `\kqnote{R-…}`, for the types `note` and `answer`, which this record left undecided. It prints a note's own words as paragraphs, or the quoted answer in a `quote` environment with the line that it is the agent's and not evidence (ADR-0063, amendment of the same date). It is written by its command, which completes the notes of the project; it has no button and no window of its own. Still not decided: `cell`, `file`, `link` and a passage of a project file; a macro that names one prints the mark with the reason.

## Amendment of 2026-12-26 — where the kept files are

Where this decision says `artifacts/`, read `.kinquiria/kept-outputs/files/` (ADR-0067 decision 6 as amended).

## Amendment (2026-12-27): "Put in the manuscript…" from where things are

Until now the way in was the Insert window of the text, and only for what was kept from a notebook, a chart or a figure of several panels. Now each place that has something for a paper offers it, and the way is one (`ui/into-manuscript.ts`): the main manuscript opens at its Insert window with that thing chosen, at the caret, or at the end of the text when the caret is where nothing is printed.

- **A file of the project** (a CSV or a TSV, a PNG, a JPEG or an SVG). The text does not name the file, which may change after the paper is read: a copy of it as it is now is kept (`manuscript.file.keep`), and the text names the copy. The anchor and the record of the copy say the file (`file`). The same bytes again are the same reference. Other bytes are a newer result of the same place, and the manuscript says so as for a notebook (ADR-0084 decision 5). What a page does not take (over 40 rows or 12 columns) is refused in words before anything is kept.
- **A table read from a page of a paper** (`.table.json` beside its CSV) takes the caption it was printed with, and its insertion credits the paper, as a chart's does. It is not an estimate: the numbers are the authors' own (`printed`).
- **A passage** goes in as its citation, or with its words between quotation marks before the citation. From the reader the words are on, because the person selected them. The passage is marked in the PDF, as evidence is, so that it is found again.
- **A note** goes in as what it is on: the passage, the figure or the table. A free note and a quoted answer go in by `\kqnote`, which has its own window now. A note on a cell, a file or a web page cannot be shown, and its row says so.

The agent has the same way by `manuscript_have`: it lists what the text can have, each with the exact LaTeX that puts it in, or keeps a file and answers with that one. It never needs to copy the numbers of a table. What it puts in is still a suggestion that the person decides (ADR-0034).

## Amendment (2026-12-27): several at once

A sentence often rests on more than one source, and until now each one was a new trip to the window. The Insert window takes several things of its kind: a box in each row (Shift+Enter from the search box), what is chosen over the list in the order it goes in, and the search can change in between. What is written depends on the kind:

- **sources**: one citation, `\cite{a,b}`;
- **references to labels and numbers**: a list in the language of the manuscript ("a, b and c"). A number of a table is added once it is chosen in the table, with what goes beside it (ADR-0095), and each number is kept with the result it comes from when the list goes in;
- **figures and tables**: one after the other, each in its own environment;
- **passages and notes**: one after the other, each with its own place in its source.

With nothing in the list the window does what it did: the row that is chosen goes in. Where a name takes the place of another (another value, another figure), or is written inside a command that has room for one, only one is chosen. A citation always has room for more.

The agent is told the same rule: a sentence that rests on several sources cites them all in one citation, and it cites only those that say it. The passes with three models showed that the agent never saw the key of a source and wrote it from the author and the year, which names another work when there are two. `manuscript_have` now has the type `source`, which gives the citation of each source by its id, and a suggestion whose new citation names no source of the libraries and no entry of the manuscript's own bibliographies is refused with the key and the way to get the right one.

## Amendment: the page that is printed (2026-12-30)

Open question 4 is answered in a third way: the application reads what the page prints of itself. "p. 3" for the page 1236 of a volume is a wrong citation, and nobody notices it.

1. **The number is told by the pages near it**: at their top and foot, the one that goes up by one from page to page in at least three of them (`printed-page.ts` of `packages/formats`). A year, the number of an article, a table or "Page 3 of 12" beside the number of the volume are not taken for it. Roman numbers and letters ("e6", "S12") are read as they are.
2. **A page that has no number of the work is cited with no page**: the cover of a repository, a supplement, or the manuscript of the author when the reference says the pages of the journal.
3. **When the PDF does not say it, the place of the page in the file is printed, as before.** The optional argument of `\kqcite` always wins.
4. The locator does not change: it keeps the place in the PDF, which is what finds the passage again. What was read is kept on the computer by the hash of the PDF.

**Measured** on 91 open articles, against the pages that Crossref gives: of the 43 that have a range, 36 are right on every page, and the other 7 are manuscripts of the author or begin with a cover, and are cited with no page there. None is wrong. Four theses with Roman numbers first are right too.

## Amendment of 2026-12-31 — resvg draws the SVG, not sharp

`sharp` draws an SVG with librsvg, which brings a copy of glib. In the desktop application on Linux, Electron has already loaded the glib of the system: the two mix, and the process that converts ends on every SVG. In Node alone it works, so no test saw it, and no figure in SVG could be compiled, put in Word or exported from the application.

1. **`resvg` draws every SVG**, on every system, so that a figure is the same wherever it is made. It uses no library of the system. `sharp` goes on reading and writing PNG, JPEG and TIFF, which work.
2. **What an SVG may name.** resvg would open a picture that the file names by its address. The addresses that are not inside the file are taken out before it is read, also when they are written with entities.
3. **Letters.** On Linux the families `sans-serif`, `serif` and `monospace` are those that the system says (`fc-match`), as in any other program.
4. The sidecar of a figure says `resvg` and its version. A PNG made before is made again the next time the manuscript is compiled.
5. **A test asks it of Electron itself** (`tests/ui/src/draws-figure.ts`), in the built application and in the package of each system. What starts a process or loads a built library is tried there, not only in Node.

## Second amendment of 2026-12-31 — `sharp` reads no picture in the application

The first amendment said that `sharp` goes on reading PNG and JPEG, "which work". They do not, in the desktop application on Linux: asked what a PNG is (`metadata()`), or to turn a photograph (`rotate()`), it ends its process, also in a process of its own started with `ELECTRON_RUN_AS_NODE`. Adding a PNG as a panel of a figure closed the server of the project.

1. **The server loads no library of pictures.** What a PNG or a JPEG is, its size and how the camera turned it are read from its first bytes (`picture-header.ts`).
2. **A picture is never made again to be turned.** A photograph that the camera stored turned goes into the figure with the bytes of its file, put in its place by a `transform`; the word of the camera is taken out of those bytes (`asStored`), so that a program which obeys it and one which does not show the same.
3. **What is shown smaller or turned on screen is made by resvg**, in the process that draws every figure. It is a PNG, also of a JPEG.
4. `sharp` stays in the tests, which run in Node. It is still a dependency of the server; taking it out of the package (and its entry of [ADR-0069](0069-licences-of-shipped-dependencies.md)) is left for the owner.
5. The test of Electron (`tests/ui/src/draws-figure.ts`) adds a PNG, a PNG that is shown smaller and a turned photograph.
