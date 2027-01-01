# Contributing

Thank you for looking at Kinquiria. This page says how to set it up, how to check a change, and what a pull
request must show. [ARCHITECTURE.md](ARCHITECTURE.md) says how the code is organised.

## If you do research and do not write code

You can still help a great deal:

- **Tell us how you work**: what you do by hand every week, what a reviewer always asks you, what your field
  does differently. Use the form "An idea, or how you work".
- **Try it on something small** and tell us where you got lost.
- **Tell us when it is wrong**, above all if it said that something was checked and it was not.
- **Translate it**, or correct a translation ([guide](docs/guides/translations.md)).

[Open an issue](https://github.com/efirvida/kinquiria/issues/new/choose). Issues are public: do not include
unpublished data or the text of a paper under review.

## Ways to help that are not code

| What | Where |
| --- | --- |
| Report something that failed or was not true | The form ["Something does not work"](https://github.com/efirvida/kinquiria/issues/new?template=2-problem.yml) |
| Try a package on Windows or macOS | A [release](https://github.com/efirvida/kinquiria/releases/latest), then the form ["Trying a package on Windows or macOS"](https://github.com/efirvida/kinquiria/issues/new?template=8-package-trial.yml) |
| Correct a translation, or ask for a language | [Translations](docs/guides/translations.md#if-you-are-not-a-programmer) |
| Correct or write a page of the manual, a tutorial or a guide | The site's repository, [kinquiria-web](https://github.com/efirvida/kinquiria-web/blob/main/CONTRIBUTING.md) |
| Tell how you use it in an investigation | The form ["How I use it (a use case)"](https://github.com/efirvida/kinquiria/issues/new?template=7-use-case.yml) |
| Propose a method of research it should support | The form ["An idea, or how you work"](https://github.com/efirvida/kinquiria/issues/new?template=1-idea.yml) |
| Ask a question | [Discussions](https://github.com/efirvida/kinquiria/discussions) |

The website says the same for people who do not use GitHub every day:
[kinquiria.vercel.app/contribute](https://kinquiria.vercel.app/contribute).

## Languages

Issues, pull requests and discussions may be written in English, Spanish or Portuguese. Code, commit
messages and the documents of the repository stay in English, so that everyone can read them.

## Prerequisites

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 22.19 or newer (CI runs 22 and 24) | everything |
| pnpm | 11 (`packageManager` in `package.json` pins the exact version) | everything |
| Git | any recent | everything |
| Chromium for Playwright | installed by a command below | the UI tests |
| Python 3 | optional | the tests of the notebook kernel |
| pixi | optional | making real Python environments from the application |
| LaTeX (`latexmk`, Tectonic or an engine) | optional | building a real PDF from the application |
| Poppler, bubblewrap | optional | the tests of the Poppler reader and of the command sandbox |

Development happens on Linux, and the tests run there. Packages for Windows and macOS are built by GitHub
and are tried much less: trying one and saying what happened is itself a wanted contribution (see
[Ways to help that are not code](#ways-to-help-that-are-not-code)).

## Set-up

```sh
git clone https://github.com/efirvida/kinquiria.git
cd kinquiria
pnpm install
pnpm ui            # build and open the application
```

`pnpm ui` fetches the Electron binary the first time. To fetch it yourself:
`pnpm --filter @kinquiria/workbench-app setup:electron`.

## Commands

All from the repository root.

| Command | What it does |
| --- | --- |
| `pnpm typecheck` | Compiles every package with `tsc --build --force`. |
| `pnpm test` | Runs the unit tests of every package. |
| `pnpm lint` | Biome: lint and format check (`biome ci .`). |
| `pnpm format` | Biome: rewrites files to the format. |
| `pnpm test:ui` | The Playwright suite, in light and dark. Long: see below. |
| `pnpm ui [folder] [--agent] [--no-build]` | Builds and opens the application. `--agent` replays a recorded agent session, with no model. |

### One package

Every package has `typecheck` and `test` scripts. A package's tests compile it first.

```sh
pnpm --filter @kinquiria/ledger test
pnpm --filter @kinquiria/workbench-server test
pnpm --filter @kinquiria/workbench-app test
pnpm --filter @kinquiria/workbench-app build     # tsc and the Vite build of the renderer
```

The unit tests use Node's own test runner (`node:test`). Test files sit beside the code as `*.test.ts`
(in `workbench-app` they are in `test/`). To run one compiled test file:

```sh
pnpm --filter @kinquiria/ledger typecheck
node --test packages/ledger/dist/claims.test.js
```

### The UI tests

The suite is in `tests/ui`. It drives the built renderer in headless Chromium against a real server over
loopback HTTP, with no model and no network, once in the light theme and once in the dark one.

```sh
pnpm --filter @kinquiria/ui-tests exec playwright install chromium     # once
pnpm --filter @kinquiria/ui-tests exec playwright test src/library.spec.ts
pnpm --filter @kinquiria/ui-tests exec playwright test src/library.spec.ts --project light
pnpm --filter @kinquiria/ui-tests exec playwright test -g "part of a test title"
```

The whole suite takes hours on one machine, so run the specs of what you touched. A global set-up builds the
application before the first spec; do not rebuild while a run is in progress.

**The parity gate** compares every screen of the application with its mockup in `docs/design/mockups/`:

```sh
pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts
pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts -g "parity library$"
```

It fails when the application lacks a landmark, control, heading or icon that the mockup has, or has one
that the mockup lacks. `tests/ui/parity-allowlist.json` lists the accepted differences. Each entry names the
screen, the exact item, whether it is `missing` or `extra`, the decision record that allows it and a reason.
An entry that no longer matches a real difference fails the gate, so the list cannot rot. Do not add an entry
to make a test pass: fix the screen, or get the difference decided in a record first.

More in [docs/guides/testing.md](docs/guides/testing.md).

### Translations

```sh
pnpm --filter @kinquiria/workbench-app i18n:extract    # after adding or changing text of the interface or a server refusal
pnpm --filter @kinquiria/workbench-app i18n:check      # fails if the catalogs are stale or Spanish lacks a sentence
```

## Code style

Biome enforces the style (`biome.json`); `pnpm lint` must pass.

- Two spaces, lines up to 100 columns, double quotes, semicolons, trailing commas.
- Biome's recommended lint rules. A rule is silenced only on the line that needs it, with the reason
  (`// biome-ignore lint/...: why`).
- TypeScript is strict (`tsconfig.base.json`). Imports between packages go through the package's entry
  (`@kinquiria/library`), never by relative path into another package.

Conventions that a reviewer checks:

- A package does not import a package above it (see the diagram in [ARCHITECTURE.md](ARCHITECTURE.md)).
  `core` and `ledger` take no network client, no model SDK and no heavy dependency.
- A path inside a project comes from `layoutPath` / `layoutRelative` (`packages/core/src/layout.ts`), never
  from a string such as `".kinquiria/notes"`.
- A refusal the person can read is thrown with `refusal(code, "sentence with {names}", values)`; the
  sentence is a literal so that it can be translated.
- Text of the interface is written with the Lingui macros and translated to Spanish in the same change.
- One component per piece of interface. Reuse what is in `renderer/ui/` before writing a new menu, dialog
  or table.
- Third-party code is used as a package behind an adapter. Nothing is forked, vendored or patched.

## Proposing a change

1. **Behaviour: open an issue first.** Say what a person will observe, not which module will exist. "A claim
   whose passage is not found is never shown as checked" is an outcome; "add `deriveStatus()`" is not.
2. **A design decision: write a decision record.** If the change alters something
   [ARCHITECTURE.md](ARCHITECTURE.md) or an existing record states, add an ADR in `docs/decisions/` from the
   template ([how](docs/decisions/README.md#adding-a-record)).
3. **A screen: start from its mockup.** `docs/design/mockups/` is the specification of the interface. If the
   screen needs something the mockup lacks, the mockup changes first
   ([guide](docs/guides/adding-a-view-or-viewer.md)). Keys, menus, places and names are those of the program
   people already know for that task ([ADR-0109](docs/decisions/0109-what-a-person-already-knows-is-not-changed.md)).
4. **Work on a branch and open a pull request.** One pull request is one reviewable unit, with its tests
   and its documentation.

### Commit messages

[Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `refactor:`,
`test:`, `chore:`, `ci:`, with an optional scope, for example `fix(server): two saves keep their order`.
Use `!` and a `BREAKING CHANGE:` footer for a breaking change.

## What a pull request must show

- The issue it closes and the outcome a person can now observe.
- `pnpm typecheck`, `pnpm test` and `pnpm lint` pass. CI runs them on Node 22 and 24.
- A test for the behaviour whose failure you have seen. For anything that checks something, say how you
  made it fail: a check that cannot fail is not a check.
- For a change of the interface: the Playwright specs of that screen and the parity gate pass in both
  themes, and you have looked at the screen beside its mockup in light and in dark.
- `i18n:check` passes if you touched any text.
- The documentation that describes the changed behaviour is updated in the same pull request. The README
  says only what is built.

## Licence of what you contribute

Kinquiria is under the [MIT licence](LICENSE). What you contribute to this repository is under that same
licence, as [GitHub's terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#6-contributions-under-repository-license)
say for contributions to a repository. There is nothing to sign.

## Who decides, and who is named

One maintainer decides; design decisions are written as public records.
[docs/GOVERNANCE.md](docs/GOVERNANCE.md) says how. [CONTRIBUTORS.md](CONTRIBUTORS.md) says who is named and
how.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
