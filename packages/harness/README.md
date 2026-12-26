# @kinquiria/harness

Everything the agent needs to work on a project: its tools, their descriptions, the helper roles, and the
services behind the tools (retrieval, PDF text, discovery and review stores). It also resolves the
application's own folders.

It is a Pi package: `package.json` has a `pi` section that lists the extensions, prompts and skills the
runtime loads.

## Layout

| Path | What it holds |
| --- | --- |
| `extensions/*.js` | The tools, grouped by subject (`ledger.js`, `library.js`, `discover.js`, `write.js`, `workspace.js`, ...). Plain JavaScript that the runtime loads; each registers tools whose work is done by a function of `src/`. |
| `src/*-tools.ts` | The functions behind the tools, typed and unit-tested without a model. |
| `src/manifests.ts`, `src/registry.ts`, `src/exposure.ts` | The description of every tool (cost, limits, whether it writes) and the lazy exposure: the model searches the descriptions and enables the tools it needs. |
| `src/proposals.ts`, `src/write-tools.ts`, `src/record-tools.ts` | Changes that the agent proposes and a person decides; writes to the record, always behind a confirmation. |
| `src/delegation/` | Handing a piece of work to a helper: its instructions, model, limits and what comes back. |
| `agents/` | The six helper roles: scout, reader, analyst, writer, reviewer, judge. |
| `lenses/` | The six angles of a panel review. |
| `prompts/`, `skills/` | Prompt templates and one skill (literature review). |
| `publisher-profiles/` | How to find the full text on each publisher's site (YAML). |
| `schemas/` | JSON Schemas of `project.yaml` and of a publisher profile. |
| `src/pdf*.ts`, `src/lowfi-*.ts` | Text and layout of a PDF with pdf.js, without external programs. |
| `src/retrieval-service.ts`, `src/embedding-*.ts` | Retrieval over the libraries; the optional embedding model, run in a worker thread. |
| `src/discover-*.ts`, `src/systematic-*.ts`, `src/review-*.ts` | The stores of searches, systematic reviews and panel reviews. |
| `src/project*.ts`, `src/app-folders.ts` | Reading `project.yaml`, migrating an old project, and the application's folders. |
| `docs/` | Notes on delegation, the prompt templates and the skill. |

## Rules that the tools keep

- A tool never changes a file of the person directly. It records a proposal, or asks for a confirmation
  that shows the change.
- A tool reads and writes only inside the project and the libraries it selected; paths are confined, and
  `.kinquiria/` is refused to the file tools.
- A tool result is small: ids and one line per hit. The model asks for the content it needs.
- A helper never sees the conversation. It gets a task, a closed list of tools and a token limit.

## Entry point

`@kinquiria/harness` (`src/index.ts`) for the server; the runtime loads `extensions/`, `prompts/` and
`skills/` through the `pi` section of `package.json`.

## Tests

```sh
pnpm --filter @kinquiria/harness test
```

This runs the unit tests of `src/`, of `src/delegation/`, and of the extensions (`extensions/*.test.mjs`),
which load each extension into a fake runtime. No test calls a model.

## Read next

- [Adding an agent tool](../../docs/guides/adding-an-agent-tool.md)
- [ARCHITECTURE.md: the agent](../../ARCHITECTURE.md#the-agent)
- [Environment variables: the agent](../../docs/reference/environment-variables.md#the-agent)
