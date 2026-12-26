# Environment variables

Every variable the code reads, grouped by who would set it. None is required to run the application.

A person normally configures Kinquiria in Settings. The variables exist for development, tests, isolated
runs and automation.

## Where the application keeps its files

Read by `packages/harness/src/app-folders.ts`.

| Variable | Effect | Default |
| --- | --- | --- |
| `KINQUIRIA_HOME` | One folder that holds both the configuration and the data. Use it to run without touching your own set-up. | not set |
| `KINQUIRIA_CONFIG_HOME` | The configuration folder (settings, providers, credentials, Electron's state). Wins over `KINQUIRIA_HOME`. | `~/.config/kinquiria` on Linux |
| `KINQUIRIA_DATA_HOME` | The data folder (libraries, environments, downloaded programs, recent projects). Wins over `KINQUIRIA_HOME`. | `~/.kinquiria` |
| `KINQUIRIA_CREDENTIALS` | The file of provider keys. | `secrets/credentials.json` in the configuration folder |
| `XDG_CONFIG_HOME` | Standard on Linux: the parent of the configuration folder when it is an absolute path. | `~/.config` |
| `APPDATA` | Standard on Windows: the parent of the configuration folder. | |

What is in each folder: [Files on disk](project-layout.md#the-applications-own-folders).

## Starting the application

Read by `packages/workbench-app/src/main/` and the server's entry points. `pnpm ui` sets the first three
from its arguments (`packages/workbench-app/scripts/run.mjs`).

| Variable | Effect |
| --- | --- |
| `WORKBENCH_PROJECT` | The project folder to open at start. The `--project <dir>` argument wins. Without either the application opens on Welcome. |
| `WORKBENCH_REGISTRY` | The libraries registry file. Its folder then also holds the configuration, the data and the list of recent projects, which isolates a run. Default: `libraries.json` in the data folder. |
| `WORKBENCH_AGENT_SCRIPT` | A recorded agent script (JSON) to replay instead of a model. `pnpm ui --agent` points it at `packages/workbench-server/src/fixtures/agent-demo.json`. |
| `WORKBENCH_TEST` | `1` keeps the window hidden. Set by the tests. |

## Literature providers

| Variable | Effect |
| --- | --- |
| `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `NCBI_API_KEY` | Optional keys: a higher rate limit. |
| `IEEE_XPLORE_API_KEY`, `SCOPUS_API_KEY`, `WOS_API_KEY` | Required to search IEEE Xplore, Scopus and Web of Science. `SCOPUS_API_KEY` is also the Elsevier key for full texts. |
| `SPRINGER_OA_API_KEY`, `CORE_API_KEY` | Keys of two sources of open-access full texts. |
| `KINQUIRIA_MAILTO` | A contact address sent to OpenAlex, Crossref and Unpaywall, as they ask. Overrides the address in Settings › Sources. Unpaywall is not asked without one. |
| `KINQUIRIA_CITATIONS_BUDGET` | The most requests one refresh of citation counts may send (1 to 500). Default: computed from the number of works. |

These eight key names are the only ones accepted (`CREDENTIAL_NAMES` in
`packages/discovery/src/credentials.ts`). A key comes from the environment variable of that name or from the
credentials file; a key taken from the environment is never written anywhere.

## Notebooks, environments and LaTeX

| Variable | Effect | Read in |
| --- | --- | --- |
| `KINQUIRIA_PYTHON_KERNEL` | `0` turns the notebook kernel off. `host` runs it with the computer's own Python instead of the project's environment (for development). | `packages/workbench-server/src/utility-entry.ts`, `http-entry.ts`, `server.ts` |
| `KINQUIRIA_PYTHON` | The Python interpreter used when the kernel runs on the host. Default `python3`. | `packages/workbench-server/src/kernel.ts` |
| `KINQUIRIA_PIXI` | The pixi executable. Default: pixi's own install folder, then `PATH`, then the one the application downloaded. | `packages/workbench-server/src/environments.ts` |
| `PATH` | Where `latexmk`, the TeX engines, `bibtex` and `biber` are looked for. | `packages/workbench-server/src/manuscript-build.ts` |

The build sets `TECTONIC_CACHE_DIR`, `BIBINPUTS` and `BSTINPUTS` for the programs it starts; they are not
settings.

## Search by meaning

| Variable | Effect | Default |
| --- | --- | --- |
| `KINQUIRIA_EMBEDDINGS_DIR` | The folder of the embedding model. | `models/embeddings` in the data folder, when it exists |

Without a model, retrieval works by words only and says so.

## The agent

Read through `envSetting` (`packages/harness/src/env.ts`): each is `KINQUIRIA_<NAME>`, and the older name
`GS_<NAME>` is still accepted.

| Variable | Effect | Default |
| --- | --- | --- |
| `KINQUIRIA_CHILD_TOKEN_CAP` | The most tokens one piece of handed-over work may use. | `40000` |
| `KINQUIRIA_MAX_THINKING` | The highest thinking level a helper may raise itself to: `low`, `medium` or `high`. | `medium` |
| `KINQUIRIA_ENGRAM_URL` | The address of the agent's memory service (Engram, ADR-0024). | `http://127.0.0.1:7437` |
| `ENGRAM_HTTP_TOKEN` | The token for that service, if it needs one. | not set |
| `KINQUIRIA_UI_STATE` | A JSON file that says what the person has in front, for the agent's context when the tools run outside the application. Inside the application this is passed in memory. | not set |
| `KINQUIRIA_GENTLE_PI`, `KINQUIRIA_CODE_MODEL`, `KINQUIRIA_CODE_THINKING` | For handing programming work to a separate coding agent (`packages/harness/src/delegation/code.ts`): its installed path (absolute), the model and the thinking level. | none, a built-in model name, `low` |
| `KINQUIRIA_GROUNDING_WORKSPACE`, `_LEDGER`, `_LIBRARY`, `_NOTES`, `_PROPOSALS` | Set by the code delegation for the process it starts, so that process can read the project. Not for a person to set. | |
| `KINQUIRIA_LIBRARY_REGISTRY`, `KINQUIRIA_LIBRARY_ROOTS` | Set by the server for the agent's tools: the registry file, and the library folders outside the project that a tool may read (separated like `PATH`). | |

## Diagnosis

| Variable | Effect |
| --- | --- |
| `KINQUIRIA_TRACE_FULLTEXTS` | A file to which the decisions of a full-text download are appended: which sites were tried and what they answered. No headers and no cookies are written. The download module itself (`packages/discovery/src/acquire.ts`) reads the older name `GS_TRACE_FULLTEXTS`. |

## Tests only

| Variable | Effect |
| --- | --- |
| `UI_RENDERER_DIR` | The built renderer the UI tests serve. Default `packages/workbench-app/dist/renderer`. |
| `PARITY_SHOTS` | A folder: the parity gate saves a screenshot of the application and of the mockup for every pair. |
| `PARITY_HEIGHT` | The height of the viewport for the parity gate. |
| `SHOTS`, `SHELL_SHOTS`, `BT_OUT`, `NB_OUT`, `NC_OUT`, `T92_SHOTS` | A folder: individual specs save screenshots there for a person to look at. |
| `KINQUIRIA_PACKAGED` | The packaged application that `tests/ui/src/packaged.spec.ts` drives. |
| `KINQUIRIA_TECTONIC_BIN`, `KINQUIRIA_TECTONIC_CACHE` | A real Tectonic and its package cache, for the server's tests that build a real PDF. Without them those tests are skipped. |
| `KINQUIRIA_LTEX_TIMES` | A file where the grammar checker's real test writes its timings. |
| `KINQUIRIA_TEST_TECTONIC_RELEASE`, `KINQUIRIA_TEST_PIXI_RELEASE`, `KINQUIRIA_TEST_LTEX_RELEASE` | Point the download of a managed program at a local stand-in, so no test reaches the network. |
| `KINQUIRIA_LIVE_PROJECT`, `KINQUIRIA_LIVE_VISIBLE`, `KINQUIRIA_LIVE_SETTLE`, `KINQUIRIA_LIVE_RPC_FIRST`, `GS_LIVE_TRACES` | Options of the hand-run scripts in `tests/live/`. |

The UI test configuration sets `KINQUIRIA_HOME` to a new temporary folder for every run.

## Checking this list

```sh
rg -o --no-filename "process\.env\.[A-Z_0-9]+|\benv\.[A-Z][A-Z_0-9]{3,}" packages tests scripts \
  -g '*.ts' -g '*.tsx' -g '*.js' -g '*.mjs' -g '*.cts' -g '!**/dist*/**' -g '!**/node_modules/**' | sort -u
rg -n "envSetting\(" packages -g '!**/dist*/**' -g '!**/node_modules/**'
```
