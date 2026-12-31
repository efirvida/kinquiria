# Files on disk

Kinquiria stores everything as files on the person's computer. There are three places: the project folder,
the libraries, and the application's own two folders.

## A project

A project is a folder that contains `.kinquiria/project.yaml` (ADR-0067). Everything else in the folder
belongs to the person and may be organised in any way.

All names inside the project come from one module, `packages/core/src/layout.ts`. The table below is its
`ADOPTED_LAYOUT`. Code asks for an entry by key:

```ts
import { layoutPath, layoutRelative } from "@kinquiria/core";

layoutPath(projectDir, "notes");            // absolute: <project>/.kinquiria/notes
layoutRelative("proposals", "decisions");   // project-relative: .kinquiria/proposals/decisions
```

### The application's folder, `.kinquiria/`

| Key in `layout.ts` | Path | What it holds |
| --- | --- | --- |
| `projectFile` | `.kinquiria/project.yaml` | The descriptor: title, libraries, where things are, viewer associations (ADR-0025). Schema: `packages/harness/schemas/project.schema.json`. |
| `ledger` | `.kinquiria/ledger/` | The research record: claims, evidence links, checks, runs. See [the ledger](#a-ledger). |
| `defaultLibrary` | `.kinquiria/library/` | The project's own library. See [a library](#a-library). |
| `notes` | `.kinquiria/notes/` | Notes and references, one Markdown file each, with the reference in the front matter (ADR-0063). |
| `proposals` | `.kinquiria/proposals/` | Changes the agent proposed (`proposals/*.json`) and what the person decided (`decisions/*.json`). |
| `comments` | `.kinquiria/comments/` | Comments on manuscripts, one file per conversation. |
| `history` | `.kinquiria/history/` | Versions of the project's texts (ADR-0086). |
| `submission` | `.kinquiria/submission/` | The check before submitting: journal rules, checklists, results. |
| `vocabulary` | `.kinquiria/vocabulary/` | Keyword records of the project. |
| `libraryRegistry` | `.kinquiria/libraries.json` | The project's own registry of libraries, when it has one. |
| `librarySelection` | `.kinquiria/libraries-selection.json` | The library selection of a project made before `project.yaml` held it. Read, not written. |
| `discover` | `.kinquiria/discover/` | Saved searches, their runs and results, and what the providers said of citations. |
| `keywords` | `.kinquiria/keywords/` | The project's keywords. |
| `selection` | `.kinquiria/selection/` | What the project selected from the libraries' vocabulary (an append-only log). |
| `retrieval` | `.kinquiria/retrieval/` | Derived retrieval index. Can be deleted. |
| `imports` | `.kinquiria/imports/` | Documents waiting to be reviewed before they enter a library. |
| `sessions` | `.kinquiria/sessions/` | Conversations with the agent. |
| `reviews` | `.kinquiria/reviews/` | Panel reviews of important results, one folder each (ADR-0079). |
| `sentCopies` | `.kinquiria/sent-copies/` | A record of each copy of a manuscript sent for review. |
| `reviewCopy` | `.kinquiria/review-copy.json` | Present when the project is itself a copy received for review. |
| `build` | `.kinquiria/build/` | Output of LaTeX builds. Can be deleted. |
| `settings` | `.kinquiria/settings.json` | Settings of this project. |
| `notebookPermissions` | `.kinquiria/notebook-permissions.json` | What the person allowed the agent to do without asking (ADR-0052). |
| `scriptRuns` | `.kinquiria/script-runs.jsonl` | One line per run of a script (ADR-0073). |
| `renames` | `.kinquiria/renames.jsonl` | One line per change of a name: what was written down of a file with its old name is followed to the new one. |
| `endedWork` | `.kinquiria/ended-work.json` | What ended lately (a task, a session of the agent, a review), for *For you*. |
| `scriptSettings` | `.kinquiria/scripts.json` | Arguments and working folder kept for each script. |
| `environment` | `.kinquiria/environment.json` | Which Python environment the project uses. |
| `environmentCopy` | `.kinquiria/environment/` | `pixi.toml` and `pixi.lock` of that environment: with them another computer makes the same one. |
| `packageProposals` | `.kinquiria/package-proposals.jsonl` | The packages the agent suggested for an environment and what the person decided, one event for each line |
| `citationKeys` | `.kinquiria/citation-keys.json` | The citation key of each reference in this project. |
| `projectIndex` | `.kinquiria/project-index.sqlite` | Derived index of the project's keywords. Can be deleted. |
| `keptOutputs` | `.kinquiria/kept-outputs/files/` | The kept figures and tables. They open to be read; a person changes a copy ("Save a copy"). |
| `keptOutputRecords` | `.kinquiria/kept-outputs/` | The record of each kept figure or table: which notebook and cell made it. |

The file methods of the server and the agent's file tools refuse any path inside `.kinquiria/`
(`isInsideApplicationFolder`), except to read a kept file (`isKeptFile`). The folder is not shown in the Files tree.

### The person's folders

These are only defaults for new things (`defaultLocations()` in `layout.ts`); notebooks, manuscripts and
maps are found by file type anywhere in the project.

| Folder | Default for |
| --- | --- |
| `analysis/` | Notebooks and scripts |
| `data/` | Data files |
| `manuscript/` | The manuscript sources |
| `maps/` | Maps (JSON Canvas, `.canvas`) |

### Projects made by an earlier version

Before ADR-0067 the same entries were at the project root and under `.workbench/` (`LEGACY_LAYOUT`).
A project that still has its kept files in `artifacts/`, where they were until 2026-12-26, is one of them.
`projectState(root)` in `packages/core/src/project-state.ts` answers `project`, `legacy` or `none`. A
`legacy` folder is never written to: the application offers a migration, which keeps a journal and a backup
under `.kinquiria/migration/` and can be resumed or undone
(`packages/harness/src/project-migration.ts`).

## A ledger

A ledger root (`.kinquiria/ledger/` in a project) is written only by `FileLedger`
(`packages/ledger/src/engine.ts`).

| Path | What it holds |
| --- | --- |
| `<kind>/<ID>.json` (`claims/`, `sources/`, ...) | The current content of each entity. Readable; this is the authority. |
| `ledger/events.jsonl` | The history: one event per line, append-only. |
| `ledger/revisions/<aa>/<hash>.json` | The exact bytes of every admitted revision, by content hash. |
| `ledger/journal/<tx>.<phase>.json` | The phases of each transaction (prepare, commit, abort). |
| `ledger/staging/<tx>/`, `ledger/snapshots/<tx>/` | Bytes staged for a write, and the bytes they replace, kept for recovery. |
| `ledger/index/` | A derived index. Never an authority; rebuilt by `reindex()`. |
| `ledger/writer.lock` | Present while a process is writing. A second writer is refused. |
| `ledger/quarantine/` | A damaged tail of the event log, moved aside by recovery. |

Do not edit `ledger/` by hand. Editing an entity file is detected as drift by `check()` and reported; it is
neither accepted nor overwritten.

## A library

A library is a folder with a manifest and records (`packages/library/src/`). Libraries the person makes live
in the data folder under `libraries/`; each project also has its own at `.kinquiria/library/`.

| Path | What it holds |
| --- | --- |
| `library.json` | The manifest: id and name of the library. |
| `library/sources/` | One JSON record per reference. |
| `library/versions/`, `library/assets/` | The versions of a work (preprint, published) and the files attached to each. |
| `library/blobs/<aa>/<sha256>` | The attached files themselves (PDFs, extracted text), stored once by content hash. |
| `library/imports/`, `library/pending/` | What was imported and from where; entries whose identity is ambiguous and wait for a person. |
| `library/identity/`, `library/source-edits/` | Merges, splits and edits of references, as records that can be undone. |
| `library/authors/`, `library/authorships/`, `library/author-aliases/`, `library/author-decisions/` | Authors and the decisions about who is who. |
| `library/keywords/`, `library/concepts/`, `library/taxonomies/`, `library/descriptors/` | The vocabulary: keywords, concepts that join them, themes, and what each reference is tagged with. |
| `library/mentions/`, `library/edges/` | References found inside a paper, and the citation graph. |
| `library/acquisitions/`, `library/enrichments/`, `library/citation-counts/`, `library/doi-matches/` | Attempts to get a full text and what the databases said. |
| `library/retraction-checks/`, `library/retraction-decisions/`, `library/exclusions/` | Retraction look-ups and what the person decided; excluded documents. |

The records are plain JSON files; decisions (a merge, an edit, an exclusion) are records of their own, so
they can be listed and undone. Indexes built from the records (SQLite) are derived and can be deleted.

## The application's own folders

Resolved by `packages/harness/src/app-folders.ts`.

### Configuration

`~/.config/kinquiria` on Linux (`$XDG_CONFIG_HOME` is honoured), `~/Library/Application Support/kinquiria`
on macOS, `%APPDATA%\kinquiria` on Windows. Deleting it resets the application and loses no work.

| Path | What it holds |
| --- | --- |
| `settings.json` | The person's settings for all projects. |
| `providers.json` | The model providers that are connected (no secrets). |
| `secrets/credentials.json` | Keys of literature providers. Directory mode 700, file 600; refused otherwise. |
| `pi/` | The agent runtime's own folder: its settings and installed plugins. |
| other files | Electron's own state (window, cache). |

### Data

`~/.kinquiria`. It belongs to the person and is shared by every project.

| Path | What it holds |
| --- | --- |
| `libraries/` | The person's libraries, one folder each. |
| `libraries.json` | The registry: library ids and where they are. |
| `projects.json` | The recent projects. |
| `environments/` | Python environments made with pixi. |
| `models/embeddings/` | The embedding model for search by meaning, when installed. |
| `tools/tectonic/`, `tools/ltex-plus/`, `tools/pixi/` | Programs the application downloaded at the person's request. |
| `downloads/packages/` | A cache of downloaded packages. |
| `cache/pdf/` | Derived data of PDFs. Can be deleted. |
| `usage/` | The local record of how much the models were used. |

### Moving them

| Variable | Effect |
| --- | --- |
| `KINQUIRIA_HOME` | One folder for both configuration and data. Used by tests and for an isolated run. |
| `KINQUIRIA_CONFIG_HOME`, `KINQUIRIA_DATA_HOME` | Each folder separately. |
| `KINQUIRIA_CREDENTIALS` | The credentials file. |

See [Environment variables](environment-variables.md).
