# ADR-0029 — Grounded conversation: retrieve, then cite passages the server can resolve; a person turns selected text into a note

**Date:** 2026-10-27
**Status:** Accepted, partly implemented (2026-12-10, acceptance review; the acceptance spike on the maintainer's library is not run). History: Proposed (design only; maintainer request, 2026-10-27)
**Implementation (2026-12-10):** built in part. The scope and the retrieval port (`packages/harness/src/grounded.ts`), the turn's state `grounded` or `ungrounded` (`packages/workbench-server/src/grounded.ts`), citation handles resolved by the server with an "Unresolved citation" state (`renderer/ui/Citation.tsx`), and "Make a note" (`views/agent/NoteFromAnswer.tsx`). Not built: the dashed suggested tag of amendment 8. Not checked in this review: decisions 5, 7, 9 and 11.
**Implementation (2026-12-24):** changes 1 and 2 of the acceptance review are built: every citation says that the passage was found and its support was not checked, and a word of the vocabulary that the cited text says is offered as a dashed tag until the person takes it. Not done: the acceptance spike on the maintainer's project.
**Supersedes:** —
**Related:** [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md) (tags and the one notes space); [ADR-0011](0011-authors-institutions-and-keywords.md) (keywords and concepts); [ADR-0007](0007-grounded-retrieval.md) (retrieval contract, derived index); [ADR-0018](0018-semantic-retrieval-accelerator.md) (embeddings gate); [ADR-0013](0013-desktop-workbench.md) decisions 4 and 8 (agent writes are proposals; one notes system, anchored notes); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0001](0001-scoped-versioned-checks.md) (retrieval is not support); [ADR-0006](0006-structural-locators.md); [ADR-0026](0026-knowledge-access-for-code-agents.md); [ADR-0027](0027-library-query-port.md)

## Context

The maintainer wants to talk to the agent and be answered from the library, as NotebookLM does: the answer comes from the person's sources and says which passage each statement rests on. Two things follow. The retrieval and the agent must be built for that interaction, and an answer worth keeping must be savable as a note.

What exists (checked 2026-10-27):

- `library_retrieve` returns hits with `sourceId`, `textAssetId`, a locator, a character range and the matched text; `no_evidence` and `degraded` exist (ADR-0007).
- The agent is told to look in `library_retrieve` first for a literature question (`DEFAULT_KNOWLEDGE_SOURCES`), but nothing makes it do so, and nothing links a sentence of its answer to a hit. A citation is free text the model wrote; it can name a passage it never read.
- `retrieveFromLibrary` re-extracts every stored PDF on each call, which is tolerable for a tool call and not for a conversation with several searches per turn.
- Lexical retrieval was measured on 29 queries written with a model (ADR-0018): fixed to rank by any term, it finds 23 in the top 5; vectors added one query in five of the misses and helped the four Spanish-to-English ones. The maintainer's library mixes Spanish and English, and a conversation is written in natural language.
- Notes are Markdown files under `notes/`, anchored notes carry an ADR-0006 selector, and `[[ref:…]]` links point at library entities without copying them (ADR-0013 decision 8). The agent cannot write a note; it proposes (decision 4). The mockup already draws `a.cite`, the claim chip and the "Not found in the project's sources" line.

Load-bearing: retrieval is not support (ADR-0001), so a located passage must never read as a verified one; the index is derived and rebuildable (ADR-0007); nothing enters the person's notes or the ledger without a person's act.

## Decision

1. **Grounded is a mode of a Research session, not a new kind of session.** The session header names what the agent answers from (libraries, and the project's notes), as a list the person ticks; the default is the project's libraries. The scope is stored with the session and passed to every retrieval. A source with no full text is searched by its abstract and its passages say so (`degraded`, ADR-0007 decision 5).
2. **Retrieve before answering, enforced by the harness.** In grounded mode every answer turn must contain at least one retrieval over the scope. A turn that answers with none is shown as ungrounded, not as an answer from the sources. This is a check in the code, not a line in the prompt.
3. **Citations are handles the server resolves.** Each hit returned to the agent carries a handle (`sourceId` plus text asset and block range). The agent writes the handle where a statement rests on that passage. After the turn the server resolves every handle against the hits of the session; a handle that resolves to no hit is rendered as an unresolved citation and counted. The UI numbers citations by order of appearance. The quote on the citation card is the stored text of the hit, never the model's wording of it.
4. **A citation says where text is, not that it supports.** The card reads "Passage located. Support not checked." Semantic support stays a separate check (ADR-0001); this ADR does not add one and no wording says "verified".
5. **No evidence is said, not filled.** A search with `no_evidence`, or an aspect of the question the passages do not cover, produces the gap line ("Not found in the selected sources: …"). Anything the agent adds from its own knowledge is labelled as such and carries no citation.
6. **Retrieval for a conversation.** The agent rewrites a follow-up into a self-contained query from the history and may run several queries in a turn; the trace shows the query it actually ran. A hit may return its neighbouring block as context. Results are capped per turn and not dominated by one source. All of it stays inside `library_retrieve` and `workspace_search` (ADR-0018 decision 5), so the contract is the same.
7. **A persisted derived index.** Conversation makes the per-call rebuild too slow. The index is built from the stored text assets, keyed by the text asset hash, kept outside the records, and deleted and rebuilt on any doubt (ADR-0007 decision 7, "one derived index"). Whether it also holds vectors follows ADR-0018: the spike was repeated on 2026-10-28 on Spanish and English questions including three follow-ups : vectors find 19 of 24 against 6 for lexical, but a translation written by the calling agent brings lexical to 20 of 24, so vectors are an optional accelerator for callers that do not translate, decided in ADR-0018 decisions 8 to 11.
8. **A note is made from the text the person selects, never from a whole answer.** The person selects text in an answer; a small bar over the selection offers "Make a note", and the message's "Make a note from selection" does the same (it is unavailable while nothing is selected). Two shortcuts exist for a passage: "Make a note" on a citation card and the pencil on a row of "Cited in this answer". Each opens a dialog the person edits and confirms. It is not an agent proposal: ADR-0013 decision 4 asks a person to decide what the agent wrote; here the person already chose the text and edits it, so a proposal queue would add a step and a second place to look. The agent has no tool that writes a note.
   - **The selection becomes the note's text, editable.** The text is copied as written, with each citation inside it kept as a link to its passage (shown by the source's name and page, stored as a `[[ref:…]]` wikilink); the title starts from the selection and is the person's to change.
   - **Tags follow ADR-0030.** The tags field offers the project's accepted vocabulary (keywords, concepts, themes) as suggestions and also takes free tags. The agent may suggest tags from the passage; a suggested tag is shown dashed, as a proposal, and creating the note is the person's confirmation of it. A new tag the person types is a free tag. This ADR adds no tag rules of its own.
   - **"Where it lives" is the note classification the Notes list already shows** (Free, Source, Claim, Cell). A selection that cites exactly one passage defaults to *On a source passage*, anchored with an ADR-0006 selector (page, structural address, quoted text); a selection that cites several, or none, defaults to *Free note* with its links. The person can change it among the choices that fit.
   - **Origin is recorded.** Front matter carries `origin: agent:<session>#<message>`. The note stays marked as written by the agent after the person edits it, as decision 8 of ADR-0013 requires of an accepted agent note.
   - **No duplicates.** Making a note from text already used in a note of the same message offers to open that note.
   - **Not a claim.** Nothing is written to the ledger.
9. **Notes in the scope are evidence of what the person thinks, not of the literature.** When notes are ticked, a note can be retrieved and cited, with its own label ("your note", or "agent-written note"). An agent-written note is never cited as evidence for a statement about the literature, so an answer cannot be laundered into a source by saving it.
10. **Citations persist with the message.** The session log keeps, per message, each citation as ids and a hash of the quoted text. Reopening a session shows the same citations; a source whose text asset has changed shows the citation as stale and does not show a quote that no longer matches.
11. **The conversation speaks in work, never in tool names.** What the agent shows while it works is the work in plain words, as ADR-0013 decision 17 already requires for agents: "Searched your libraries for 'Basquin exponent, glass/epoxy' · 5 passages", "Looked in the thesis library for…", "Traced claim C-004", "Wrote src/sn_fit.py". Tool identifiers (`library_retrieve`, `workspace_search`, `ledger_lineage`), query syntax (`AND`, `OR`), the name of the retrieval method and raw handles or wikilink ids do not appear in the trace, the citations, the grounding popover or the note dialog. A person who wants the exact call has it in the session's log, not in the transcript. The same wording applies to the other sessions in `agent.html`, which were changed with this ADR. File paths and the commands a person knows (`pytest`) stay, because they are the content of the work. A test scans the transcript's text, as the one for internal agent names already does.

## Amendment (2026-11-04): what is built, and how the mockup and the later ADRs settle the open points

The maintainer asked to build every pending item without stopping to ask (2026-11-04). Where the mockup and this ADR differ, the mockup decides what is drawn ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)) and [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md) decides what a note is. Each point is listed so the maintainer can reverse it.

1. **Origin (decision 8).** Not `origin: agent:<session>#<message>`: a note made from an answer is an ADR-0063 note whose `origin` is `{ by: "agent", actor: { id: <the agent's actor id>, session: <session id> }, project, from: "agent" }`. The agent wrote the text, so `by` stays `agent` after the person edits it, as decision 8 requires. The message is in the anchor: a note on the answer is type `answer` with `{ session, turn: <message id>, quote }`; a note on one cited passage is type `source-passage`, anchored on that passage.
2. **The citation inside the note's text (decision 8).** The text field shows what the mockup shows, the citation as plain text: "[Okonkwo et al. 2019, p. 7]". The passage itself is the note's anchor (when the selection cites one) and is not lost.
3. **Where it lives.** The mockup's two choices: *On a source passage · <source>, p. N · §* (when the selection cites exactly one passage; the default then) and *Free note*. A selection on the answer with no single passage is type `answer`, shown as *Free note* is not: it keeps its anchor on the answer. (The choice "Free note" writes type `note`.)
4. **The header of a grounded session** is the mockup's `#session-grounded` header: "Answers from" scope chip and popover, session options, sources and notes counts, started time, and the mode line.
5. **"Mention @ a source or a note"** is drawn as the mockup's hint; narrowing by mention is built when the composer can complete a source or a note name, and until then the hint is the mockup's text (listed as a difference in the report).
6. **The notes space** is the project's `notes/`, named "Notes · <project>" as the notebook's dialogs already name it; in the scope popover it is one item with its count.
7. **Tool names in the trace (decision 11)** are replaced by the work in plain words for every tool a grounded turn uses; the exact call goes to the session log.

8. **Tags in the note dialog.** They come from the project's vocabulary and the tags in use (`notes.tagSuggestions`), chosen by the person; a vocabulary tag is drawn solid, any other plain. The mockup's dashed tag ("suggested from the passage, creating the note confirms it") needs a server that proposes tags for a passage, which does not exist; the dialog draws none, and the mockup's help line stays as written. Listed in `tests/ui/parity-allowlist.json` for `agent grounded`.
9. **"Where it lives" writes.** *On a source passage* writes a `source-passage` note (offered when the selection cites exactly one passage of a library source whose text has not changed); *Free note* writes a `note` when the passage option is offered, and an `answer` note (anchored on the message and the quoted text) when it is not, so a selection with several or no citations never loses where it came from. `references.create` returns the existing note for the same text of the same answer (decision 8): the line then says it was already made.
10. **Starting a grounded session, and an answer that did not search.** The mockup (commit 9da0159) draws both: "Grounded research session" in the New session menu, between Research session and Code session… (it creates a research session with `grounded: {}`), and the line "Not from the selected sources: the agent answered without searching them, so nothing here rests on a cited passage." in place of citations for an `ungrounded` turn.
11. **Small words the mockup does not have, because a state it does not draw needs them:** a stale citation's card says "The source changed after this answer; the passage is not shown." and its button is unavailable; an unresolved citation is drawn "[?]" struck, with a card "Unresolved citation". The scope popover's "N sources have no full text" line is left out when N is 0.
12. **Opening at the passage.** The citation and the row's open button lead to the reader on that source with `&page=N` in the address; the reader reads the source and, until it also reads `page`, opens at its first page.

13. **The dock draws the grounded turn; notes from answers only in the session page (2026-11-24, maintainer decision, reversible).** The Agent tab of a dock draws a grounded session's turn as the session page does, at the dock's width: "From your sources" with the trace row in plain words, the answer with its `[n]` citation cards, the gap line and "Cited in this answer". No mockup drew it at that width, so `docs/design/mockups/agent-dock-grounded.html` (with `agent-dock-grounded.css`) was drafted from `agent.html#session-grounded` inside the notebook's dock. The dock has **no selection toolbar, no note dialog, no "Make a note" button on a citation card or a cited row, and no answer actions row**; a note from an answer is made in the session page (decisions 8 and 9 stand there). A citation card or the open button of a cited row opens the source in the Reader exactly as in the session page (decision 12). To reverse it: draw the note affordances in a new mockup page for the dock and extend `GroundedContext` in the dock's `SessionTranscript`.

### Units
U1 session scope and mode; U2 hit handles, the per-session hit registry, the retrieve-before-answer check and the resolver; U3 citations persisted with the message (ids and quote hash, stale when the text asset changed) and the plain-words trace; U4 the grounded UI of the mockup; U5 notes from answers. Their state is recorded under *Implementation* as they land.

## Amendment (2026-11-24): "Open source N at the passage" selects the passage

The link of a passage citation (`a.cite-n`, the cited row's "Open source N at the passage", session page and dock) is `#/reader?ref=<qualifiedRef>&page=N&q=<quote>`. `q` is the first ~120 characters of the stored passage text (`quote`), blanks collapsed, cut at a word, URL-encoded (`passageHash` in `views/reader/target.ts`); there is no `q` when the passage has no text. `page` is as before.

The Reader reads the page's text, then `findPassage` (`views/reader/anchor.ts`) looks for the quote there comparing letters and digits only, lower case, so line breaks, hyphenation and spacing differences between the index's extraction and the PDF's do not matter; if the whole quote is absent it tries its first 40 letters. A match is drawn with the find-hit highlight (`.rd-match.is-current`) on that page; no control or style is added. Opening the find bar replaces it by the find's own hits. When the quote is not found (the PDF's text differs, a scan, a leading ellipsis only) the Reader stays at the page and shows nothing new.

Why `q` and not the block offsets: the block `{start,end}` and `locator` index the stored text asset, not the PDF's page text, so they cannot be placed on the page without a mapping that does not exist; the quote is the one thing both sides share. Reversible: drop `q` from `passageHash`; `&page=N` alone keeps working.

The highlight is temporary (2026-11-24, reversible): it fades out, with no animation and no new style, after 8 seconds (`PASSAGE_HIGHLIGHT_MS`, `views/reader/passage-highlight.ts`), and goes at once when a find starts, when the person clicks in the page text, or when the address changes (the same link opened again shows it again). To reverse it: use `passage` directly in `matchesOf` instead of `cited.shown`.

## Options considered

### Option A — Instruct the agent to cite, and trust it

- **Pros:** nothing to build.
- **Cons:** citations remain free text; a model can cite a passage it never retrieved, which is the failure the maintainer wants removed.
- **Rejected because:** ADR-0007 decision 3 makes every hit addressable so that this can be checked.

### Option B — Check the model's quoted strings against the text

- **Pros:** needs no handles in the tool result.
- **Cons:** paraphrase and quotation differences make a fuzzy match both too strict and too loose; the quote shown is still the model's.
- **Rejected because:** handles are exact and cheaper. A quote check can be added later on top of them.

### Option C — A separate grounded session kind with its own agent

- **Pros:** isolates the behaviour.
- **Cons:** a second kind to maintain and explain; the maintainer would switch kinds to ask a follow-up that needs an import.
- **Rejected because:** grounded is a constraint on how a turn answers, and the Research session already has the library in its header.

### Option D — A note as a proposal the person accepts, or a note of the whole answer

- **Pros:** one path for every write the agent's text makes.
- **Cons:** the person already chose the text and edited it, so a proposal adds an inbox step. A whole answer mixes what is worth keeping with what is not, and gives one note many unrelated tags and anchors.
- **Rejected because:** the rule behind proposals is that a person decides what the agent writes; creating the note after editing is that decision. The unit of a note is the passage the person picks.

### Option E — Adopt a NotebookLM-like RAG framework

- **Rejected because:** ADR-0007 option B holds: the index would become the store, and locators would belong to the framework.

## Consequences

### Positive

- A citation the person sees can be opened at its passage, and a forged one cannot appear as a resolved one.
- The part of an answer worth keeping becomes a note with its sources attached, tagged and classified like any other, usable in maps, the manuscript and later grounded searches.
- No new session kind, and no new write path for the agent.

### Negative

- Handles resolve existence, not meaning: a real passage can be cited for something it does not say. The card's wording is the only protection until a support check exists.
- A model may leave a statement uncited. The harness cannot tell a factual sentence from a connective one; how much of this occurs is unmeasured.
- Passages in the context cost tokens on every turn, and several searches per turn cost time. Neither is measured.
- Lexical recall still misses paraphrase and cross-language questions until ADR-0018's spike says otherwise; the person sees the gap line for answerable questions.
- Persisting the index and the citations adds two derived stores to keep consistent with the records.

### Neutral

- The reader mockup (`reader.html`) has no highlighted passage that a citation could open to. The citation links to it as the existing `a.cite` does; a passage view is a separate mockup request if the maintainer wants it.

## Acceptance spike (before this becomes Accepted)

On the maintainer's real library, with their questions:

1. A turn whose answer cites a handle not among its hits shows that citation as unresolved.
2. A question with no passages in the scope yields the gap line and no citation, not a fluent answer.
3. A follow-up ("and in the second one?") retrieves from the right source, and the trace shows the rewritten query.
4. Reopening the session shows the same citations; changing a source's text asset marks them stale.
5. Selecting a sentence with one citation yields a source-passage note whose anchor opens the passage, and a selection with two citations a free note with two links; making a note from the same text twice leaves one note; the note opens in the Notes view with its anchors and links; deleting the index and rebuilding it changes no answer.
6. Reading time: a turn with three searches answers in a time the maintainer accepts, measured, with the persisted index.

## Reconsideration triggers

- Handles resolve but the maintainer finds real passages cited for things they do not say: add the support check (ADR-0001) per citation.
- The spike on conversational queries shows lexical retrieval adequate: close the vector part of decision 7 as "not needed".
- The maintainer wants the agent to propose notes unprompted: that is ADR-0013 decision 4, a proposal, and does not change decision 8.

## Compliance

Complies with ADR-0007 (every hit addressable, `no_evidence` visible, index derived, retrieval is not support), ADR-0001 (no verified badge), ADR-0006 (anchors), ADR-0013 decisions 4 and 8 (the agent writes nothing; one notes system), and the rule that the index is not the truth.

## Amendment: acceptance review (2026-12-10)

**Accepted.** This replaces "Implementation: none. Nothing was run."

Decision 2 is met by a label and not by a block (ADR-0066 settlement 7): a grounded turn that answered without searching is shown as "Not from the selected sources". The note's origin follows [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md), and its tags are text (ADR-0066 settlement 8).

**Changes to the decision, to build:**
1. A citation says "located", never "supports": the passage exists where the handle points, and nothing has checked that it says what the sentence says. The wording stays visible wherever a citation is shown, and a note made from an answer carries the same state until a person or a check of the ledger changes it.
2. A tag the agent suggests for a note is drawn as a suggestion until the person takes it (amendment 8).
3. The acceptance spike is run on the maintainer's project and its result is written here.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment: sources named in every session (2026-12-24)

A session that is not tied to chosen sources names what it rests on as `agent.html` draws it: a link in the sentence with the authors, the year and the page, which opens the PDF at the passage (`a.cite`). The mechanism is the one of decision 3. The hits of `library_retrieve` and `library_search_across` get a handle, the agent writes the handle, and the server puts the name of the source in its place (`nameSources`, `agent_text.cites`); a handle that no search gave is left out. Nothing is scoped and nothing is limited. Found with real answers: the agent wrote "S-0002, p. 5", which a person cannot open.

Two corrections came with it. The page of a passage is read from where the PDF drew it when the locator is a range of characters (before, the label had no page). And the model reads each hit without its coordinates, scores and hashes of the index, which it cannot use; the application keeps them.
