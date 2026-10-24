# Pi tools to set provider keys and search (ADR-0008, ADR-0010)
Objective: an agent can search the eight providers with the owner's keys, without a key ever passing through the model.
Branch: `feat/harness-discovery-tools` (on the connectors, #105). `harness` now depends on `discovery`.

## Decision: how a key is set
A tool whose argument is the key would put the secret in the transcript and send it to the model provider. So `discovery_credentials` takes only `action` and a credential `name`. For `set` it opens a dialog (`ctx.ui.input`) where a person types the value; the value goes straight to an owner-only file (`$GENTLE_SCIENCE_CREDENTIALS`, else `$XDG_CONFIG_HOME` or `~/.config` under `gentle-science/credentials.json`, mode 600, outside any workspace). Without an interactive session it refuses and names the environment variable to set instead. Environment variables take precedence. `status` shows set/unset and the source, never a value. **Limit:** Pi's dialog does not mask what is typed.

## Specs
- **S1** `credentialAction({action: status|set|clear, name?})`: unknown names refused; cancelled or invalid input stores nothing and the error never contains the value; `clear` leaves no trace in the file.
- **S2** `searchProviders({query, providers?, limit?, yearFrom?, yearTo?, requestBudget, workspace?, savePath?})`: `requestBudget` required, integer 1 to 50, shared by the whole search; unknown provider and unreadable query refused before any request; returns per-provider coverage, at most 100 summaries (title, authors, year, DOI, arXiv id, provider id) through the library adapters, adapter problems, `exhaustive: false`; keys come from the environment or the file and are not in the result. With `workspace` and `savePath` (inside the workspace) the raw run is kept for later ingestion.
- **S3** Tools `discovery_credentials` (`destructiveHint`) and `discovery_search` (`openWorldHint`), both inactive until described; manifests `lit.search` and `lit.credentials`.

## Not done
No search was run against a live provider and no key was used; a real keyed run is the next observation. Admitting results to a library (a write path) is a separate unit. `OPENALEX`/`Crossref` get `mailto` from `GENTLE_SCIENCE_MAILTO` if set.

## Log
- **RED**, container: `src/discovery-tools.test.ts(7,10): error TS2305: Module './index.js' has no exported member 'credentialAction'` (a first RED attempt gave syntax errors because my removal was sloppy; redone properly).
- **GREEN**, container: harness 99/99.
- Full suite, container: all packages 0 failures, typecheck clean, lint 4 warnings and 2 infos.
- **Observed on Pi 1.4.0, no model**: `discovery_credentials` (623 B) and `discovery_search` (1435 B) register inactive with the other nine capability tools; startup still declares only `capability_search` (452 B) and `capability_describe` (321 B).
- **Not observed**: a person typing a key into Pi's dialog; a model calling either tool; any live provider.
