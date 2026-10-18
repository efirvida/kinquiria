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
- **L3** — Owner: "tu prueba M4 con los subagentes si hiciera falta". Reuse test on the real M6 record: protocol and expectations frozen in commit "docs(m4): freeze reuse-test protocol…" before any run (expectations sha256 dcf09981…dcb59) (`experiments/m4/`). Round A (baseline, fresh read-only stranger `gentle-ai-explore`, scored by `jd-judge-a`): 4/7, 1 misleading. Defects found: status-less run shown as failed, claims without a question invisible, tamper demo exported as live state.
- **L4** — Fixes in "feat(ledger): show every claim…" (delegated to `gentle-ai-worker`, parent-verified): RED 3 assertion failures → GREEN ledger 81/81; all suites, typecheck and lint exit 0; M6 case re-run with byte-identical `results.json`. Round B (fresh stranger, scored by `jd-judge-b`): 6/7, 0 misleading. **Gate fail** by the frozen 7/7 criterion: R1 (reusable sentences) failed in both rounds by reusing C-0002's refutation and leaving out the BEM/lifting-line scope. Expectations not relaxed. Limits: LLM strangers, not human, same profile, read-only, self-reported isolation, agent-written expectations, no second host.
