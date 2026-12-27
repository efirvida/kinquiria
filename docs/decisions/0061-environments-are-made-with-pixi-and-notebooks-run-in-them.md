# ADR-0061 — Environments are made with pixi, notebooks run in them, and what is not built is drawn

**Date:** 2026-11-04
**Status:** Accepted (2026-11-25, the maintainer asked to close the notebook ADRs; built and verified). History: Proposed (builds ADR-0048, ADR-0049 and ADR-0050, which are the maintainer's decisions)
**Implementation:** `packages/workbench-server/src/environments.ts` (the service), `server.ts` (the kernel gate), `kernel.ts` (the interpreter is named each time a process starts); the views `views/notebook/FirstEnvironment.tsx` and `views/environments/EnvironmentsShell.tsx`. Tests: `environments.test.ts`, `tests/ui/src/environments.spec.ts`, the parity pairs `notebook-first-use` and `environments`.
**Supersedes:** the host-Python default of [ADR-0044](0044-local-python-kernel-for-the-notebook.md)'s amendment of 2026-11-04.
**Related:** [ADR-0042](0042-execution-environment-and-isolation-provenance.md); [ADR-0048](0048-person-creates-the-environment-on-first-use.md); [ADR-0049](0049-first-use-environment-proposal-not-built.md); [ADR-0050](0050-notebook-opening-and-the-no-environment-screen.md); [the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification).

## Decision

1. **An environment is a pixi project in the app's data folder** (`<data>/environments/<name>/`: `pixi.toml`, `pixi.lock`, the environment in `.pixi/envs/default`, and a `meta.json` of what the person asked for). It is made with the `pixi` the person installed (found at `KINQUIRIA_PIXI`, `~/.pixi/bin` or the `PATH`); the app never downloads pixi. Every command runs with an argument list, never a shell; a name or a package that is not one is refused.
2. **The kernel runs in the project's default environment** (`<project>/.workbench/environment.json`) and, with none, `notebook.read` says `needsEnvironment` and a run is refused with the reason. There is no fallback to the host's Python (ADR-0048 decision 5). `KINQUIRIA_PYTHON_KERNEL=host`, or a fixed interpreter in the options, keeps the old behaviour for tests and development only.
3. **The notebook with no environment shows the create-environment screen** (`notebook-first-use.html`): the person names it, chooses the packages (the kernel's is required), and nothing is downloaded until they confirm. The first environment becomes the default. A failed install leaves nothing behind and says what pixi said. *Not now* shows the notebook, whose runs say there is no environment.
4. **The Environments screen lists what pixi made** (`environments.html`): the environments, the chosen one's header (Python, lock digest, creation date) and its packages as `pixi list` reports them, with a search, a channel filter and "Show all". The Kernel card, the status bar and the cell's run record name the environment, its Python and its lock digest; the sandbox reads *Environment only, no OS sandbox* (ADR-0042 amendment).
5. **Not drawn as facts:** the mockup's sample versions and sizes. pixi chooses the versions and the sizes are known only after it solves, so the proposal says *Not estimated*.

## What is drawn unavailable, and what the parity gate lists

| Element | Why |
| --- | --- |
| *Check for updates*, *More actions*, the *Lockfile* and *Runs* tabs | No method yet |
| *Updated* and *Runs* of an environment (header) | Not recorded |

The mockup draws the first-use proposal's controls unavailable (ADR-0049); they are built here, so each is listed in `tests/ui/parity-allowlist.json` as missing (the disabled one) and extra (the live one). The dock's count, the status bar's selected-cell and agent items, and the bar's *No kernel* placeholder on the Environments screen are data or composition of the bar and are listed too.

## Adding a package (environments-add.html)

The search of the Packages tab filters the installed list and, after a pause, asks conda-forge (`environments.search`: `pixi search --json` for the name and what starts with it (`q*`), then what contains it (`*q*`) only when that gave fewer than 20; the latest version of each name, at most 20, minus what the environment has; only those rows reach the app). Each row's summary is asked of api.anaconda.org, all at once, with a 3 s limit, and kept for the session once read; a row whose summary could not be read has none. *Add* opens the confirmation; confirming runs `environments.add`, which is `pixi add name=*` in the environment's folder: pixi writes `name = "*"` (the line the diff shows) and the solver chooses the version. It shares the single installation slot of creating (`creating` in the status, `environments.changed`), so a second install is refused while one runs. If pixi fails, `pixi.toml`, `pixi.lock` and `meta.json` are put back as they were (pixi leaves the manifest alone when the solve fails; this is a second guarantee). *Download* and *On disk* stay *Not estimated*: pixi reports no size before it installs. A search that fails (no network) says so in the alert under the environment's title.

## Consequences

- Creating an environment needs pixi and the network (conda-forge). Without pixi the screen says so and *Create environment* is disabled with the reason; it looks again when the window gets the focus.
- Windows: the interpreter's layout is `condaLayout` (ADR-0042), but `EnvironmentSandbox` is POSIX-only; creating works there, running a command is a later slice.
- Open: a way to create another environment and to choose the default among several; they need a mockup of the form and of the choice.

## Amendment of 2026-12-23: the application can download pixi

The maintainer decided it on 2026-12-23. It replaces "the app never downloads pixi" in decision 1 and the correction of 2026-12-08 in [ADR-0066](0066-first-version-scope.md), because the first version must not need a terminal.

- When no pixi is found, the application offers to download it. Nothing is downloaded until the person confirms; the question says what it is, its size and where it comes from.
- The version is fixed by the application and its checksum is checked before it is used, as for Tectonic. A file that does not match is deleted and the person is told.
- It is kept in the application's own folder. A pixi the person installed is used first, and is never changed.
- Without the network the screen says so.

Built on 2026-12-23 in the server: pixi 0.87.0, one asset and checksum for each platform (`pixi-tool.ts`), `environments.pixi.download` (needs `consent: true`), `.cancel` and `.remove`, and `pixi.managed` and `pixi.release` in `environments.status`. The question and its row are drawn in *Welcome* and *Settings* and in the first use of a notebook.

## Amendment of 2026-12-24: a mirror for the packages, and where the downloads are kept

- **Mirror.** [ADR-0013](0013-desktop-workbench.md) said that a filtered network needs one. `packages.mirror` is one address for this computer, never for a project: environments are shared by the projects, and a project received from another person must not choose where packages come from. It is written in the `.pixi/config.toml` of each environment before packages are added, as the mirror of `https://conda.anaconda.org`, so the pixi settings of the person are not changed and the lock keeps the public addresses. A search uses it too, and then api.anaconda.org is not asked for summaries. *Test* sends one request, when the person presses it.
- **Python and R** (2026-12-24). The form asks the language. R installs `r-irkernel` and `jupyter_client`, through which the application speaks to it, in place of `ipykernel`. Julia is not offered: IJulia is not on conda-forge. An environment that has a Julia kernel all the same is used for the notebooks in Julia. Each environment says its kernels and whether it has JupyterLab.
- **Only conda-forge.** Environments are made with it alone, so the switches for julia-forge, PyPI, CRAN and Bioconductor, which nothing read, are removed with the one for conda-forge. A record that adds another source brings its setting.
- **Downloads.** The pixi that the application downloaded keeps its packages in `downloads/packages` of the application's data folder (`PIXI_CACHE_DIR`), and *Settings › About* can delete them. The person's own pixi keeps them where it did, and the application neither counts nor deletes those files, because other programs may use them.
- **What cleaning deletes.** That folder and the LaTeX packages that Tectonic downloaded: both are downloaded again when they are needed. Environments, tools and projects are not touched, and nothing is deleted while an environment is being installed.

## Amendment of 2026-12-26: the agent suggests packages

- **The agent suggests, a person installs.** `environment_suggest_packages` records the packages, the environment (the project's own when none is named) and one sentence that says why, in `.kinquiria/package-proposals.jsonl`. It downloads nothing. The tool takes only names of conda-forge with an optional version, so a suggestion can name no other source.
- **What would change is worked out, not guessed.** pixi solves the change in a temporary copy of the manifest and the lock, with `--no-install`. The card says how many packages come and their size, which ones change version and which go, and the line of `pixi.toml`. The size on disk is not known before installing, so it is not said.
- **Accepting is the only way to install.** It uses the same installation as *Add* and *Create*, one at a time. When it fails, the environment stays as it was, the card says why, and the suggestion waits again. An environment that does not exist is made, and does not become the default.
- **A rejected set is not suggested again** for that environment: the tool answers that the person rejected it.
- *Review* is a tab of the dock only while something waits (ADR-0075), and *For you* lists each suggestion.

## Amendment of 2026-12-27: the environment goes with the project

An environment is kept on a computer, outside the project, and the project only had its name. A project that was copied, shared or opened years later said "analysis" and nothing else, so its results could not be made again.

- **The project keeps `pixi.toml` and `pixi.lock`** of the environment it uses, in `.kinquiria/environment/`. They are written when the environment becomes the project's and when a package is added to it. The environment itself is not copied: it has tens of thousands of files, for one system.
- **An environment is the project's by its lock, not only by its name.** On another computer an environment of the same name may have been made for something else. It is used when its lock is the one of the project, when it had that lock before a package was added on this computer, or when the person takes it.
- **It is made when the person says so.** The first screen of *Analysis* says what the project brings. With a lock for this system the same versions are installed (`pixi install --frozen`). For another system the same packages are installed with the nearest versions, and the screen says it before and not after. The project is not changed by being opened, so it goes back with the versions it came with.
- **What a project brings is data, not instructions.** Only the names, the versions and the addresses are read. The manifest is written again from them, so a task, an activation script or a setting of pixi never arrives. Packages must all come from conda-forge, each by its own address in the lock: anything else, such as PyPI, a folder or another server, is not made, and the person chooses the packages. A mirror is still only the computer's.
- An environment of the same name is never replaced: the one that is made takes the next free name (`fatigue-fe-2`).
- **What the agent runs uses it too.** A command that a person allows ran with the Python of the computer, so the versions it reported were not those of the project. It now runs in the environment of the project, which it can read and not write, and the question before it names that environment. The application chooses it: the model has no parameter for it. The record of the run is of kind `conda`, with the lock. A project without an environment goes on as before, with kind `none` (ADR-0042).
