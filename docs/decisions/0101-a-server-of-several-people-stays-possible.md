# ADR-0101 — A server of several people stays possible, and is not built

**Date:** 2026-12-29
**Status:** Accepted. The maintainer asked for it on 2026-12-28: the application is personal for now, a collaborative version needs people who use it first, and getting there must not mean writing the code again.
**Implementation:** decisions 1 to 4 are built. The server of decision 6 is not, on purpose.
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 2 (the server and its protocol); [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md) (who made a reference)

## Context

The interface already asks for everything through a protocol, and runs in a browser as in the desktop application. What ties the code to one person is smaller, and some of it cannot be repaired later: a record that says only "the person" will never say which one.

## Decision

1. **The interface knows only the protocol.** It imports nothing of Node or of Electron. What only a desktop can do (choose a folder, show a file in its place) is asked in one module, which says when there is no desktop. The server imports nothing of Electron, except the file that starts it there.
2. **One place knows who acts:** `@kinquiria/core/person`. It is asked at the moment a record is written, and never kept at the start. On a computer it is the user of the system. A server would name the person of each request with `asPerson`, and nothing else would change.
3. **Every record of a person says which person.** Records that said only that it was a person, and approvals given inside a conversation, now say who. The earlier ones stay as they are: they do not say it, and nobody guesses it.
4. **What is written whole is written against the version that was read:** files, manuscripts, notebooks, notes and maps. If somebody changed it meanwhile, the second one is told and nothing is lost.
5. **What is known not to be ready**, and is not repaired while there is one person:
   - Forms that are saved whole with no version: the draft of a plan, the protocol of a review, a draft claim, an open problem, the rules and the checklist of a journal, the columns of a table, the answers to a review. The last one to save wins.
   - Methods that take a folder of this computer: opening a project, importing a folder, the place of a library, the package to deposit. In a server they would be files that are uploaded and downloaded.
   - The credentials of the models, the settings of the person and their libraries, which belong to the account of the system.
   - The transport listens only to this computer, with one key for each start. There are no accounts and no permissions.
   - Notebooks and scripts run with the account of whoever started the application. A server needs each person apart from the others.
6. **The server is not begun** until there are people who use the application and ask for it. A new unit that adds to the list of decision 5 says so there.

## Alternatives

- **To build now the accounts, the permissions and the editing by several at once.** Months of work for people who are not there, and each of them would shape it differently.
- **To do nothing until then.** The names would be missing from every record made before.
- **To carry the person as a parameter through every function.** It says the same with a change in hundreds of places, and one forgotten place writes the wrong name with no warning.

## Consequences

- The name of the account of the system is in more files of the project than before. It was already in the notes, the claims and the approvals.
- A test fails when the interface or the server takes what decision 1 forbids, or when a second place asks the system who the person is.
