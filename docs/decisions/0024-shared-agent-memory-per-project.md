# ADR-0024 — Agents share one conversation memory per project, backed by Engram

**Date:** 2026-10-26
**Status:** Accepted (intent; architecture only, no spike run)
**Implementation (2026-10-26):** built without the UI. `packages/harness/src/memory.ts` talks to Engram's local HTTP API (`GS_ENGRAM_URL`, default `http://127.0.0.1:7437`); `extensions/memory.js` gives `memory_search`, `memory_get`, `memory_save` and a per-turn line saying whether memory is available; `scout` (read-only: search and get), `worker` and `writer` list and load them; `verifier`, `critic` and `judge` do not. Code sessions get the same tools in the grounding pack and `ENGRAM_PROJECT` set to the project's memory. Observed against a scratch Engram 3.5.1 (not the person's store): two projects with the same title stay apart, an id from the other project is refused, a topic updates in place, Engram down is reported. Not built: decision 5's list, edit and delete for the person, and decision 6's UI state (both need a mockup). Not observed: whether gentle-pi's own `mem_*` tools honour `ENGRAM_PROJECT` (the running server here is 3.3.2).
**Implementation (2026-12-24):** decisions 5 and 6 are built: Settings › Models lists what the agent remembers; the person corrects and deletes it, and what they write is kept as theirs (`packages/workbench-server/src/memory.ts`, `views/settings/Memory.tsx`). "About this session" says what was remembered in it and makes a note of it. Where the memory cannot be reached, both say so.
**Supersedes:** [ADR-0013](0013-desktop-workbench.md) decision 8, the part that says Engram is only an optional bridge for notes. The rest of decision 8 stands: notes stay files in `notes/`.
**Related:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ARCHITECTURE.md, the agent](../../ARCHITECTURE.md#the-agent)

## Context

The person talks to the agent; the agent should remember what was discussed, decided and tried, without being told again. Today gentle-pi keeps this kind of memory in Engram (`~/.engram/engram.db`), but only for code sessions. Our other agents (orchestrator, `scout`, `worker`, `critic`, `writer`) start each task without it.

Two different things were being mixed:

- **Notes** are the person's annotations. They are durable files that must outlive any tool (ADR-0013 decision 8).
- **Agent memory** is what the agents learned from conversations with the person: preferences, decisions, dead ends, where things are. It serves the interaction, not the research record.

Load-bearing constraints:

- Memory must never cross projects.
- An earlier project dropped Engram because its absence failed silently: the agents worked without memory and nobody was told.
- Blind agents (`verifier`, `critic` in a panel, ADR-0012 decision 3) must stay independent of the author's context.

## Decision

1. **Agent memory is its own store, distinct from notes.** Notes are not copied into it by default and it is never read back as a note. No agent memory becomes a claim or evidence; the ledger is still the only record of research.
2. **Engram is the backing store, accessed by every non-blind agent.** One adapter in the harness talks to Engram's local HTTP API (JSON; the CLI has no machine-readable output), and Engram stays a separate process. Every agent gets the same tools through the harness: `memory_search`, `memory_get`, `memory_save`, with capped results like ADR-0014's workspace tools. The same store serves gentle-pi code sessions, so what was said to the orchestrator is findable by the coding agent and the reverse.
3. **One project, one memory.** Every call carries the project id and the adapter refuses a call without it. The project is `gs-<project.id>` from the project's `project.yaml` ([ADR-0025](0025-project-descriptor.md)), found from the session's working directory that the workbench sets; the tools take no project or path argument. There is no cross-project query and no global scope. Engram returns an observation by id whatever its project, so the adapter checks the project of every answer and drops or refuses anything else.
4. **Blind agents get no memory tools.** `verifier`, `critic` and `judge` never list or load `memory_*`, in a panel or not: a posture file cannot tell whether a run is a panel, and review postures gain nothing from conversation memory. `scout`, whose charter is read-only (ADR-0012), reads memory and never saves.
5. **Writes are bounded and visible.** An agent saves a short observation (title up to 120 characters, content up to 2000) with a type and an optional topic key that updates the earlier memory on the same subject. The person can list, edit and delete memories in the UI. Every call has a timeout (2 s), so a slow Engram delays a turn by at most that, and fails as unavailable.
6. **Unavailability is visible.** If Engram is missing or stopped, the agent says so in the trace and the UI shows memory as unavailable. Nothing falls back silently to "no memory".
7. **Memory is advisory.** An agent that relies on a memory for a factual claim about the research must verify it against the ledger or the library; a memory is never cited as evidence.

## Options considered

### Option A — Keep Engram as a notes bridge only (ADR-0013 decision 8)
- **Pros:** no new coupling.
- **Cons:** the orchestrator and subagents have no continuity; the person repeats context.
- **Rejected because:** it does not meet the requirement.

### Option B — Our own memory tables in the ledger
- **Pros:** one store, no external process.
- **Cons:** the memory store of that earlier project grew to ten tables; the ledger would hold non-research data and mix it with the record; gentle-pi would still use Engram, giving two memories.
- **Rejected because:** two memories split what the person said to different agents, and the ledger should stay the research record.

### Option C — Engram per project, shared by all non-blind agents
- Chosen. Costs: one external dependency, whose licence was not confirmed (process separation keeps it out of the distribution).

### Option D — One global memory across projects
- **Rejected because:** it leaks one research project into another.

## Consequences

### Positive
- The person's conversations accumulate across agents and across code sessions.
- That failure mode is addressed by a visible unavailable state.

### Negative
- A third-party process to install, version and monitor.
- Memories can be wrong or stale; decision 7 limits the harm but does not remove it.
- Per-project isolation depends on the adapter setting the project correctly; it needs a test with two projects.

### Neutral
- Notes and memory stay separate; a person can still promote a memory to a note by hand.

## Compliance

Complies with the rule that notes outlive tools and ADR-0012 (blind panels). Amends ADR-0013 decision 8. Acceptance needs a spike: two projects with one Engram, a search from each that returns nothing of the other; a blind verifier whose tool list has no `memory_*`; Engram stopped, with the unavailable state shown.

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- "notes stay files in `notes/`" and the root `project.yaml`: both are under `.kinquiria/` since ADR-0067.
- Decision 2 ("every agent gets the same tools") is narrowed by decision 4 and by the code: `scout` reads only, and `verifier`, `critic` and `judge` get no memory tools.
- ADR-0066 does not mention agent memory; it is neither in the first version's journey nor in its list of what waits.

## Amendment of 2026-12-29: the application brings Engram and runs it

Until now nothing installed or started Engram: who did not have it had no memory of the agent. To write a memory of our own in its place was considered, and the maintainer rejected it: Engram has years of use behind it, and ours would have none.

1. **Engram stays as the memory, and becomes one of the programs that the application fetches,** as pixi and Pandoc: a pinned version, its checksum, the person's yes, its place in Settings › About. It is under the MIT licence and some 8 MB.
2. **The application starts it and ends it,** in the mode that Engram has for this (`engram serve --session-owned`: private, with a token of that run, and it stops when the application does). It uses no fixed port.
3. **Its data are of the application** (`ENGRAM_DATA_DIR` in the application's folder). The memory of a research project is not in the same store as that of the person's other tools, and another Engram on the computer is neither used nor touched.
4. **What a project already has in the person's Engram is copied when they say so,** only of that project, and nothing is deleted there.
5. `KINQUIRIA_ENGRAM_URL` still points to another server, for who wants that.
6. A new version of Engram is taken as any other pinned program: tests first, with a copy of a store of the version before.

**Built (2026-12-29):** decisions 1, 2, 3 and 5, with Engram 3.9.0. It is offered in Welcome, in Settings › Agent and models › What the agent remembers, and in Settings › About; the session says when it is missing. It starts when the first agent or page asks for it, in about 40 ms, and ends with the application, also when the application is killed. Tried with the real program: two windows of the application on one store write without loss, and "citacion" finds "citación". Taking the program away keeps what it remembers.

**Decision 4 is withdrawn (2026-12-29).** No published version of the application ever wrote in the person's Engram: only copies under development did. A copy of memories would be code for nobody. Those memories stay where they are, untouched, and who wants them uses decision 5.

### What of Engram is used

Its documentation of 3.9.0 was read against our adapter, and what follows was tried on 3.5.1 with a store of its own. We only searched, read, saved, corrected and deleted. This is added, all through its HTTP API:

| What it has | Today | Decision |
| --- | --- | --- |
| *Context at the start* (`GET /context`: what is pinned, the last conversations and memories, with a limit of bytes) | the agent is only told that a memory exists, and has to think of searching | each conversation begins with it, short |
| *One session for each conversation*, closed with a summary (`POST /sessions/{id}/finalize`: goal, what was found, what was done, what is next) | every memory of a project is in one session without end, and no summary is kept | a conversation of ours is a session of Engram, and its summary is written when it ends or is compacted |
| *Contradictions* (`/conflicts`: a new memory that is about the same as another one is judged: replaces it, contradicts it, both hold) | two opposite decisions are both found, and nothing says which one holds | after a save, what it is close to is looked for and judged; the search says "replaced by". Over HTTP a save does not tell of it, `POST /conflicts/scan` does |
| *Pinned memories* | no | the person pins, in Settings, what always has to be known |
| *Earlier versions* of a memory that changed | kept by Engram, never shown | the person sees them in Settings |
| *To be looked at again* (a decision is due after six months) | no | the list in Settings says it, with "It still holds" |
| *Saves that can be repeated* (`operation_id`) | a save whose answer is lost may be lost or doubled | each save carries one |
| *Compact search*, and `match_mode` | the whole text is read and cut by us | the compact answer, and the whole by its id |

**Built (2026-12-29), and what changed when it was tried on 3.9.0:**

- *Context at the start.* A session begins with at most 3000 characters: what the person wrote, what the last three sessions came to, and the titles of the twelve newest memories. The application puts it together from the list, not with `GET /context`, which also gives what was replaced, and does not say which memories the person wrote.
- *One session for each conversation.* What it came to (goal, done, found, next) is one memory of the type `conversation`, written with the tool `memory_conclude`; said again in the same conversation, it takes the place of what was said before. `finalize` is not used: it accepts one summary, the first, and a conversation of ours can always go on. Our conversations are not compacted, so nothing is lost before the summary.
- *Contradictions.* A save answers with the memories that are about the same, and the agent that has just saved says which one does not hold any more (`replaces`). `POST /conflicts/scan` is not used: with fifteen short memories it left 84 pairs to be judged. A memory that is written again after it was replaced holds again. What the person wrote is never replaced by an agent.
- *Pinned memories* are those that the person writes or corrects: every session begins with them. In Settings there is "Add a reminder…". The mark of Engram itself is not used, because its list does not say which memories have it.
- *Earlier versions* are in the dialog where a reminder is corrected.
- *To be looked at again* is not taken. A date does not make a decision of a study false, and to ask the person every six months is work for them without a reason; what stops being true is replaced.
- *Saves that can be repeated* and *any of the words* (`match_mode`) are used. The compact answer is not: it comes without the date, and ours is already cut to 500 characters.
- Tried with the real agent (Haiku 5.5, Sonnet 5.6 and Opus 5.6), in Spanish: a decision in one session, its change in another and the question in a third. The three saved in English, replaced the earlier decision and answered with the one that holds. When a piece of work ended, they kept what the session came to without being asked, and the next session went on from there.
- An agent that answers only from the sources that the person chose has no memory tools, and is told nothing of what they hold. A helper searches, and never says what a conversation came to.

Not taken: its cloud and its synchronisation (there is one person, and nothing leaves the computer); the capture of every prompt (the conversation is already kept by the application); its search in all projects (decision 3 stands).

Two things of its search matter here. It is by words: "citation style" does not find what was saved as "Estilo de citación", so memories are saved in the internal language, and searched in it, as everything that passes between agents. And 3.5.1 does not find "citación" by "citacion"; the versions from 3.6 say that they do, which is one more reason to bring a pinned recent one. It has to be tried on the version that is pinned.
