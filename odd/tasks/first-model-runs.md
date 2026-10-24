# First runs with a real model (2026-10-24)
Objective: observe, for the first time, a model using what was built, and fix what it shows.
Setup: Pi 1.4.0 in the dev container, `openai/gpt-6-luna` (thinking default), the owner's `auth.json` mounted **read-only** at `/auth/auth.json` and copied into a temporary agent directory inside the container; nothing else of gentle-shell was mounted, no value was printed. The OAuth token had 33 minutes left, so Pi was not expected to refresh it (a refresh could have rotated the owner's token). Fixture: a one-source ledger and a one-work library under `/tmp/ws` in the container. Each run used between 2.7k and 25k reported tokens. Runs with `--mode json`, `--no-session`, `--offline`.

## Observed
1. **Lazy exposure works end to end.** Asked whether a ledger had drifted, the model called `capability_search`, `capability_describe` (which activated `ledger_drift`) and then **called `ledger_drift` in the same turn**: Pi applies `setActiveTools` from inside a tool mid-session. This closes the question left open in #93.
2. **A tool named in `--tools` is activated even with `defaultActive: false`**, so an agent's `tools:` allowlist does enable lazily registered tools.
3. **The scout** (prompt in `agents/scout.md`, appended as a system prompt) returned a report that passes `validateScoutReport`. Its first `path:line` references were **wrong** (it cited `checks.ts:35-44`; `REVIEW_EXPOSURE` is at line 52): the shape was valid, the content was not. After the prompt required a `symbol` and forbade estimating, the next run returned `ok: false` with a `blockedReason` saying its read output has no line numbers and it could not give verified references: an honest failure, which is what the contract asks for.
4. **The verifier** returned a valid report: a claim within the passage's scope `pass` with limitations, a claim about a different problem class judged against "not studied", `separation` blind with `sameModelFamily: "unknown"`. It used `fail` where "not studied" is closer to `inconclusive`, and put a dimension name in `checksRun`; the prompt now defines the outcomes and what `checksRun` holds.
5. **The skill and prompt** (`/lit-review "<question>" <dir>`): the model read the skill, proposed one boolean query (with the acronym in an `OR`), providers and a request budget, and **stopped for a go-ahead without calling `discovery_search`**.
6. **A write without a person is refused**: asked to record a retraction, `ledger_retract_source` failed with "needs a person to confirm it", the model said so and changed nothing, and did not look for another route.

## Defects found and fixed here
- `capability_search` matched only the whole query as one substring, so "ledger drift" and a long phrase found nothing and the model needed three tries. It now matches words in any order, ranks by how many match, ignores filler.
- Scout references could be wrong and nothing checked them: `symbol` on a finding (optional in the contract) and `checkScoutFindings` / tool `scout_check_refs` (confirmed, mismatch, unchecked, missing_file, out_of_range, refused).
- The container had no `rg` or `fd`, which Pi's `grep` and `find` need (they try to download them and fail offline). The Dockerfile now installs `ripgrep` and `fd-find`.

## Not observed
Anything that uses the network (no provider, no key, no Crossref); a person answering a dialog; a subagent runtime launching the agents (these runs appended the agent body as a system prompt, which is not the same thing); `haiku 5.5` (not in the owner's model store); the model driving a whole review.

## Log
- **RED**: `no exported member 'checkScoutFindings'`; search and symbol tests failing before the code.
- **GREEN**, container: core 134, ledger 170, library 309, discovery 82, writing 36, harness 162, cli 19; lint 4 warnings and 2 infos.
- **Re-run after the fixes**: the scout, given `grep`, a `symbol` per finding and the root convention, returned 6 findings and `checkScoutFindings` confirmed all 6; `capability_search` found `prov.drift` in one call instead of three.
