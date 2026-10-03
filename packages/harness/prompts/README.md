# Prompts

Prompt templates for the harness. Populated in **M2**.

The first prompt to land here is the **epistemic contract** — the equivalent of Feynman's `SYSTEM.md`, which is the clearest existing statement of what it means to turn a general agent into a research agent. It is rewritten rather than copied, and its rules are what the ledger enforces structurally instead of by request:

| Rule | Enforced by |
|---|---|
| Evidence before fluency | `EvidenceLink` requires a locator (§12.2) |
| Say `verified` only when you checked | Status is derived from an activity, never asserted (§24.4) |
| Record failures instead of stopping | `outcome: blocked` is first-class (§11.4) |
| Never fabricate a source | The mechanical gate rejects a locator that does not resolve (§24.4) |

See `ARCHITECTURE.md` §4.1 for what Feynman's contract does well and §4.4 for what it leaves unsolved.
