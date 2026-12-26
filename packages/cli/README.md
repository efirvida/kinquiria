# @kinquiria/cli

The `research` command: three read-only operations on a ledger from a terminal. It never writes to a ledger.

```sh
pnpm --filter @kinquiria/cli exec tsc --build
node packages/cli/dist/bin.js --help
```

| Command | What it does |
| --- | --- |
| `research check [ledger] [--json]` | Compares the files of a ledger with its history and reports drift and conflicts. Exit code 1 when something is wrong. |
| `research handoff [ledger] [--library dir] [-o file] [--json]` | Writes a readable summary of the ledger: claims, their evidence and checks, what is stale. |
| `research build <template> --out dir [--ledger dir] [--library dir] [--artifact-root dir]` | Renders a manuscript template from the ledger into a folder, with its bibliography. Pandoc is not run. |

`ledger` defaults to the current directory. In a project it is `.kinquiria/ledger`. Exit code 2 means a
usage error or a directory that is not a ledger.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/bin.ts` | The executable: wires standard output and the exit code. |
| `src/cli.ts` | `main(args, io)`: parsing and the three commands, testable without a process. |

## Tests

```sh
pnpm --filter @kinquiria/cli test
```

## Read next

- [`@kinquiria/ledger`](../ledger/README.md) and [`@kinquiria/writing`](../writing/README.md), which do the work
