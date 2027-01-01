# Documentation

Start with the [README](../README.md) for what Kinquiria is and how to run it, then
[ARCHITECTURE.md](../ARCHITECTURE.md) for how it is built and [CONTRIBUTING.md](../CONTRIBUTING.md) for how
to work on it.

## Guides

Step-by-step instructions for a common change. Each one names the real files and follows an example that
is already in the code.

| Guide | When you need it |
| --- | --- |
| [Adding a server method](guides/adding-a-server-method.md) | The interface needs to read or change something on disk. |
| [Adding a view or a viewer](guides/adding-a-view-or-viewer.md) | A new screen, a change to one, or a viewer for a kind of file. |
| [Adding an agent tool](guides/adding-an-agent-tool.md) | The agent should be able to do something new. |
| [Adding a file format](guides/adding-a-file-format.md) | Files should recognise and open another kind of file. |
| [Adding a literature provider](guides/adding-a-literature-provider.md) | Searching another database of papers. |
| [Translations](guides/translations.md) | Adding text to the interface, correcting Spanish, adding a language. |
| [Testing](guides/testing.md) | Which tests exist, how to run and write them. |
| [Debugging](guides/debugging.md) | Running from source, browser mode, traces, common problems. |

## Reference

| Page | What it lists |
| --- | --- |
| [Packages](reference/packages.md) | Every package: purpose, dependencies, entry file, tests. |
| [Project layout](reference/project-layout.md) | The files of a project on disk and of the application's own folders. |
| [Protocol](reference/protocol.md) | How methods and events are declared and checked, and the families of methods. |
| [Environment variables](reference/environment-variables.md) | Every variable the code reads. |
| [Measurements](reference/measurements.md) | How well the search finds what it is asked for, and how to repeat it. |
| [Glossary](reference/glossary.md) | The words of the product and what they mean in the code. |

## Decisions

[`decisions/`](decisions/README.md) holds the decision records (ADRs): why each important choice was made,
what was rejected, and whether it is built.

## Governance

[GOVERNANCE.md](GOVERNANCE.md) says who decides and how a decision is proposed.

## Design

[`design/mockups/`](design/mockups/) holds the static HTML mockups. They are the specification of the
interface: the application imports their stylesheets, and a test compares each screen with its mockup.
[`design/tokens.css`](design/tokens.css) defines the colours and sizes;
[`design/identity.md`](design/identity.md) describes the visual identity and the layout of the workbench.

## Per-package notes

Each package has a short `README.md` beside its code: [core](../packages/core/README.md),
[formats](../packages/formats/README.md), [ledger](../packages/ledger/README.md),
[library](../packages/library/README.md), [discovery](../packages/discovery/README.md),
[writing](../packages/writing/README.md), [compute](../packages/compute/README.md),
[driver](../packages/driver/README.md), [harness](../packages/harness/README.md),
[workbench-server](../packages/workbench-server/README.md),
[workbench-app](../packages/workbench-app/README.md), [cli](../packages/cli/README.md), and the
[UI tests](../tests/ui/README.md).
