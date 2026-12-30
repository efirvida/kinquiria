# ADR-0116 — The agent uses the tools of other programs, through connectors

**Date:** 2026-12-30
**Status:** Accepted (2026-12-30; the maintainer left the decision with the implementation; built)
**Related:** [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0052](0052-agent-notebook-changes-ask-with-a-remembered-choice.md); [ADR-0083](0083-an-outside-agent-can-work-with-a-project.md); [ADR-0091](0091-one-strict-format-between-the-agents-and-the-application.md); `docs/design/mockups/settings-sources.html` (`#connected`, `#dlg-mcp`), `docs/design/mockups/agent.html` (`#connector`)

## Context

Databases of materials, of proteins or of clinical trials, and the archives of some laboratories, are offered as servers of the Model Context Protocol (MCP). Claude, Codex and others already use them. ADR-0083 let those programs use what is here; this is the other direction.

The mockup of Settings had it from the start, with nothing behind.

## Decision

1. **A connector is a command that runs on this computer, or an address.** The person adds it in Settings with a name. It is asked for its tools before it is kept, and one that does not answer is not kept: what it said is shown instead. The list belongs to the person, and serves all projects.
2. **The official client library of the protocol is used** (`@modelcontextprotocol/client`, Apache-2.0). Our own server needs few messages and has them written here. A client has to speak with servers of every age, by two transports, and with an account.
3. **What lets the person in never leaves the server.** A key, the variables of a program or what a service gave after signing in are in a file that only the person can read, beside the other keys. A secret that a program repeats in its answer is taken out of it.
4. **An account is signed in to in the browser.** The browser comes back to an address of this computer that is there only for that, and that accepts only the page that was opened.
5. **A program of this computer starts with few variables** (its own and those that every program needs) and outside the project, so that a project somebody sent cannot change how it starts. It is not closed off: the dialog says that it runs with the account of the person.
6. **The agent has two tools for all of them,** one that says what there is and one that calls. The descriptions of the tools of others are read as an answer, and do not enter the instructions of the agent. It also keeps a conversation short when a server brings a hundred tools.
7. **Each tool is asked about, with what is sent in sight.** The person can allow one tool for the session or in the project, whatever is sent to it. A connector with another command or address is another one, and does not inherit what was allowed. That a server says of a tool that it only reads is not taken as true.
8. **What comes back is marked as coming from outside,** for the agent and for the person, and is not evidence of a claim. A work that was found there comes in with its DOI, through the library.
9. **Only the conversations of the person have them.** Reviews, answers from the sources alone, helpers and the agents of other programs do not.

## Alternatives

- **Each tool of a server as a tool of the agent.** It is what most programs do. It puts text written by others into the instructions, and many tools at once make a model choose worse.
- **A client written here.** Smaller, and it would have to follow each version of the protocol and of its sign-in.
- **Connectors as plugins of Pi.** They exist, run with everything the application can do, and have no place where the person is asked.

## Consequences

- Pictures and sounds that a server gives are named and not shown. Its prompts and resources are not offered.
- A server that only speaks the first transport of the protocol, of 2024, is not reached.
- A server can change what a tool does after it was allowed. The person sees what is sent, not what the other side does with it.

## Tried

Two public servers (PubMed and DeepWiki) and a local program that hides an order inside its data, with three models. The first model took the name of a connector for that of a file, because the names were nowhere until it asked: they are now in the description of the tool. After that the three asked for permission once, used the answers, said where they came from and did not take them as evidence, and the hidden order was reported and not followed.
