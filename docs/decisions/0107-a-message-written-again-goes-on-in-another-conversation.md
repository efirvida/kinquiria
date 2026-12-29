# ADR-0107 — A message written again goes on in another conversation

**Date:** 2026-12-29
**Status:** Accepted as a starting point. It comes from comparing the application with others, which the maintainer asked for on 2026-12-28; its shape is open to change once people use it.
**Implementation:** built 2026-12-29.
**Extends:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md), [ADR-0029](0029-grounded-conversation-and-notes-from-answers.md)

## Context

A question that was badly put, or an answer that opened two ways, left one choice: to go on in the same conversation, with the wrong turn in the memory of the agent, or to begin again and tell it everything once more.

## Decision

1. **Each message of the person can be written again**, on the page of a research session. It opens in its place, with its text and the files of the project that went with it.
2. **What is sent goes on in a new conversation.** It has what was said before that message and nothing of what came after. The first conversation stays as it is, in the list. The new one says in that message which one it goes on apart from.
3. **The agent remembers up to there.** Each message keeps the place of the agent's own file where it began, and the new conversation starts from a copy of the file up to that place. A message from before this decision has no place: the agent is told what was said, as when its file is gone.
4. **What it had read and found by then goes with it**, and nothing later, so that what a conversation says it read stays true.
5. **The project does not go back.** What the agent changed or suggested stays, and the box says so. To undo a change there are the versions of each file (ADR-0086).
6. **Not while the agent works**, and not in a search of Discover, which has "Search again", nor in a conversation kept only to be read.
7. **A file of the computer that was given once is not kept**, so it has to be attached again; the box names it.

## Alternatives

- **Branches inside one conversation**, with arrows to go from one to the other. The one that is not on screen is easily forgotten, and the list, the search and the statement on the use of AI would each have to say which branch they speak of.
- **Replacing what came after.** Shorter, and it deletes work without asking.
- **Copying the project as well**, to try each way with its own files. The versions of the files and the suggestions that wait for the person cover most of it.

## Consequences

- There are more conversations in the list. Each is named by the message that opened its way.
- A docked conversation does not offer it: its head opens the page of the session.
