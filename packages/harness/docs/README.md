# Helpers, prompts and skills

Notes for contributors on three folders of this package. For the package as a whole, read its
[README](../README.md); for how a session runs, [ARCHITECTURE.md](../../../ARCHITECTURE.md#the-agent).

## Helpers

The agent can hand a piece of work to a helper. Each file of `agents/` defines one: its instructions, its
complete list of tools and the extensions that provide them. `src/delegation/helpers.ts` reads the file when
the work starts.

| Helper | What it does | What it may change |
| --- | --- | --- |
| `scout` | Looks for things and answers with places (`path:line`) | Nothing in the record. A search and its suggestions are kept |
| `reader` | Takes data out of papers and files, each value with its quotation and place | Nothing |
| `analyst` | Calculations, scripts and notebook cells in the project's environment | Notebooks and scripts; the person allows each change and each run |
| `writer` | Writes from the ledger, with no new claims | Only through `writing_build` |
| `reviewer` | Judges evidence, method and calculations, per dimension and revision | Nothing |
| `judge` | Compares the reports of the reviewers; never decides which is true | Nothing; it has no tools |

Rules that the code keeps:

- **A closed list of tools.** A helper has the tools of its file and no others, and none can hand work on. It
  is a list of tools, not a sandbox of the operating system.
- **Only its brief.** A helper gets no part of the conversation, no global context files and no skills. The
  brief must say everything: the question in full, the inputs with their hashes, what may be changed and what
  to return.
- **A report with a schema.** The shape of each report is in `packages/core/src/subagent.ts`, at most 8,000
  bytes. `ok` means that the task was completed, never that a result is right. An invalid report goes back
  once, to the same session; a second invalid one ends the work as failed.
- **Limits.** 15 minutes of work, five turns of a model at a time among all helpers, and
  `KINQUIRIA_CHILD_TOKEN_CAP` tokens (40,000 by default; three times that for `reader`). Some helpers may raise
  their thinking level, up to `KINQUIRIA_MAX_THINKING`, and the application records it.
- **No silent repeats.** The same brief to the same helper is refused, unless the person approved it.
- **Models are the person's choice**, one row for each kind of work in Settings
  ([ADR-0078](../../../docs/decisions/0078-seven-roles-and-one-setting-for-each.md)). A chosen model that cannot
  be reached stops the work with the reason; no other takes its place.

A **panel** (`review_panel`) gives the same brief to two to five reviewers who do not see each other's reports,
nor the reasons of the author. The judge then maps where they agree and differ. Each review is recorded as a
separate check, after one confirmation from the person; agreement between models is not a verdict. The files of
`lenses/` hold the questions a reviewer answers, and the dimension each one fills. See
[ADR-0012](../../../docs/decisions/0012-orchestrator-postures-and-subagent-runtime.md) and
[ADR-0079](../../../docs/decisions/0079-an-important-result-is-reviewed-by-a-panel.md).

The runtime is `src/delegation/`: `service.ts` (the rules above), `sessions.ts` (work with tools, in a session
of its own) and `nested.ts` (work without tools, as calls to the model). Its tests use a stand-in for the model.

## Prompts

`prompts/` holds templates that a person can start by name. They suggest a way of working; they are not a fixed
sequence, and nothing records a position in them.

| Prompt | Arguments | What it starts |
| --- | --- | --- |
| `/lit-review` | `<question> [library-dir]` | A literature review with the skill below. It waits for the person before searching the network. |
| `/draft` | `<research-dir> <template-path> <output-dir>` | A draft written from the ledger, then a panel on its fidelity, then the person. |
| `/audit-claim` | `<claim-id> <revision> <research-dir>` | A panel on one revision of one claim, and its checks for the person to confirm. |

## Skills

A skill is text that says how to reason over tools that already exist; it adds no code. There is one,
[`literature-review`](../skills/literature-review/SKILL.md). Add another only when real work needs it, and keep
the rules of the records in it: the four kinds of check stay apart
([ADR-0001](../../../docs/decisions/0001-scoped-versioned-checks.md)), and a person decides what enters the
record.

## Changing one of them

- The runtime loads `prompts/` and `skills/` through the `pi` section of `package.json`. This folder, `docs/`,
  is loaded by nothing.
- A tool added to a helper needs its extension in the same file, and a reason in the pull request: it widens
  what that helper can do.
- Run `pnpm --filter @kinquiria/harness test`.
