# Glossary

The words of the product, what they mean, and where they live in the code. Words in *italics* have their own
entry.

## The investigation

| Word | Meaning | In the code |
| --- | --- | --- |
| **Project** | One investigation: a folder on disk that holds `.kinquiria/project.yaml`. | `packages/core/src/layout.ts`, `project-state.ts` |
| **Descriptor** | `project.yaml`: the project's title, its *libraries*, where its things are. | `packages/harness/src/project.ts`, `schemas/project.schema.json` |
| **Application folder** | `.kinquiria/` inside a project: everything the application keeps. Hidden from Files. | `ADOPTED_LAYOUT` |

## Literature

| Word | Meaning | In the code |
| --- | --- | --- |
| **Library** | A named collection of bibliographic records and their full texts. It lives outside any project, or inside one as its default library. A project selects the libraries it uses. | `packages/library/src/libraries.ts` |
| **Source** | The code's word for one bibliographic record of a library: a paper, a book, a thesis. The interface calls it a **reference** in the Library. Its id is qualified by its library. | `SourceRecord`, `packages/library/src/records.ts` |
| **Version**, **asset** | A work can have several versions (preprint, accepted manuscript, published). An asset is one file of a version (the PDF, its extracted text), stored by its hash. | `packages/library/src/versions.ts`, `assets.ts` |
| **Full text** | The PDF or other file of a *source*, attached as an *asset*. | `packages/discovery/src/acquire.ts` |
| **Admission** | The one path by which a record enters a library: normalize, resolve against what is there, admit. An ambiguous match stays **pending** for a person. | `packages/library/src/admission.ts`, `resolve.ts` |
| **Import inbox** | Documents that arrived (a folder of PDFs, a search) and wait for review before admission. | `packages/library/src/import-inbox.ts` |
| **Keyword** | A label on a *source*, as it was written. | `packages/library/src/keywords.ts` |
| **Concept** | Keywords that a person said mean the same thing, joined under a preferred term. Never joined silently. | `packages/library/src/concepts.ts` |
| **Theme**, **taxonomy** | A theme groups *sources* by subject; the taxonomy is the tree of themes of a library. | `packages/library/src/taxonomy.ts` |
| **Vocabulary** | The keywords, concepts and taxonomy of a library together. It belongs to the library; a project selects from it. | ADR-0038 |
| **Provider** | An external database of papers that can be searched (OpenAlex, Crossref, ...). Also, separately, a **model provider**: the service behind the agent. | `packages/discovery/src/providers.ts`; `packages/workbench-server/src/providers.ts` |
| **Connector** | The code that turns a query into one provider's requests. | `packages/discovery/src/connector.ts` |
| **Coverage** | What a search really asked each provider and what came back, including failures. Shown with the results. | `packages/discovery/src/discover.ts` |
| **Retrieval** | Finding passages of the full texts that match a question, by words and optionally by meaning. Retrieval finds; it does not say that a passage supports anything. | `packages/library/src/retrieve.ts`, `retrieval-index.ts` |
| **Systematic review** | A review with a written protocol, screening decisions with their criterion, extracted values and a flow diagram derived from the records. | `packages/harness/src/systematic-store.ts` |
| **Open problem** | Something a *source* says is not known, under a stated scope. | `packages/ledger/src/problems.ts` |
| **Retraction** | A *source* withdrawn by its publisher. A person records it; the *ledger* then lists what rested on it. | `packages/library/src/retractions.ts` |

## Reading and notes

| Word | Meaning | In the code |
| --- | --- | --- |
| **Annotation** | A highlight or a mark on a PDF. It is stored as a *note* whose anchor is the passage. | `packages/library/src/annotations.ts` |
| **Note** | The person's words about something, as a Markdown file. Every note points at what it is about (its *anchor*). | `packages/core/src/reference.ts`, `notes.ts` |
| **Reference** (of the project) | A typed pointer to content, owned by the project: a passage of a source, a figure, a table, a notebook cell, an agent's answer, a file, a link, or nothing but the note's own words. A note *is* a reference with words; it counts as a reference when a manuscript cites it. Not the same as a library record. | `REFERENCE_TYPES`, ADR-0063 |
| **Anchor** | The part of a reference that says what it points at, for example a source and a *locator*. | `SourcePassageAnchor` and the other anchor types in `reference.ts` |
| **Locator** | A structural address into an exact revision of a file: a page and region of a PDF, a row and column of a CSV, a JSON pointer, a character range. It may carry the quoted text, which is evidence and never the address. | `packages/core/src/locator.ts`, ADR-0006 |
| **Tag** | A label on a note: a term of the vocabulary, or a free tag. | `packages/harness/src/note-tags.ts` |
| **Map** | A canvas on which notes, sources, claims and files are placed and joined. A JSON Canvas file (`.canvas`). | `packages/workbench-server/src/json-canvas.ts`, `map.ts` |

## Analysis

| Word | Meaning | In the code |
| --- | --- | --- |
| **Notebook** | A Jupyter notebook (`.ipynb`, nbformat 4). | `packages/workbench-server/src/ipynb.ts`, `notebook.ts` |
| **Script** | A plain code file run from the application, with a console. | `packages/workbench-server/src/scripts.ts` |
| **Kernel** | The Python process that runs the cells of one notebook. | `packages/workbench-server/src/kernel.ts`, `kernel_worker.py` |
| **Environment** | A Python environment with chosen packages, made with pixi and shared between projects. | `packages/workbench-server/src/environments.ts` |
| **Kept output** (**artifact**) | A figure or table the person chose to keep from a run. The file is theirs; a record remembers the notebook and cell that made it. | layout keys `keptOutputs`, `keptOutputRecords` |
| **Run** | One recorded execution: what was executed, with which inputs and environment, under which isolation, and what it produced. | `packages/compute/src/compute.ts` |
| **Grant** | What a run is allowed to read, write and reach. | `Grant` in `compute.ts` |
| **Chart data** | Values read from the drawing of a published chart, with the uncertainty of each and a statement that they were read from a figure. | `packages/formats/src/chart-data.ts`, ADR-0082 |
| **Figure of several panels** | A figure made of pictures of the project in rows, with the letters, the caption and the alternative text. It holds which picture goes where, and its picture is made from it. | `packages/formats/src/figure-file.ts`, ADR-0088 |

## Claims

| Word | Meaning | In the code |
| --- | --- | --- |
| **Ledger** | The record of an investigation's *claims*, *evidence*, *checks* and *runs*: readable files plus an append-only log of events. | `packages/ledger/src/engine.ts` |
| **Claim** | One statement that could be shown false. It has a scope ("applies to"). | `packages/ledger/src/claims.ts` |
| **Draft** | A claim that is written and not yet accepted into the ledger. | `packages/ledger/src/drafts.ts` |
| **Evidence** (**evidence link**) | A relation between a claim and something that bears on it, at a *locator*. The relation is `supports`, `refutes` or `mentions`; one claim can have evidence for and against. | `EVIDENCE_RELATION`, `packages/core/src/entities.ts` |
| **Check** | A recorded examination of one thing, in one dimension, at one revision, with one outcome. | `packages/core/src/checks.ts` |
| **Dimension** | What a check examines: `locator-validity` (the passage is where it is said to be), `semantic-support` (someone judged that it supports the claim), `execution-reproduction` (the result was repeated), `methodological-assessment` (the method was reviewed). | `CHECK_DIMENSION` |
| **Outcome** | `pass`, `fail`, `inconclusive` or `not_run`. Outcomes are never combined into one status: there is no "verified". | `CHECK_OUTCOME`, ADR-0001 |
| **Revision** | The exact bytes of a record or file at one moment, named by their hash. A check belongs to a revision; when the thing changes, the check no longer applies to the new one. | `ledger/revisions/` |
| **Event** | One line of the ledger's history. Events are never edited; a correction is a new event. | `packages/core/src/events.ts` |
| **Drift** | A record's file no longer matches the revision the ledger admitted, because something edited it outside. Reported, never overwritten. | `FileLedger.check()` |
| **Lineage**, **impact** | Lineage: what a claim rests on. Impact: what depends on a source or a result, and so needs another look when it changes. | `FileLedger.lineage()`, `impact()` |
| **Stale** | Depending on something that was retracted or changed. It means "look again", not "false". | `FileLedger.stale()` |
| **Review** (panel) | Several reviewers examine a result without seeing each other's reports; a judge lists where they agree and differ, and gives no verdict. | `packages/harness/src/review-panel.ts`, ADR-0079 |
| **Lens** | The angle one reviewer takes: statistics, method, citations, other explanations, calculation, clarity. | `packages/harness/lenses/` |
| **Handoff** | A readable summary of a ledger for another person. | `packages/ledger/src/handoff.ts` |

## Writing

| Word | Meaning | In the code |
| --- | --- | --- |
| **Manuscript** | A LaTeX document of the project. | `packages/workbench-server/src/manuscript.ts` |
| **`\kq` macros** | Commands that put a kept figure, a table, a value of the ledger or a quoted passage into the LaTeX text, so the text follows the record. | `packages/workbench-server/src/kq-preprocess.ts`, ADR-0068 |
| **Citation key** | The key by which a manuscript cites a source; kept per project. | `packages/workbench-server/src/citation-keys.ts` |
| **Comment**, **suggestion** | A remark on a passage of the manuscript; a proposed change of words that the author accepts or rejects. | `packages/ledger/src/comments.ts`, `packages/workbench-server/src/suggestions.ts` |
| **SyncTeX** | Going from a place in the source to the same place in the PDF, and back. | `packages/workbench-server/src/synctex.ts` |
| **Submission check** | The checks before sending a paper: numbers, references, figures, the journal's rules. It lists findings and gives no score. | `packages/writing/src/submission/` |
| **Voice** | The manner of a text, counted: sentence lengths, first person, passive, caution. Learned from texts the person chooses, and used to compare a draft. It counts; it does not read meaning. | `packages/writing/src/voice.ts` |
| **History** | The versions of the project's texts that the application keeps. | `packages/workbench-server/src/history.ts`, ADR-0086 |

## The agent

| Word | Meaning | In the code |
| --- | --- | --- |
| **Agent** | The optional AI assistant. The interface shows one agent, whatever does the work. | `packages/workbench-server/src/agent.ts` |
| **Session** | One conversation with the agent. | `agent.sessions` |
| **Tool** | One thing the agent can do, with a schema for its parameters. | `packages/harness/extensions/` |
| **Capability** | A tool's public description: what it does, what it costs, its limits. The model searches capabilities and enables the tools it needs. | `packages/harness/src/manifests.ts`, `registry.ts` |
| **Proposal** | A change to a file of the person that the agent recorded and did not apply. The person accepts or rejects it; if the file changed meanwhile the proposal is stale and is not applied. | `packages/core/src/proposal.ts`, `packages/harness/src/proposals.ts` |
| **Confirmation** (dialog) | A question the agent's tool puts to the person before a change to the record, showing the change. | `packages/driver/src/confirm.ts` |
| **Grounded** | A conversation in which answers come from retrieval over chosen sources, with each citation resolved to a passage. | `packages/harness/src/grounded.ts` |
| **Kind of work** (role) | What a piece of the agent's work is: conversation, searching, reading, analysis, writing, reviewing, judging. Settings choose a model for each. | `WORK_KINDS`, ADR-0078 |
| **Driver** | The adapter between the server and the agent runtime. | `packages/driver/` |
| **Memory** | What the agent keeps between sessions of a project, apart from the person's notes. | `packages/harness/src/memory.ts`, ADR-0024 |

## The interface and the code

| Word | Meaning | In the code |
| --- | --- | --- |
| **View** | A place of the application reached by a route. | `packages/workbench-app/src/renderer/views/` |
| **Viewer** | What opens one kind of file inside Files. | `packages/workbench-app/src/renderer/viewers/` |
| **Format** | The kind of a file as the application understands it (`csv`, `latex`, `pdf`, ...). | `packages/formats/src/formats.ts` |
| **Dock**, **side panel** | The panel at the right or bottom of a view, and the one at its left. | `packages/workbench-app/src/renderer/ui/panels.ts` |
| **Mockup** | The static HTML page that specifies a screen. | `docs/design/mockups/` |
| **Parity** | A screen of the application having exactly the structure of its mockup; the test that checks it is the parity gate. | `tests/ui/src/parity.spec.ts` |
| **Method**, **event** | A request the server answers; a message the server sends on its own. | `packages/workbench-server/src/methods.ts` |
| **Refusal** | An error with a code and a sentence that the person can act on. | `packages/workbench-server/src/errors.ts` |
| **Bridge** | The object through which the renderer makes requests and receives events. | `packages/workbench-app/src/renderer/bridge/` |
| **Derived index** | Data built from the records to make queries fast. It can always be deleted and rebuilt. | ADR-0002, ADR-0039 |
