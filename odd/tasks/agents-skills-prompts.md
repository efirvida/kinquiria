# Agents, skill and prompt (first set)
Objective: the first postures and the literature-review path, written against tools that exist.
Branch: `feat/harness-agents-skills-prompts`.

## What is here
- `agents/scout.md`: read-only; tools are the read tools plus the read-only ledger and library tools; returns the scout report (`findings` as `path:line`, under 8000 bytes, a failure with `blockedReason`, judges nothing).
- `agents/verifier.md`: no write tool; judges per check dimension and revision; mechanical `locator-validity` via `evidence_verify_locator`, `semantic-support` as its own judgement with `inconclusive` preferred to a guess; declares `separation` (`sameModelFamily: "unknown"` when it was not told); never says a claim is verified; does not write, the parent records its judgements after a person confirms.
- `skills/literature-review/SKILL.md`: nine steps over the real tools, with the rule that **the ledger and library record no chain position**; every network step carries a request budget; relevance and promotion stay with the person.
- `prompts/lit-review.md` (`/lit-review <question> [library-dir]`): starts the skill and waits for a go-ahead before any network search.
- `README`s moved to `docs/agents.md` and `docs/skills.md` so no loader can read them as an agent or skill (the same defect as the prompts README, #88).
- `extensions/resources.test.mjs` checks the shape: names equal files, no write tool is granted to either agent, the report keys and the unverified rule appear in the prompts, the skill names the tools it uses.

## Observed
On Pi 1.4.0 in the container, without a model, `get_commands` lists `lit-review` (prompt) and `skill:literature-review` (skill), and no README.

## Not observed
- That any subagent runtime **loads the agents**: Pi core has no subagents and ignores `pi.subagents.agents`; the Pi Subagents extension is not in the container.
- That a child process honours the `tools` allowlist for tools registered inactive (`defaultActive: false`): the agents are told to enable tools with `capability_describe`.
- That a model follows these prompts, returns JSON that passes the validators, or reports a failure honestly. Prompts written without a model are hypotheses until run.

## Log
- **RED**: 5 failures in the new shape test before the files existed.
- **GREEN**, container: harness 116/116; lint 4 warnings and 2 infos. One test regex of mine was wrong (`does not write` vs the prompt's `do not write`); fixed in the test.
