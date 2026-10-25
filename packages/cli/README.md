# @gentle-science/cli

The `research` command: check, hand off and build an existing record without
writing code (#56). It never writes to a ledger; creating or changing a record
still goes through the package APIs.

## Run it

From a built checkout (`pnpm install && pnpm typecheck`):

    node packages/cli/dist/bin.js <command> [options]

## Commands

| Command | Does | Exit 1 when |
| --- | --- | --- |
| `research check [ledger] [--json]` | Lists drift and conflicts | Any drift or conflict |
| `research handoff [ledger] [--library dir] [-o file] [--json]` | Prints the handoff (Markdown or JSON) | Integrity is not ok; the handoff is still produced |
| `research build <template> --out dir [--ledger dir] [--library dir] [--artifact-root dir]` | Writes `manuscript.md`, `build-manifest.json`, `refs.bib` and figures | Any placeholder cannot be resolved; each problem is printed |

- `ledger` defaults to the current directory.
- Exit 2 means a usage error, or a directory without `ledger/journal`. That
  check runs before anything is opened, so a wrong path is never turned into
  an empty ledger.
- `--library` is the directory that holds `sources/<id>.json`. The handoff
  defaults to `<ledger>/library`; `build` has no default and cites nothing
  without it.
- Pandoc is not invoked. Convert `manuscript.md` yourself (see
  `packages/writing`, `pandocArgs`).

## Limits

- For a drifted entity, `check` prints a line diff (`-`/`+`, capped at 40 lines) between
  the admitted revision kept under `ledger/revisions/` and the live file, or says the
  admitted bytes are not available. `--json` adds the same lines as `diff` on that finding.
- `handoff` and `build` rebuild the ledger's disposable index (`ledger/index/`).
  The rebuild is byte-stable when nothing changed. `check` writes nothing.
- No npm release (#19). Not wired into Pi.
