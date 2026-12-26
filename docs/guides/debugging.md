# Running and debugging

How to start the application from source, run it in a browser with the developer tools, see what the server
and the agent did, and get past the problems that come up most.

## Run the desktop application

```sh
pnpm install
pnpm ui                       # build everything, then open on Welcome
pnpm ui path/to/project       # open a project folder
pnpm ui --no-build            # start what is already built
pnpm ui --agent               # replay a recorded agent script; no model is called
pnpm ui --help
```

`pnpm ui` runs `packages/workbench-app/scripts/run.mjs`: it builds the application, installs Electron's
binary the first time, and starts Electron.

The same by hand:

```sh
pnpm --filter @kinquiria/workbench-app build
WORKBENCH_PROJECT=path/to/project pnpm --filter @kinquiria/workbench-app start
```

There is no watch mode. After changing code, build again and restart; `tsc --build` and Vite only redo what
changed.

## Run without touching your own data

Settings, libraries and the list of recent projects are kept in two folders of your home
([Files on disk](../reference/project-layout.md#the-applications-own-folders)). To leave them alone:

```sh
KINQUIRIA_HOME="$(mktemp -d)" pnpm ui
```

Everything the application would keep goes to that folder. Work on a copy of a project, not on a project you
care about, when trying a change that writes.

## Run in a browser

The interface also runs in an ordinary browser, talking to the server over HTTP on the loopback. This is
what the UI tests use, and it gives you the browser's developer tools: elements, console, network and the
React tools.

```sh
pnpm --filter @kinquiria/workbench-app build
node packages/workbench-server/dist/http-entry.js \
  --project path/to/project \
  --static packages/workbench-app/dist/renderer
```

It prints one line, for example `{"origin":"http://127.0.0.1:41873","token":"..."}`. Open:

```text
<origin>/index.html#token=<token>
```

| Add to the address | Effect |
| --- | --- |
| `?theme=dark` or `?theme=light` before the `#` | Forces a theme. |
| `?lang=es`, `?lang=en`, `?lang=pseudo` before the `#` | Forces a language for that load. `pseudo` shows text that is not translatable. |

Other options of `http-entry.js`: `--registry <file>` (the libraries registry) and `--agent-script <file>`
(replay a recorded agent, for example `packages/workbench-server/src/fixtures/agent-demo.json`).

What differs from the desktop application: there are no native file dialogs, so opening and creating a
project, and choosing files from the computer, are not available. Stop the server with Ctrl+C.

## See what happened

| What | Where |
| --- | --- |
| Errors of Electron's main process and of starting the server | The terminal from which you started the application. There is no log file. |
| Errors of the interface | The browser console, in browser mode. The desktop window has no menu and no shortcut for the developer tools. |
| A request and its answer | The network panel, in browser mode: every call is one `POST /rpc`; events arrive on `/events`. |
| What the agent did in a conversation | `.kinquiria/sessions/<id>.log.jsonl` in the project: one JSON object per step, with the tool calls the interface summarises. |
| Why a full text was not downloaded | Set `KINQUIRIA_TRACE_FULLTEXTS=/some/file`: each site tried and its answer is appended there. |
| The history of the research record | `.kinquiria/ledger/ledger/events.jsonl` in the project. `node packages/cli/dist/bin.js check path/to/project/.kinquiria/ledger` reports drift and broken links. |
| A LaTeX build | The files of the build are under `.kinquiria/build/` in the project; the manuscript view shows the log and the problems parsed from it. |

An error that reaches the interface as `internal error` hides the real message on purpose (the protocol
never sends it). Reproduce it in a test of the service, or call the method through the dispatcher in a
test, to see the exception.

## Debug one test

```sh
# one unit test file of a package (compiled first)
pnpm --filter @kinquiria/ledger exec tsc --build
node --test packages/ledger/dist/engine.test.js
node --test --test-name-pattern "drift" packages/ledger/dist/engine.test.js
node --inspect-brk --test packages/ledger/dist/engine.test.js     # attach a debugger

# one UI test, with a visible browser or the inspector
pnpm --filter @kinquiria/ui-tests exec playwright test src/ledger.spec.ts --project=light --headed
pnpm --filter @kinquiria/ui-tests exec playwright test src/ledger.spec.ts --project=light --debug
```

More in [Testing](testing.md).

## Useful switches

| Variable | Effect |
| --- | --- |
| `KINQUIRIA_HOME` | An isolated folder for settings and data. |
| `KINQUIRIA_PYTHON_KERNEL=0` | Starts without the notebook kernel. |
| `KINQUIRIA_PYTHON_KERNEL=host` | Runs the kernel with the computer's `python3` (or `KINQUIRIA_PYTHON`) instead of the project's environment. |
| `WORKBENCH_AGENT_SCRIPT` | Replays a recorded agent. |

All of them: [Environment variables](../reference/environment-variables.md).

## Common problems

**The window shows an old interface.** `dist/renderer` is stale. Run `pnpm ui` without `--no-build`, or
build `@kinquiria/workbench-app` again.

**UI tests fail in odd ways while you work.** Do not build while the Playwright suite runs: the tests serve
`packages/workbench-app/dist/renderer`, and a build replaces it under them.

**`Cannot find module .../dist/index.js`.** A package was not compiled. Run `pnpm typecheck` once; it builds
every package in order.

**Electron does not start after `pnpm install`.** Its binary is downloaded by a separate step:
`pnpm --filter @kinquiria/workbench-app setup:electron`. `pnpm ui` does this by itself.

**No display (a server, a container).** On Linux, start Electron with `--ozone-platform=headless`; the
Electron tests do this.

**The agent cannot run commands on Ubuntu 24.04 or later.** Commands run inside a sandbox made with
bubblewrap, and these systems forbid unprivileged user namespaces by default. Everything else in the
application works. *Settings › Permissions › Show how to fix it…* gives the two commands that allow bubblewrap
and no other program (an AppArmor profile). To allow every program instead, until the next restart:

```sh
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

This relaxes a protection of the system for every program, not only for Kinquiria: prefer the profile.

**Search by meaning is not offered.** No embedding model is installed. Retrieval then works by words and
says so.

**The notebook says there is no environment.** The kernel runs in the project's Python environment, which
is made with pixi. For development only, `KINQUIRIA_PYTHON_KERNEL=host` uses the
computer's Python.

**A manuscript does not build.** The build needs `latexmk`, Tectonic or a TeX engine on `PATH`. The
application can also download Tectonic when you ask it to.
