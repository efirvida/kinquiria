# ADR-0067 — The application keeps its files in one hidden folder, and the rest of the project is the person's

**Date:** 2026-12-07
**Status:** Accepted (decided by the maintainer on 2026-12-07, for the first version)
**Supersedes:** ADR-0025 decision 1 (where `project.yaml` is) and decision 3 (what `locations` mean), on the points named below
**Related:** [ADR-0025](0025-project-descriptor.md), [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md), [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md), [ADR-0066](0066-first-version-scope.md), issue #218

## Context

A project folder mixed two things. The person's work (`manuscript/`, `analysis/`, `data/`, `maps/`) sat beside the application's records: `project.yaml`, `ledger/`, `library/` with PDFs stored by content hash, `notes/`, `proposals/`, the legacy `vocabulary/` and `libraries.json`, and a hidden `.workbench/` with sessions, saved searches, indexes and settings. The Files view hid only names that begin with a dot. A person looking at the folder, in the app or in a file manager, saw how the application is built, and the application decided the names of the person's folders.

The maintainer's rule: a person does not need to know how the project is built. What they create, edit, import or generate by their own action is theirs and visible; everything the application keeps to operate goes in one place, out of sight.

## Decision

1. **One hidden folder.** Every file the application keeps for a project lives under `.kinquiria/` at the project root. `.workbench/` is renamed to it. Inside: `project.yaml`, `ledger/`, `library/` (the default library), `notes/`, `proposals/`, the records of kept outputs, and what `.workbench/` held (sessions, saved searches, indexes, selection, keywords, the import inbox, settings, permissions, the environment pointer). The legacy `vocabulary/` and root `libraries.json` move there too.
2. **A project is a folder that has `.kinquiria/project.yaml`.** ADR-0025 d.1 is superseded on the place of the file, not on its role: it is still the one source for where things are. A person changes it through the application.
3. **The rule is what the person opens, not the file format.** A file the person opens as a document stays outside: `.tex`, `.ipynb`, `.csv`, `.canvas`, images, a built PDF, a kept figure. A record the application writes and reads goes inside, whatever its format.
4. **Notes are records and go inside** (`.kinquiria/notes/`). By ADR-0063 a note is a reference with an anchor. Because the Files view no longer shows them, the first version must let a person list, read and edit notes in the application (the first version of ADR-0066 grows to include editing).
5. **The person chooses the structure.** The application finds notebooks, manuscripts, maps and data by file type anywhere in the project. `locations` in `project.yaml` (ADR-0025 d.3) are only where a new thing is created when the person does not say where. A new project is an empty folder with `.kinquiria/`; the application makes no other folder until something is created.
6. **A kept output is a file the person owns, and its record is the application's.** (Changed on 2026-12-26: both are the application's; see the amendment at the end.) The figure or table stays outside, where it is kept today by default; its sidecar record moves inside and finds the file by content hash and path.
7. **Files and tools.** The Files tree never shows `.kinquiria/`. The file methods of ADR-0060 refuse to write, create, rename or delete inside it. The agent's file tools do not list or search it as files; notes, the library and the ledger are reached through their own tools.
8. **Existing projects are migrated once, when opened.** The application detects the old layout (a root `project.yaml`, or `.workbench/`), shows what will move, and after the person confirms moves the folders, rewrites the paths in `project.yaml` and the note paths inside maps, and records the migration. Folders the person owns are not renamed: an existing `analysis/` or `artifacts/` stays as it is. A project that cannot be migrated completely is left untouched and says why.
9. **Named libraries elsewhere are not touched** (ADR-0009). Only the default library inside the project moves.

## Options considered

### Option A — Keep the layout and only hide the machinery in the Files view

- **Pros:** no migration; small.
- **Cons:** a file manager still shows everything; the application still names the person's folders.
- **Rejected because:** it solves the view and not the folder.

### Option B — Hidden folder for machinery, notes and `project.yaml` visible

- **Pros:** notes open in any editor; smaller migration; `project.yaml` editable by hand.
- **Cons:** two kinds of application files remain visible; the person must know not to rename `notes/`.
- **Rejected because:** the maintainer wants the project root to hold only the person's work.

### Option C — Everything of the application under `.kinquiria/` (selected)

- **Pros:** the root is the person's; one place to back up or exclude; the application stops deciding folder names.
- **Cons:** see Negative.
- **Rejected because:** not rejected.

### Option D — Keep the application's files outside the project, in the app data folder

- **Pros:** the project folder is untouched.
- **Cons:** copying the folder no longer copies the library, the ledger or the notes; breaks the portable record (ADR-0002).
- **Rejected because:** portability of the record is a design commitment.

## Consequences

### Positive

The project root shows only the person's work. Copying the folder still carries everything. The Files view needs no list of what to hide. Done before the first release, only the maintainer's projects need migrating.

### Negative

- Tools that skip hidden folders when copying or synchronising lose the library, the ledger and the notes without saying so. The application should say this where a person exports or shares a project.
- Notes no longer open comfortably in another editor, and the note paths in maps are no longer plain `notes/…` paths another tool understands.
- `project.yaml` is no longer a file a person edits by hand in passing.
- PDFs are still stored by hash; a person who wants their papers as named files has no folder for it. Not decided here.
- The change crosses every package and many test fixtures.

### Neutral

Record identities do not change: ledger and library records are addressed by id and hash. Records made before this decision keep the old layout and are not edited; the command-line tools keep accepting an explicit root.

## Compliance

**Implementation:** units L1–L7, below, are built. L8, moving the maintainer's own project, is not done.

- **L1, one module owns the layout (d.1, d.5, d.6).** `packages/core/src/layout.ts`: the two tables (`LEGACY_LAYOUT`, `ADOPTED_LAYOUT`), `layoutRelative`, `layoutPath`, `defaultLocations`, `isInsideApplicationFolder`. No other file names a path inside the application's folder. (L6: the layout answers from `ADOPTED_LAYOUT` alone; `LEGACY_LAYOUT` is read only by `projectState` and the migration.)
- **L2, a project is a folder with `.kinquiria/project.yaml` (d.2, d.3).** `layout.ts` `packages/core/src/project-state.ts` (`projectState`), `packages/workbench-app/src/main/project-lifecycle.ts`. Opening an old-layout folder answers `needs_migration` and writes nothing (migration is L6).
- **L3, notes inside `.kinquiria/notes/` (d.4).** `"notes"` in `ADOPTED_ENTRIES`; every reader and writer asks the layout; `packages/workbench-server/src/notes-list.ts` (`notes.list`); the watcher keeps only the notes of the hidden folder (`packages/workbench-server/src/files.ts`, `isNote`).
- **L4, notebooks, manuscripts and maps found by type (d.5).** `packages/workbench-server/src/project-scan.ts`, used by `manuscript.ts`, `map.ts`, `notebook.ts`; `locations` are only defaults for new things.
- **L5, the application's folder is not a folder of files (d.7).**
  - *One rule, one refusal.* `packages/workbench-server/src/application-folder.ts`: `refuseApplicationFolder` answers every refusal with the code `application_folder` and the text "This folder belongs to the application and is not edited as a file". The question is `isInsideApplicationFolder` (`packages/core/src/layout.ts`), which reads the path as the file system does (`.`, `..`, doubled and backslash separators, case-insensitive name, the folder itself).
  - *Where it is asked.* `files.ts` `confine` (`files.tree` on the folder, `files.read`) and `documents.ts` `confine` (`files.read2`, `files.write`, `files.create`, `files.mkdir`, `files.rename` source and destination, `files.delete`): once, on the path as written and before the file system is looked at, then `workspacePath` confines it and refuses a symlink anywhere on it. `files.tree` also drops the folder from a listing with `includeHidden`. The project descriptor keeps its own method (`project.viewers.set`); the application's writers (notes, ledger, library, settings, descriptor) do not go through these methods.
  - *Notes are read by their own method.* `notes.read` (`notes-list.ts`, `notes-tags-methods.ts`): one Markdown file directly in the notes folder, by a path `notes.list` gave; the Maps and notes view reads through it (`useNotes.ts`), because `files.read` now refuses the folder.
  - *The agent's file tools.* They are Pi's own (`read`, `write`, `edit`, `grep`, `find`, `ls`), so the rule is the extension hooks around them: `packages/harness/src/application-folder-guard.ts` and `packages/harness/extensions/application-folder.js` (listed in `pi.extensions`). A call whose path names the folder, by spelling or by symlink, is blocked before it runs; a `grep`, `find` or `ls` of the whole project drops the lines that name the folder. `workspace_search`, `workspace_read` and `workspace_neighbors` index notes, proposals, claims and references only and were not changed.
  - *The watcher* is unchanged from L3: only the notes of the hidden folder are announced.
  - Tests: `packages/workbench-server/src/application-folder.test.ts`, `packages/core/src/layout.test.ts`, `packages/harness/src/application-folder-guard.test.ts`, `packages/harness/extensions/application-folder.test.mjs`, `tests/ui/src/application-folder.spec.ts`.
  - *Not covered:* a shell the agent starts (`bash`) can still read the folder; it is not a file tool and is outside this rule.
- **L6, existing projects are migrated once, when opened (d.8).**
  - *One list of what moves.* `packages/harness/src/project-migration.ts` derives every move from the two tables of `layout.ts` (entry by entry, `LEGACY_LAYOUT[entry]` to `ADOPTED_LAYOUT[entry]`); there is no second list. Three cases are not an entry: the records of kept outputs share a folder with the kept files the person owns, so only the `*.artifact.json` files move (`SHARED_FOLDER_FILES`); whatever else sits in `.workbench/` moves under `.kinquiria/`; the `vocabulary-migrated-<time>/` archive of the old vocabulary clean-up moves inside the application folder (the clean-up itself now writes it there). The descriptor moves last. Folders the person owns (`analysis/`, `artifacts/`, `maps/`, anything else) are never renamed; the plan lists them as not touched.
  - *Rewrites.* The descriptor's `locations.*.path` and `libraries[].root` that name a moved folder (comments and layout of the YAML kept); the roots of the project's own library registry (absolute or relative to the registry); the `file` of a map's file nodes that name a moved note (indentation kept); the relative links of every moved note (a figure kept in `artifacts/` is `../artifacts/f.png` from `notes/` and `../../artifacts/f.png` from `.kinquiria/notes/`). A map or note that cannot be read is left as it is and listed.
  - *Safe to stop, safe to repeat.* Before anything moves it writes `.kinquiria/migration/journal.json` (the plan) and `backup/` (every file it will rewrite, as it was). A move is a rename; across file systems a copy that is compared by content before the original is deleted. Each step asks the file system whether it is done, so a second call finishes what an interrupted one began, and a rewrite is computed from its backup, so doing it twice gives the same file. Any failure undoes what was done and removes the journal and the folders it made (`rolledBack`); if the undo cannot run, the journal stays, the folder still reads as an old project (`projectState` answers `legacy` while a journal exists) and the next call continues. A destination that exists, a link where a folder should be, no descriptor, or an unreadable descriptor stops it before the first move (`blocked`). A finished migration leaves `record.json` (time, moves, rewrites) and `backup/`.
  - *The open flow.* `project.open` on an old project still answers `needs_migration` (a typed code, nothing written). The renderer then asks `project.migration { path }`, which answers what would move (grouped, with file counts), what would be rewritten, what is not touched, what could not be read and what blocks it, and shows the confirmation. `project.migrate { path }` migrates and then opens like `project.open`; Cancel is `project.cancel` and changes nothing. `packages/workbench-app/src/main/project-lifecycle.ts`, `src/renderer/views/startup/{controller.ts,Migrate.tsx,StartupDialog.tsx}`.
  - *The screens.* `docs/design/mockups/startup-migrate.html` (+ `.css`), a draft not yet reviewed by the maintainer: the confirmation (`#confirm`, `#resume`, `#warnings`) and the compact cards (`#migrating`, `#failed`, `#blocked`). Startup parity states `migrate`, `migrating`, `migrate-failed`, `migrate-blocked`.
  - Tests: `packages/harness/src/project-migration.test.ts` (14), `packages/workbench-app/test/project-lifecycle.test.ts`, `tests/ui/src/project-migration.spec.ts`, `tests/ui/src/startup-parity.ts`.
  - *Not covered:* a pending proposal that names `notes/…` as its target keeps that path (proposals are immutable records); the library retrieval index, named by a hash of the library root, is rebuilt after the move; the migration runs in the main process in one step, so it shows no count while it runs.
- **L7, notes are listed, read and edited in the application (d.4).**
  - *One service.* `packages/workbench-server/src/notes.ts` (was `notes-list.ts`): `notes.list`, `notes.read`, `notes.write`, `notes.create`. Every note is one `.md` directly in the notes folder, reached by a path `notes.list` gave, confined by `workspacePath` (no symlink), never through the generic file methods (which refuse the folder, d.7). A write is the document service's `commit` (atomic, at the revision that was read, `conflict` with the file's revision). A note that is a reference (ADR-0063) must stay one with the same id; at most 512 KiB.
  - *The view.* "Maps and notes" (`map.html`): the Notes tree with where each note lives and how many places use it, the note pane in Reading with tags and backlinks (maps and notes that link to it), Editing in the app's one text editor, "+" for a map or a note, "Open note" on a map's note node. `map.html` does not draw what follows Editing or "+": the draft `docs/design/mockups/map-notes.html` (+ `.css`) draws it, not reviewed by the maintainer. The app's states are in the parity as `map notes editing`, `conflict`, `new`, `empty`.
  - *Not built when this was written* (Note of 2026-12-30: the view of all the notes, and what is done with a note, were built with ADR-0030 and ADR-0063). Delete and rename of a note (nothing draws them; a rename must also rewrite the `file` of map nodes, d.4's note paths in maps); claims and agent conversations as backlinks, the claim chip's status, the "All notes" view (`notes.html`).
  - Tests: `packages/workbench-server/src/notes.test.ts`, `packages/workbench-app/test/map-notes.test.ts`, `tests/ui/src/map-notes.spec.ts`, `tests/ui/src/parity.spec.ts`.
- **Amendment, 2026-12-24.** The default library of a new project is made when the project is prepared, not at its first import: a project just begun had no library to add to, and Discover and Imports offered none. Where a person says which library something goes to and there is only one that can be written, it is chosen already: the mockups draw several, with none chosen.
- **Amendment, 2026-12-26 (d.6, asked by the maintainer).** A kept figure or table is the application's, not a file the person looks after: what rests on it (a claim, a note, a figure of the text, a number) holds only while its bytes stay as they were, and in `artifacts/` anybody tidying the folder could break it.
- **Amendment, 2026-12-27 (d.6).** A kept figure or table is deleted from the notice over the open file, and only when nothing names it: the claims and drafts, the notes, the manuscripts, the maps, the notebooks, the figures of several panels and the other text files of the project are looked at first. While one does, the application says which, and there is nothing to delete with. Its record goes with it. The agent has no way to delete one.
  - *Where.* `keptOutputs` is `.kinquiria/kept-outputs/files/`; the records stay in `.kinquiria/kept-outputs/`.
  - *Looked at, never changed.* A kept file opens in the viewer of its kind, read only, with "Save a copy", which puts a copy in the folder of the project (`files.copy`). The reach `read` of `project-path.ts` lets `files.read`, `files.read2` and `files.rows` see it; writing, renaming and deleting are refused as in the rest of the folder. The agent's `read` tool opens it; `write`, `edit`, `grep`, `find` and `ls` do not. The watcher follows it.
  - *Projects that have `artifacts/`.* They are offered the same migration (`projectState` answers `legacy` while a file with a record is still there). Only the files with a record move; links in notes and maps are written again; the rest of the folder is the person's. When a text, a notebook or a script of the person names a kept file by its path, a copy stays where it was.
  - *Records that cannot be written again.* A claim or a run made before names `artifacts/<file>`; `keptPlace` (`packages/core/src/kept-files.ts`) says where that file is now.
  - Tests: `project-migration.test.ts`, `application-folder-guard.test.ts`, `documents.test.ts`, `tests/ui/src/kept-files.spec.ts`.
