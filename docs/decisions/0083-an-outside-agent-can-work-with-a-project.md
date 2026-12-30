# ADR-0083 — An outside agent can work with a project, through MCP

**Date:** 2026-12-24
**Status:** Accepted 2026-12-30. The maintainer asked for it on 2026-12-24, to be built last; the two questions left open are decided in the last section, which prevails where it differs from the first proposal.
**Implementation:** built (2026-12-30): `harness/src/tool-host.ts`, `workbench-server/src/{mcp,mcp-entry,outside-access,outside-agents,outside-door,outside-program}.ts`, `workbench-app/src/main/outside-program.ts`, Settings › Agent and models.
**Supersedes:** [ADR-0045](0045-acp-driver-for-external-agents.md) (see the last section)
**Related:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md), [ADR-0013](0013-desktop-workbench.md), [ADR-0052](0052-agent-notebook-changes-ask-with-a-remembered-choice.md), [ADR-0082](0082-the-data-behind-a-chart-are-read-from-its-drawing.md)

## Context

A person may have a project of code or of research well advanced in Claude, Codex, OpenCode or another agent. They want to bring it here, or to go on there and use what this application does well: the library and its evidence, the claims, the notebooks, the checks of a manuscript. Today that agent sees only files.

There are two directions, and they are not the same decision:

- **An outside agent inside the application** (ACP, ADR-0045): the person writes here, and another agent answers. Its driver is built and wired to no interface.
- **The application inside an outside agent** (this record): the person writes there, and that agent calls what is here. The Model Context Protocol (MCP) is what those agents share for it.

One MCP server serves both: ADR-0045 already needs one to give its agents the notebook tools.

## Decision

1. **An MCP server over the project,** started by the outside agent as a local program (`kinquiria mcp`, over standard input and output) for one project folder. Nothing listens on the network. The protocol's version and its library are chosen when it is built, from its current documentation.
2. **It is another door to the same services, never a second implementation.** The tools are those that the application's own agent has, with the same names, checks and refusals. If the application is open on the project, the calls go to it, and the person sees the changes at once; if not, the server opens the project itself. Two writers at once never happen.
3. **Few tools, by what a person wants:** search the library and read a passage with its place; look for literature; read and propose claims with their evidence; read notes and write one; list, read and run notebooks and scripts; read a manuscript and suggest a change; check it; read the data of a chart. Read-only material (the project's description, sources, notes, claims) is also offered as resources.
4. **What a person decides here is still decided here.** An outside agent proposes, and its proposals wait in the same places as those of the own agent: suggestions, the review queue, drafts of claims. It cannot accept a claim, take a source as evidence or change a manuscript without the person. Running code and using the network need the same permissions as for the own agent (ADR-0052 for code). That the other program says that a person agreed is not a permission.
5. **Every change says who made it:** the name that the outside agent gives of itself and its model, if it says it, marked as told by it and not checked.
6. **The person connects it, for each project,** in Settings: what it may read, what it may propose, and whether it may run code. At first it only reads. The page gives the text to paste in the other agent's settings, shows when it was last used, and disconnects it. Credentials are never offered.
7. **It is said that what is read leaves.** The outside agent sends what it reads to its own provider, which this application neither chooses nor sees. A library can be left out, and one marked private is left out from the start.
8. **Bringing a project here is a guided task, and not a copy.** An instruction offered by the server (*Bring this project to Kinquiria*) leads the outside agent through it: describe the project, place its files, import its bibliography, propose the claims it has with where each comes from, and list what could not be placed. It does it with the tools above. What the outside agent concluded comes in as proposals without evidence until a source of the library supports it: a conversation is not evidence. The original folder is not changed.

## Alternatives

- **Only files and the command line.** It works today for an agent with a terminal, but gives it no evidence with its place and lets it write past the review.
- **An extension for each agent.** One for each, kept for ever. A short instruction file for some of them may come with the server.
- **A server on the network, for agents on the web.** Useful, and needs accounts, encryption and another view of security. Not in this record.
- **Everything the application can do as a tool.** Several hundred methods: a model chooses badly among them, and many of them are decisions of a person.

## What was to be decided

- Whether an outside agent may run code after one permission for the session, or asks each time.
- Which questions of permission are shown when the application is closed: this proposal refuses what needs one, and says to open it.

## Consequences

- The tools of the harness, today bound to the extension interface of Pi, need a form that does not depend on it. That is the larger part of the work, and serves ADR-0045 too.
- Settings needs a mockup for the page of connected agents, shared with ADR-0045.
- Tests need an outside agent that stands in for the real ones, and one trial with a real one that the maintainer allows.

## Review of 2026-12-25: can it be built, and what does it give

It gives much to a person who already works in an outside agent, and it can be built, but it is the largest piece left: the tools are written against the extension interface of Pi, and making them independent of it is most of the work. The maintainer asked for it last, and two questions are the maintainer's (whether running code asks once for a session or every time; which questions are shown when the application is closed). It stays proposed and is built after the other records, with its mockup first.

## As built (2026-12-30)

1. **Two versions of the protocol are served,** the current one (`2026-07-28`, with no session) and the one before it (`2025-11-25`), which most programs still speak. The messages are few and are written here; no library is added.
2. **The application answers when it has the project open,** through a local socket that only the same user can open and that asks for a secret word kept in a file of theirs. It is there only while the person lets other programs in. With the application closed, the program opens the project with nobody in front and closes it after five minutes without a call. When the application opens, it takes the place at the next call, so two never write at once.
3. **The tools are the same ones.** The extensions of the agent register in a small host instead of a session of Pi (`createToolHost`), and each call passes through their own checks. An outside agent is offered 26 of them at most, in three levels: *read*, *read and suggest*, and *read, suggest and run analyses*. Looking for literature online, the memory, other computers and every tool that decides are left out: the other program has its own web, and the rest is not its business. Where things are is never a parameter: a library is named by its id, and no other folder can be pointed at.
4. **Changing or running an analysis asks every time,** one question for each call. An answer remembered for the application's own agent (ADR-0052) does not count for another one, and none is offered to be remembered. With the application closed these calls are refused with the reason, and the person is told to open the project. This is the prudent half of the two open questions; it can be made softer later, and not the other way round.
5. **What it does is seen as a conversation** of the page Agent with the name of the program, one for each connection, with its steps, its suggestions and its questions. It has no box to write: the person talks with it in its own window. It is listed also when the application has no model of its own, which is common for who works this way. The name is what the program says of itself.
6. **Nothing is allowed at first,** instead of reading. The permission belongs to the person's computer and not to the folder: a project that somebody else sends does not come open. Libraries are left out one by one; there is no mark of a private library today.
7. **No resources and one instruction** (*Bring what was done here to Kinquiria*). The tools already give what the resources would, and the programs tried did not use them. Bringing a folder with work is in the application (ADR-0113).
8. **When the project cannot be opened,** the server connects all the same, with no tools and the reason, because the other programs show only that a server failed.

### No outside agent inside the application, 2026-12-30

The other direction, an agent like Claude Code answering in the page of this application through ACP, is given up, and its driver is removed.

- **It would go round the cards.** Such an agent brings its own tools to write files and to run commands. In that protocol asking the person is a courtesy of the agent, and nothing here could stop a change that was not asked about. What a person is promised here is that nothing changes without their yes.
- **What it was for is there.** Who wants that agent works in its own window, with the tools of the project and its checks. Who wants its model signs in to the provider in Settings, and the agent of the application uses it.
- It would be a second way of having a conversation, with half of what the first one has: no sources under an answer, no correction while it writes.
