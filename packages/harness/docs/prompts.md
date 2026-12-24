# Research prompts

These templates suggest flows; they are not mandatory state machines and do not
certify scientific correctness. The package's system-prompt hook supplies the
short orchestration policy only when the package is loaded.

| Prompt | Arguments | Flow |
| --- | --- | --- |
| `/lit-review` | `<question> [library-dir]` | Orchestrator plans, then delegates domain exploration/extraction to scout/reader under the literature-review skill. Wait for authorization before network search. |
| `/draft` | `<research-dir> <template-path> <output-dir>` | Writer drafts from ledger with writing tools; blind fidelity `review_panel`; judge compares; then the person. |
| `/audit-claim` | `<claim-id> <revision> <research-dir>` | Blind panel of reviewers on one pinned revision; judge maps differences; each review becomes a separate CheckRecord via confirmed `ledger_record_checks`. |

The brief contract is ARCHITECTURE.md §9.3: research identity, full questions,
allowed surfaces, output contract, integrity policy, and pinned input paths and
hashes, plus task permissions. Never include the author's rationale or parent
transcript in a panel. Preserve support/refutation, uncertainty, reviewer exposure
and limitations. An input change requires reassessment, not automatic falsity.

Writer cannot introduce new claims; ungrounded requests are surfaced. Judge has
no verdict. Person-confirmed record changes are separate from drafting and
reviewing; no UI means refusal, not implicit consent. Panels are on demand for
claims that matter and final writing, never a gate on every answer.

Templates and prompt invariants have deterministic tests. These three integrated
flows have **not been run live** in this unit. See [agents](agents.md) for tools,
report contracts, continuation limits and the runtime boundary, and the
[package README](../README.md#delegation-installation-and-configuration) for setup.
