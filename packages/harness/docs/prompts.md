# Prompts

Planned harness prompt templates begin at **M2 bibliography**, after M0a/M0b and M1. **No prompt enforcement or scientific capability is implemented here.**

The epistemic contract draws on evidence-first research reporting, but prompts cannot guarantee scientific correctness. Future ledger validation and review must have explicit scope:

| Rule | Intended record or check | Limitation |
|---|---|---|
| Evidence before fluency | Versioned `EvidenceLink` and locator validity result | A resolving locator does not establish semantic support |
| State exactly what was checked | Separate locator validity, semantic support, execution reproduction and methodological assessment | No global scientific `verified` |
| Record failures and uncertainty | `pass`, `fail`, `inconclusive`, `not_run` with reasons and revision binding | Missing work is not a pass |
| Retain counterevidence | Support/refutation relations and unresolved disagreements | Withdrawing support does not prove falsity |
| Distinguish proposals from execution | Actual executed code, inputs/outputs, dependencies/environment and review profile | Reproduction does not establish methodological validity |

Record reviewer exposure and limitations; agent agreement does not guarantee independence. Changed dependencies require reassessment. Temporary results need explicit durable promotion, decoupled from Pi sessions. Declare file/network/secret/resource permissions before execution.

See [ADR-0001](../../../docs/decisions/0001-scoped-versioned-checks.md) and the [M0 protocol](../../../odd/tasks/srh-m0-spike.md). Existing skeleton types/schemas need later alignment; these prompt plans are not proof of enforcement.
