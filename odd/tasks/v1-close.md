# Close the first version (ADR-0066)

Scope and settlements: `docs/decisions/0066-first-version-scope.md`. This file is the order of work and its evidence. A unit is done when its check passes; UI units also need CLAUDE.md rule 2 (parity, screenshots light and dark looked at by the orchestrator).

## Baseline, measured 2026-12-07

- `pnpm typecheck`: clean. Package tests: 3,327 pass, 0 fail (core 160, formats 63, ledger 183, library 667, discovery 145, harness 741, driver 36, compute 46, writing 36, cli 19, workbench-server 625, workbench-app 606).
- `pnpm lint`: was failing on one import order (`MediaViewer.tsx`), fixed; 108 warnings remain.
- `main` is 189 commits ahead of and 5 behind `origin/main`. Nothing pushed since October.
- UI suite (Playwright, light and dark, 45.9 min): 1,356 passed, 65 failed, 21 skipped. Failures by spec (both themes counted): `mockups.spec` 40 (20 mockup pages), `library.spec` 6, `electron-startup.spec` 6, `map.spec` 4, `startup-parity` 2, `shell.spec` 2, `selection.spec` 2 (settings-appearance.html), `parity.spec` 2 (map), `discover.spec` 1 (dark only: likely flaky). Log: `/tmp/kq-ui.txt` (throwaway).

## Phase 0 — Freeze and back up

- [x] T0.1 ADR-0066 written.
- [ ] T0.2 Owner: merge the 5 commits of `origin/main` and push `main` (owner pushes in one batch). **Risk until done: six weeks of work exist on one disk.**
- [ ] T0.3 Label open issues outside ADR-0066 `post-v1`; close the ones already built (#193 partly, #195, #196, #198, #204, #212, #218, #222 need a check each).

## Phase 1 — Green baseline

- [ ] T1.1 UI suite green for what Phase L does not rewrite: `mockups.spec` (20 pages), `library.spec` (3 tests), `shell.spec`, `selection.spec`, `discover.spec:67`. Each failure is named as baseline drift (with the commit or ADR that explains it) or as an app defect; a baseline is renewed only for drift.
  - Done 2026-12-07 (19116f5): 40 of the 53 failures were baseline drift, each traced to a commit (rail without Manuscripts 18eb57b, Environments link 24fe242, Appearance link b844a6c, dock buttons f09da50, and others) or to a new mockup page with no baseline; `discover.spec:67` is flaky at `openApp` (3 of 3 alone). Rerun of the five specs, both themes: 323 pass, 13 fail.
  - Left, mockup defects that need the owner's word to edit a mockup: axe `aria-allowed-attr` on `.is-editing` (`agent-dock-grounded.html`, `notebook-dock.html`); axe `aria-required-children` on `.tree` (`files-new.html`); axe on `.cell-kind` in dark (`notebook-keys.html`); a script error on load (`environments-new.html`); hard-coded `#000`/`#fff` (`files-media.css`); and the colour checker not knowing the `--pv-*` scheme colours of `settings-appearance.html`.
  - To check later: aria baselines `discover-build-error`, `discover-import`, `discover-offline` still say `Environments [disabled]` and pass; they may not be compared.
- [ ] T1.1b With Phase L: `electron-startup.spec` (3 tests) and `startup-parity` go with L2; `map.spec` (2 tests) and `parity map` go with L7 (the split canvas and notes).
- [x] T1.2 CI runs `parity.spec.ts`: `ui-tests.yml:35` runs `playwright test`, `playwright.config.ts:4-6` matches every `*.spec.ts`, projects light and dark.
- [ ] T1.3 Lint warnings: leave; no work.

## Phase 2 — Real window and package (the largest unknown, first)

- [x] T2.1 Run the journey's screens once in a real Electron window and record what fails: Monaco under `file://`, `kq-file`, the CSP, pdf.js in the Reader, `setZoomFactor`, media playback.
  - Done 2026-12-07 by a read-only verifier, headless Ozone on the fixture project (scripts in `/tmp/kq-t21/`, throwaway). No item failed: Monaco mounts and types in `.md`, `.py`, `.tex` and its worker starts under `file://`; `kq-file` serves an image and a PDF, answers a range request with 206 and refuses traversal; zero CSP violations on every screen; the Reader draws pages and the pdf.js worker loads; interface size 130, 85 and 100 % sets the zoom factor; wav, ogg, mp3, opus, VP9 webm and H.264 mp4 play and seek; every rail view and Settings page opens with no page or console error.
  - Not checked: a visible window, real audio output, a large library PDF, and the packaged build (T2.3, T2.5).
  - `electron.spec.ts:30` is fragile, not broken: its 5 s wait is shorter than a startup under load (it read "Loading libraries…" at load 27 and passed in 2.8 s at load 2). To fix with L2, which rewrites startup.
  - For T2.3: the `Cannot load "@napi-rs/canvas"` warning comes from `pdfjs-dist/legacy` in Node and will print in the utility process of the package; a `[SharpElectronLinux]` warning about sharp binaries appears on stderr from a process not identified.
  - Seen, not judged against a mockup: a `.ipynb` opened from Files shows raw JSON in Monaco; a `.pdf` in Files says "Open in reader — not yet available".
- [x] T2.2 PDF text extraction without Poppler (ADR-0066 s.9): `packages/harness/src/pdf.ts` no longer needs `pdfinfo`/`pdftotext`.
  - Done 2026-12-07 (31d7397), as "made optional", not removed: `pdf-poppler@1` text and `poppler-page-text-nfkc-whitespace@1` checks exist in records, so that reader stays and says "Poppler is not installed" where it is absent. The locator check (`extractPdfClaims`, `evidence_verify_locator`) now reads with pdf.js by default and records the pdf.js procedure id. New text was already read by `pdfjs-text@1`.
  - Evidence: harness tests in a sandbox with no Poppler (bwrap, `/usr/bin/pdfinfo` and `pdftotext` removed): before, 29 of 741 fail; after, 728 pass, 13 skipped (the tests of the Poppler reader), 0 fail. With Poppler: 741 pass. Typecheck clean, lint clean (108 warnings as before), workbench-server tests 0 fail.
  - Open: one harness run with Poppler showed 1 failure that six later runs did not repeat; the test was not captured. `README.md:54` still lists Poppler in the container (true for the container; T6.4).
- [ ] T2.3 Package for Linux (AppImage and deb): builder config, ASAR, the server utility process and the Python kernel worker reachable from the package, fonts bundled (IBM Plex, #222).
  - Built 2026-12-07 on branch `t2.3-package` (worktree `gentle-science-t23`), **not merged**: the owner put the manuscript first, and the font change needs a full UI suite run. electron-builder 26.18.0 (MIT); `Kinquiria-0.1.0-x86_64.AppImage`, 198 MiB; `packaged.spec.ts` passes on the unpacked tree, the extracted AppImage and the AppImage: window, utility process connected, Library table, Monaco, Reader, notebook opens, IBM Plex in `document.fonts`, no console or CSP error.
  - `asar: false`: `kernel_worker.py` (`workbench-server/src/kernel.ts:84`), sqlite-vec's `vec0.so` and sharp's libvips are found from `import.meta.url` and cannot be read inside an archive; with ASAR sqlite-vec would have failed silently into the slow path. In the package sharp, onnxruntime-node, sqlite-vec and pdf.js text extraction work.
  - Deb not built: fpm's bundled ruby needs `libcrypt.so.1` (Fedora `libxcrypt-compat`, needs sudo). The config adds `bubblewrap`, `socat`, `ripgrep` to its dependencies (used by the compute sandbox when a run is asked, not at start; an AppImage cannot declare them).
  - For the owner: `appId` (suggested `io.github.efirvida.kinquiria`), the maintainer line, a product description and category for the launcher.
  - Not verified: a cell run in the package, a visible window, the deb, cold-start time. On a fresh profile Chromium's network service connected to Google addresses at start (2 of 2 fresh profiles, 0 of 3 reused); hostnames not captured; to check in T2.5 whether the dev build does the same and to turn it off.
  - Found on the way: `workbench-server`'s `files` omits `src/`, so `kernel_worker.py` is missing from a packed tarball too.
- [ ] T2.4 First-use fetches behind a confirmation: pixi (ADR-0061), embedding model (ADR-0018, #244). Welcome's setup lines say what was found (TeX, pixi, model).
- [ ] T2.5 Install the package on a clean Linux user and open `p1`.

## Phase 3 — Stop data loss and wrong results

- [x] T3.1 Closing a dirty tab asks (ADR-0066 s.4): mockup page drafted, then built. Unsaved-changes mark on the tab.
  - Files host done 2026-12-07 (e1d8963). Draft mockup `files-close-unsaved.html` (**not reviewed by the owner**): states one, many, save-failed, tab. Delete and Ctrl/Cmd+W on a dirty tab, switching project, and closing the window or quitting all ask; the window close is held by the main process (`main/window-close.ts`, channels `window.unsaved`, `window.close`, `window.stay`, event `window.closing`). Parity `files` 64 of 64 in both themes; the screenshots of one (light) and save-failed (dark) were looked at.
  - Found and fixed on the way: leaving the Files view for another view dropped open tabs and unsaved text silently. Open files now live above the view (`views/files/useFilesSession.ts`).
  - Decisions taken, reversible: Escape does not dismiss the dialog (`identity.md`); the three buttons are plain because primary and danger do not reach 7:1 in light; the tab keeps the owner mockups' dot and gains `aria-description`; six ordering entries in the parity allowlist under ADR-0062 d.1, as every other Files screen has.
  - Notebooks and Maps done 2026-12-07: one guard (`renderer/unsaved.ts`) that Files, Notebooks and Maps register with; project switch and window close ask once and list every unsaved document. Notebook documents, runs and outputs, and map sessions, now live above their views, so leaving the view no longer drops them (it did, as for Files). Also fixed: the main process forgot unsaved documents when a rail link changed the address, so a window close after that dropped text. Tests `unsaved-guard.spec.ts` 9 of 9; twelve UI specs both themes 209 passed, 4 failed (the known `map.spec` 110 and 227).
  - Not verified: quit (shares the window-close gate, not tested alone); an `input()` waiting while the view is left; a real kernel across a view change (a gated fake was used). "Don't save" on a project switch reloads the documents from disk even if the selector is then dismissed.
  - For the owner: a dirty tab shows the dot in place of the close mark (as the mockups draw it), so the mouse cannot close it; a failed save shows the reason in the dialog and also in the viewer's own notice (`FileViewer.tsx:144`), which no owner mockup draws; the server says only "internal error" for an OS write failure.
- [x] T3.2 A notebook run saves first (ADR-0051): already built, `useRuns.ts` calls `saveForRun` before `notebook.run`; the server reads the saved file (`notebook.ts:642-660`). To confirm on the journey: a run whose save fails does not run.
- [x] T3.3 Agent notebook edits and runs ask, with the remembered choice (ADR-0052): already built, `harness/src/notebook-gate.ts` `allowNotebookChange`, wired in `notebook-tools.ts:481-493`, store `notebook-permissions.ts`. The ADR's "not built" note is stale (T6.3). To see once live in T4.2.
- [x] T3.4 Grounded turns that did not retrieve are not shown as cited answers (ADR-0029 d.2): already built as a label, `grounded.ts:252` marks the turn `ungrounded` and `GroundedAnswer.tsx:113-117` says "Not from the selected sources"; citations come only from the hit registry. To see once live in T4.2.
- [ ] T3.5 Files tree: New file and New folder are live (`FilesShell.tsx:135-150`). Rename and Delete have server methods (`server.ts:883-884`) and no UI; build them only where a mockup draws them.

## Phase 4 — Missing steps of the journey

- [ ] T4.1 Manuscript build with `latexmk` or Tectonic from `PATH` (ADR-0066 s.5): `manuscript.build` real, log shown, the built PDF opens in the Reader viewer.
  - Built 2026-12-07 (514fd22 and the commit after it); left open until a real tool has built once. The server runs latexmk, else Tectonic, with no shell and shell escape off, a 5 minute limit and a log capped at 256 KiB; auxiliary files go to `.workbench/build/<path>/` and the PDF is copied beside the `.tex` (ADR-0067 d.3). A second build of the same manuscript is refused with `conflict`.
  - New mockup page `files-manuscript-build.html` (states failed, timeout, unavailable, building, built), drafted by the orchestrator because no mockup drew them; **the owner has not reviewed it**. The viewer follows it; parity passes for all its states in both themes, and the side-by-side screenshots of failed, building and unavailable were looked at.
  - Not verified: a build with a real `latexmk` or Tectonic (this machine has neither; fakes were used); a real timeout (stubbed answer); a PDF over 8 MB in the pane.
  - Decisions taken, reversible: `.notice.is-error` is one shared rule and its text is ink, not red, everywhere; a refused build is asked again every second until the running one ends; the new states reuse the parity allowances of `files manuscript build` (`parity.spec.ts`); a timeout shows "No PDF" even when an older PDF exists, as the page draws it.
  - Left: no request signal reaches the build, so closing the server does not stop it; `.workbench/build` is one more literal for L1; "256 KiB" is repeated in the client; the app loads no IBM Plex (T2.3, #222).
- [ ] T4.2 Agent session from the UI against a live model (Haiku): prompt, tool rows, a dialog answered, a proposal accepted and one refused. Fix what stops it.
- [ ] T4.3 OpenAlex unsigned state said in Settings > Sources (ADR-0066 s.6).
- [ ] T4.5 Notes index live in "Maps and notes" (owner, 2026-12-07): the list and reading of notes that `map.html` draws (`map/MapShell.tsx:164-175`, `map/SidePanel.tsx:70`, `map/NotePane.tsx`); editing and backlinks stay unavailable. Needs a server method that lists notes.
- [ ] T4.6 Welcome's "Getting ready" list live (owner, 2026-12-07; with T2.4): provider, pixi, TeX, search model, each with what was found and a link to its setting (`Welcome.tsx:102`).
- [ ] T4.7 Folder import names the file in progress (owner, 2026-12-07; #209), as `folder-import.html` draws it.
- [x] T4.4 `input()` field in the notebook: built end to end (`kernel_worker.py:410`, `notebook.ts:591,681`, `CellView.tsx:723`, `StdinField.tsx:21`).

## Phase M — The manuscript from `\cite` to the PDF (ADR-0066 amendment of 2026-12-07; owner, same day)

Before packaging is merged. Inventory of 2026-12-07 (read-only verifier): nothing writes `refs.bib` or `gs-values.tex`; the Build panel says the build does (`viewers/manuscript/BuildPanel.tsx:5-12`), which is false today; the completion inserts a derived key, an import writes another, `writing` a third; this machine has `pdflatex` and `bibtex` and neither `latexmk` nor Tectonic, so Build answers unavailable here.

- [x] M0 (TinyTeX and the Welcome line left) The LaTeX setup flow (second amendment, owner 2026-12-07): detect an installed environment, say it and use it; when none, propose installing one, Tectonic by default, the other main ones offered; nothing fetched without confirmation. Needs mockup states (setup, Settings, the Build panel's unavailable state). The build must accept what detection finds (`latexmk`, Tectonic, and a plain `pdflatex`/`xelatex`/`lualatex` with `bibtex`/`biber`), which today it does not.
- [ ] M8 LTeX+ as the grammar and spelling server of the manuscript editor: fetched with confirmation, run offline as a process, diagnostics and quick fixes in Monaco, the status item live. Needs Java (the release bundles a runtime; size to be measured) and the grammar squiggle and menu the mockup draws.
  - Draft mockups 2026-12-07 (**not reviewed by the owner**): `settings-latex.html` ("Editor and LaTeX": the placeholder row that `settings-sidepanel.js:27` already has) and `start-latex.html`; `files-manuscript-build.html#unavailable` now offers "Set up LaTeX". The owner's own `settings-tools.html` already lists Tectonic 0.15.0 as the TeX distribution, "TeX Live (full)" and LTeX+ 18.5.1 (lines 168-186), and `welcome.html:189` has a TeX Live line: the drafts must be reconciled with them by the owner (the Tools page figures, the Welcome line, the side panel link).
  - Sample data in the drafts to replace with real values: every size, version and path. Contrast miss left: `.pdf-empty p` is 5.23:1 in light (`files-manuscript-build.css`).
- [x] M1 One citation key per source Done 2026-12-07 (5979c29): `citation-keys.ts`, keys kept in `.workbench/citation-keys.json`, `citeKey` on `library.sources` rows. (import key, else derived and unique), given by the server and inserted by the completion.
- [x] M2 (5979c29; a hand build with this machine's `pdflatex` and `bibtex` resolved the citations; unresolved keys are returned and not yet shown) The build writes the generated `refs.bib` beside the manuscript from the `\cite` keys, across the project's libraries; never over a file it did not generate; unresolved keys named.
- [x] M3 A real build of a paper with citations on this machine, then by the UI. Done 2026-12-07 with the TeX Live 2026 of this machine (`pdflatex`, `bibtex`; no Tectonic here): `manuscript-latex.test.ts` 7 of 7, rerun by the orchestrator; the PDF text reads "As shown by [1]." and "[1] Ada Lovelace. Adaptive mesh refinement for wave propagation. Journal of Meshes, 2019."; the UI test presses Build with the real tools and sees "Last build: pdflatex" and the PDF page, both themes.
  - Server half of M0 done with it: `manuscript.toolchain` (`latex-environment.ts`) reports what is installed; the build takes `latexmk`, else Tectonic, else a plain engine with BibTeX or Biber and up to five passes; `% !TEX program =` chooses the engine. BibTeX runs in the hidden build folder with `BIBINPUTS` and `BSTINPUTS` set to the manuscript's folder.
  - Not verified, no such tool here: `latexmk`, Tectonic, Biber, MiKTeX. To compare with LaTeX Workshop's recipes (MIT), the owner's reference.
  - Also done: BibTeX entries carry journal, volume, pages, publisher; the source filter matches a citation key; M7.
  - Flaky: `a second build refused while one runs` in `workbench-app/test/manuscript-build.test.ts` (5 ms retries) failed in some runs.
- M4a-M4c done 2026-12-07 (see the commit "the preprocessor resolves kq macros"). Real builds with `pdflatex` and `xelatex`, rerun by the orchestrator (`manuscript-kq-latex.test.ts`, `kq-preprocess.test.ts`): a kept PNG, JPEG and PDF figure appear in the PDF with the caption; unknown, missing, drifted and SVG give `?? R-…: reason` in the PDF, a `Package kq Warning` and an entry in `unresolvedReferences`; the manuscript folder builds without the application when `kq-generated/` travels with it.
  - ADR-0068 to correct from the build: the TeX of decision 11 was changed to work (`\ifcsname` with `\detokenize`, robust commands, the `@` catcode saved and restored); graphicx not loaded gives a mark in the PDF and log only; the preprocessor's notes travel in `bibliographyNotes`; `unresolvedReferences` carries file and line; references are read by id from `notes/*.md` (`reference-index.ts`), there being no store by id (to move with the notes in phase L).
  - Not built: showing unresolved references or citations in the Build panel (no mockup); the Insert menu and completion of `kq` macros; the `generated` tag. `\kqtable`, `\kqvalue`, `\kqcite` print "not available in this version".
  - Tests for M4b and M4c were written after the code, not before. Not run: `latexmk`, Tectonic, `lualatex`.
- M4d-M4f done 2026-12-08. Full server suite rerun by the orchestrator: 789 pass, 0 fail, 7 skipped. One manuscript using all five macros builds clean with `pdflatex`, `xelatex` and Tectonic. Tests were seen failing before the code in each unit.
  - Chosen where ADR-0068 is silent, to confirm or change: a table over 40 rows or 12 columns is refused, not shortened (the record says a line saying rows were left out); the value comes from the ledger each library keeps, first library on the path that has the entity admitted; "not admitted" and "unknown" share one reason; an empty passage note prints `[1]`, not `[1, ]`.
  - Side effect to decide: resolving a value runs the ledger's `reindex()`, so a manuscript build writes under `ledger/index`.
  - Gaps closed 2026-12-08 (ae2d45f; server suite rerun by the orchestrator, 801 pass, 0 fail, 9 skipped): a manuscript naming `refs.bib` and citing nothing builds (a marker-only file; BibTeX's "no \\citation commands" exit accepted); under pdflatex a character the installed LaTeX cannot print becomes a box with its code point in generated text and is reported with the remedy (the rule is a probe run of the installed `pdflatex`; it knows nothing of the person's preamble); reading ledger values writes nothing (`FileLedger` read-only mode); natbib with `plainnat` proven by a real build.
  - Still not proven: biblatex and Biber (not installed here; tests written and skipped). Under XeLaTeX and Tectonic a character the default font lacks prints blank with only a log warning.
  - SVG figures done 2026-12-08: converted to PNG at 300 ppi by `sharp` (Apache-2.0; libvips and librsvg LGPL-3.0) in a child process, 30 s and 40 million pixels at most; nothing external is fetched or read (observed with a local server); an SVG with no size is refused. Raster only: the workspace has nothing that writes a vector PDF. The notebook keeps PNG first and SVG only when an output has no PNG (`notebook-notes.ts:81-119`), so this is the rare case; `sn-curve.svg` is only a name in the mockups.
  - Not verified: the child process (`ELECTRON_RUN_AS_NODE`) inside the packaged application; fonts of `<text>` on a machine without them.
  - Draft mockups 2026-12-08 (**not reviewed by the owner**): `files-manuscript-build.html#built-unresolved` and `files-manuscript-references.html` (Insert, pickers, completion, first use, hover). To build: the Build panel list, then the pickers (each needs a server method that lists references, values, passages; `unresolvedCitations` needs file and line). The picker draft still says SVG cannot be included.
- UI half of M0, detection part, done 2026-12-08 (4e46971): Settings > Editor and LaTeX follows the draft `settings-latex.html` for found, none and steps with the real report of `manuscript.toolchain`; the engine for builds is stored per project (`manuscript.engine`) and the build uses it after the request and the magic comment; the Build panel's unavailable state has the "Set up LaTeX" link. Parity `settings latex` 6 of 6 and `files manuscript` 20 of 20, both themes; screenshots of found (light) and none (dark) looked at by the orchestrator.
  - Tectonic fetch done 2026-12-08: `tectonic-tool.ts`, release 0.17.0 pinned with size and sha256 per platform (MIT, read in its LICENSE); consent required; only the one executable unpacked; kept in `<app data>/tools/tectonic/` with its cache (`TECTONIC_CACHE_DIR`); an environment found on the computer wins over it. Settings draws confirm, fetching, failed, offline, managed; parity `settings latex` 16 of 16.
  - Real run on this machine (linux x64): the fetch through the product code; three builds (plain, with `\cite`, with `\kqfigure`), rerun by the orchestrator, 5 of 5. First build 94 s with a cold cache, then about 4 s; cache 42 MB; Tectonic contacts `relay.fullyjustified.net` and `data1b.fullyjustified.net`, and later builds also did.
  - Not verified: macOS, Windows, arm64 (a macOS archive with an extra `._tectonic` entry would be refused). No UI removes the managed Tectonic once an installed environment is found. A stored engine other than XeTeX is ignored silently under Tectonic. The confirmation names `github.com` only, not the hosts of the packages.
  - Still drawn unavailable: Set up TinyTeX, Set up LTeX+. Not drawn: the draft's download and disk sizes (nothing measures them) and the grammar section's installed state. Not in the app: confirm, fetching, failed, offline, managed. **Next: the Tectonic fetch.**
  - Baselines renewed as drift: twelve `settings-*.aria.yml` (the "Editor and LaTeX" row is a link now). `manuscript.contract.spec.ts` now allows `reader.open` and its `not_found` refusal, by which the pane learns there is no PDF beside the `.tex` (red since 406760f).
- [x] M4a The macro grammar and the scanner as one module in `@kinquiria/formats`, used by the build's scan, the editor's completion and pills (ADR-0068 d.3, d.10). Replaces the two `\cite` grammars (`citations-scan.ts`, `viewers/manuscript/citations.ts`); no visible change.
- [x] M4b The definitions file `kq-generated/references.tex` and the unresolved-reference behaviour: marker rule, removal, `unresolvedReferences` in the build result and its lines in the Build panel (ADR-0068 d.4, d.6). Needs M4a and a mockup page for the lists.
- [x] M4c Figures from kept notebook artifacts, end to end: `\kqfigure{R-…}`, the copy with its sidecar, the mark when the kept file changed (ADR-0068 d.5; the owner's example). Needs M4b and the mockup of the Figure picker and preview.
- [x] M4d Tables: a generated `tabular` from the kept CSV (ADR-0068 d.5). Needs M4c and the mockup of the Table picker.
- [x] M4e Values from the ledger: `\kqvalue{<entity>/<field>}` (ADR-0068 d.5). Needs the server to read a ledger, the writing rules extracted to one function, and the owner's answer on the prefix and `\gsval` (ADR-0068, open question 2); the Value picker has no mockup.
- [x] M4f Source passages with locators: `\kqcite[note]{R-…}` to `\cite[p.~N]{key}` (ADR-0068 d.5). Needs M4a and the keys of M1; the reference picker has no mockup.
- **Insert as a context-menu submenu only (owner decision 2026-12-08), built on branch `phase-m0` (540eafd), not merged:** the Insert button is gone; Monaco's context menu has "Insert" after "Toggle comment" with the five items of `context-menus.html` (Citation and Reference to a label drawn disabled; Value, Figure, Table open their pickers). No passages item: completion of `\kqcite{` lists passages, and the passage picker is unreachable (its code stays). The agent draft `files-manuscript-references.html` was edited to match. Evidence 2026-12-08: parity of every `files manuscript` screen and of the eight draft states `files manuscript references`, both themes; `manuscript-references.spec.ts` 12 of 12 per theme when run alone (including the real `pdflatex` run); the three together 95 of 97 in one run with all workers (one completion test, a different one each time, times out cold under that load). Two causes found on the way: (1) the proposals dock read its list only when the file's revision moved, so a proposal made by the agent while the file was open never appeared; it now reads again on `files.changed` (a product fix); (2) hours-old fake `latexmk` processes of earlier test runs, still spinning in `/tmp`, starved every run (killed; a test that leaves them behind is still to be found). **Differences still visible, not hidden:** the menu is Monaco's own, not the mockup's `.menu` (it lacks Show claim, Select all, Format, Link to claim, Find evidence; it adds Change All Occurrences); no side-by-side screenshot of the open submenu against `context-menus.html` was taken. Not built: the hover tooltip and value pill.
- [x] M5 (done 2026-12-08: the Build panel's sentence names `refs.bib` and `kq-generated/`; unresolved citations, references and notes are listed, with file and line; parity `files manuscript` 22 of 22; screenshots of built-unresolved looked at in both themes. The owner's `files-manuscript.html:322` still has the old sentence. A build with notes only shows the Notes group in the built state: the draft has no such state yet.) Until M4: the Build panel's line about what the build writes is true.
- [x] M6 The `generated` tag on generated files in the tree: `files.tree` marks `generated: true` for anything under `kq-generated/` and for a `.bib`/`.tex` whose first line is the application mark; the tree draws the mockup's `tag` (done 2026-12-08; server test added, parity `files manuscript` 22 of 22; not looked at in a screenshot because no parity fixture has a generated file).
- [x] M7 An idle PDF pane opens the PDF that already sits beside the `.tex`.

## Phase L — One hidden folder (ADR-0067; owner, 2026-12-07)

Before Phase 5, so the owner's project is migrated once. Units and their file sets are fixed from the implementation map (see Log).

- [ ] L1 One module owns the layout: `.kinquiria/` and every path inside it; `.workbench/` renamed; defaults for ledger, library, notes, proposals, output records.
- [ ] L2 A project is a folder with `.kinquiria/project.yaml`: detection, creation (empty folder plus `.kinquiria/`), recent projects, `pnpm ui`.
- [ ] L3 Notes inside: every reader and writer; note paths in maps.
- [ ] L4 Notebooks, manuscripts, maps and data found by type anywhere; `locations` only as defaults for new things.
- [ ] L5 Files tree and file methods refuse `.kinquiria/`; agent file tools do not list it.
- [ ] L6 Migration on open: detect, show, confirm, move, rewrite paths, record; untouched when it cannot finish. Needs a mockup page for the confirmation.
- [ ] L7 Notes listed, read and edited in the application (T4.5 with editing), from `map.html`.
- [ ] L8 Migrate a copy of `p1`; then the real one with the owner.

## Phase 5 — The journey on the owner's project

- [ ] T5.1 Import the owner's `referencias.bib` and PDF folder into a copy of `p1`; record counts, refusals and time.
- [ ] T5.2 Walk steps 1–9 of ADR-0066 on the packaged app, by Playwright first, then by the owner. Each defect: fix if it stops a step, loses data or gives a wrong result; otherwise an issue `post-v1`.

## Phase 6 — Close

- [ ] T6.1 Licences of shipped dependencies listed (Jspreadsheet CE, Monaco, pdf.js, liteparse, franc-min, transformers); a short ADR line for the ones with no record.
- [ ] T6.2 Dependabot alerts (#217).
- [ ] T6.3 ADR housekeeping (ADR-0066 s.11): statuses, index, ADR-0013 to Accepted with its superseded points marked.
- [ ] T6.4 README: install and first steps. CHANGELOG `0.1.0`. Tag.

## Parallel, not blocking

- Owner session for #58 and #60.

## Log

- 2026-12-07: review done, ADR-0066 and this file written, lint fixed.
- 2026-12-07: owner decided ADR-0067 for the first version (everything of the application under `.kinquiria/`, notes and `project.yaml` included, free structure for the rest). Phase L added.
- 2026-12-07: usage review; the owner added T4.5, T4.6, T4.7 to the first version. Left for after: ask about chosen sources, empty states with a next step, the tasks list, a standalone `.bib` export, a shortcuts list.
- 2026-12-07: code check of the unknowns. Three items the ADR digests reported as not built are built (T3.2, T3.3, T3.4) and so is T4.4; the ADR notes were stale. Really open in Phase 3: T3.1 and T3.5. Manuscript build confirmed absent (`manuscript.ts:232-243` starts no process). Poppler confirmed in `pdf.ts:285-306,325,335,428,437`, with a pdf.js path already used by `evidence.ts` and `acquire-tools.ts`.
- 2026-12-07: T2.2 done (31d7397). T2.1 started: the existing Electron specs give 2 of 3 passing in `electron.spec.ts` and 3 of 3 failing in `electron-startup.spec.ts` (the startup dialog stays open after choosing a folder; with L2). The `Cannot load "@napi-rs/canvas"` warning comes from `pdfjs-dist/legacy` loaded in Node (it also prints in the harness tests).
- 2026-12-07: full UI suite after T4.1 (61ff22d), both themes, 1.1 h with two workers also running: 1,423 passed, 30 failed, 21 skipped. 27 failures are the known ones (mockup defects 13, `electron-startup` 6, `map.spec` 4, `parity map` 2, `startup-parity` 2). The other 3 failed in one theme only (`files.spec:163`, `files-text.spec:38`, `start.spec:10`) and passed 6 of 6 when run alone: load, not the change. The shared `.notice.is-error` rule broke no screen.
