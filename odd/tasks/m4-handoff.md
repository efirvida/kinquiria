# M4 — resumable handoff package
Objective: ARCHITECTURE.md §21.4/§21.5 M4 — another person/host resumes without the original session, with alternative branches and pending checks visible; limits visible.
Branch: `feat/m3-calibrated-figure` continued (M3 unpushed; M4 stacked on it for single PR) — delivery: single PR M3+M4 pending owner authorization; no push/PR/merge.

## Specs

- **S1** — Owner: "continua" after M3. Standing: decide without asking; agent validates itself. M4 scope chosen by the agent: `buildHandoff` over the existing ledger (`packages/ledger/src/handoff.ts`), built on `exportReadable`; no new dependencies.
- **S2** — A handoff is a deterministic, timestamp-free function of ledger state: `{integrity, questions[{coverage per dimension, open[], failed[]}], branches[], limits[]}` plus Markdown. Same state ⇒ identical bytes, on any host.
- **S3** — Pending is visible, never summarized away: per claim/evidence-link × dimension, `not_run`, `inconclusive`, `stale` (history exists but none applies to the current revision) go to `open`; `fail` goes to `failed`. No global `verified` anywhere (ADR-0001).
- **S4** — Branches: `decision` entities with `base` form alternative-attempt groups; status `chosen|discarded|open`; discarded branches are listed with rationale, never dropped (§13.4).
- **S5** — Integrity first: `ledger.check()` drift/conflicts are embedded; if non-empty, `integrity.ok=false` and Markdown leads with it.
- **S6** — Cold-start proof: export with `exportReadable` to a fresh directory, open with a new `FileLedger`, build the handoff, assert deep equality with the original's handoff and that the Markdown names every open check and every branch. Cross-host/cross-user claim is limited to "fresh directory, fresh process object"; no real second host/user tested.
- **S7** — Limits disclosed in the package: no semantic review of content, branch convention is a default reversible, no merging of attempts, no real second host.

## Tasks

- **T1** | S2–S5,S7 | parent, test-first | done — RED (missing module) → GREEN 4/4; biome clean
- **T2** | S6 | parent | done — cold-start test: exportReadable to fresh dir + new FileLedger ⇒ deepEqual handoff and identical Markdown
- **T3** | S1–S7 | parent + suites | done — pnpm test core 45/ledger 77/library 154 pass, typecheck 0, lint 0 (1 pre-existing warning); no independent verifier run

## Log

- **L1** — Started after M3 close (a57db6b+). Ledger exposes `exportReadable`, `check`, `checks`, `checkCoverage`, `indexedEntities`; revisions are entity byteHash.
- **L2** — Done. `packages/ledger/src/handoff.ts` (+4 tests). Limits: open checks listed only for dimensions with ≥1 recorded check on the question (others only as not_run counts); only fresh directory/ledger object tested, no second host/user; branch convention is decision.base; no CLI/Pi command wired; agent-authored tests, no independent verification. Not pushed.
