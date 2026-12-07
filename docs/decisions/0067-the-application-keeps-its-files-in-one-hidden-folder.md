# ADR-0067 — The application keeps its files in one hidden folder, and the rest of the project is the person's

**Date:** 2026-12-07
**Status:** Accepted (decided by the owner on 2026-12-07, for the first version)
**Supersedes:** ADR-0025 decision 1 (where `project.yaml` is) and decision 3 (what `locations` mean), on the points named below
**Related:** [ADR-0025](0025-project-descriptor.md), [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md), [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md), [ADR-0066](0066-first-version-scope.md), issue #218, [task file](../../odd/tasks/v1-close.md)

## Context

A project folder mixed two things. The person's work (`manuscript/`, `analysis/`, `data/`, `maps/`) sat beside the application's records: `project.yaml`, `ledger/`, `library/` with PDFs stored by content hash, `notes/`, `proposals/`, the legacy `vocabulary/` and `libraries.json`, and a hidden `.workbench/` with sessions, saved searches, indexes and settings. The Files view hid only names that begin with a dot. A person looking at the folder, in the app or in a file manager, saw how the application is built, and the application decided the names of the person's folders.

The owner's rule: a person does not need to know how the project is built. What they create, edit, import or generate by their own action is theirs and visible; everything the application keeps to operate goes in one place, out of sight.

## Decision

1. **One hidden folder.** Every file the application keeps for a project lives under `.kinquiria/` at the project root. `.workbench/` is renamed to it. Inside: `project.yaml`, `ledger/`, `library/` (the default library), `notes/`, `proposals/`, the records of kept outputs, and what `.workbench/` held (sessions, saved searches, indexes, selection, keywords, the import inbox, settings, permissions, the environment pointer). The legacy `vocabulary/` and root `libraries.json` move there too.
2. **A project is a folder that has `.kinquiria/project.yaml`.** ADR-0025 d.1 is superseded on the place of the file, not on its role: it is still the one source for where things are. A person changes it through the application.
3. **The rule is what the person opens, not the file format.** A file the person opens as a document stays outside: `.tex`, `.ipynb`, `.csv`, `.canvas`, images, a built PDF, a kept figure. A record the application writes and reads goes inside, whatever its format.
4. **Notes are records and go inside** (`.kinquiria/notes/`). By ADR-0063 a note is a reference with an anchor. Because the Files view no longer shows them, the first version must let a person list, read and edit notes in the application (ADR-0066 task T4.5 grows to include editing).
5. **The person chooses the structure.** The application finds notebooks, manuscripts, maps and data by file type anywhere in the project. `locations` in `project.yaml` (ADR-0025 d.3) are only where a new thing is created when the person does not say where. A new project is an empty folder with `.kinquiria/`; the application makes no other folder until something is created.
6. **A kept output is a file the person owns, and its record is the application's.** The figure or table stays outside, where it is kept today by default; its sidecar record moves inside and finds the file by content hash and path.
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
- **Rejected because:** the owner wants the project root to hold only the person's work.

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

The project root shows only the person's work. Copying the folder still carries everything. The Files view needs no list of what to hide. Done before the first release, only the owner's projects need migrating.

### Negative

- Tools that skip hidden folders when copying or synchronising lose the library, the ledger and the notes without saying so. The application should say this where a person exports or shares a project.
- Notes no longer open comfortably in another editor, and the note paths in maps are no longer plain `notes/…` paths another tool understands.
- `project.yaml` is no longer a file a person edits by hand in passing.
- PDFs are still stored by hash; a person who wants their papers as named files has no folder for it. Not decided here.
- The change crosses every package and many test fixtures.

### Neutral

Record identities do not change: ledger and library records are addressed by id and hash. `experiments/` holds frozen records in the old layout and is not edited; the command-line tools keep accepting an explicit root.

## Compliance

**Implementation:** none yet. Units and evidence in [odd/tasks/v1-close.md](../../odd/tasks/v1-close.md), phase L.
