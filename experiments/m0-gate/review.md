# M0 implementation review

M0 is not empirically closed. The scoped check/locator contract and real-record lineage are exercised; the missing supplied-candidate draft boundary is implemented locally. No LLM extraction capability, human reference study, or manual/system utility comparison is claimed.

## Issue review

GitHub issue bodies, states, and the #31 owner comment were read on 2026-10-18. No issue or milestone was edited by this review.

| Issue | Observed state | Current interpretation / remaining work |
|---|---|---|
| #5 Foundation & go/no-go | Open | The old derived-status exit criterion is superseded by ADR-0001/0003/0006. Round 1 revised the design; round 2 allowed cautious continuation. Children #13/#15/#16/#17/#19 now span entry-point, library, architecture, and delivery work: their existence is not an M0 implementation defect. Human-reference and full-cost utility evidence remain absent. |
| #12 Thesis spike | Closed | Superseded and exercised under the later M0 protocol. Do not restore global `Claim.status` or silently mark the original unchecked method completed. |
| #22 deriveStatus | Closed | Superseded by revision-bound, dimension-specific CheckRecords. There is no global `verified` requirement to implement. |
| #27 Real-PDF lineage gate | Open | Frozen run passed lineage, impact, bad-address rejection, wrong-page rejection, and valid control. Preserve the historical 5/7 result. Two old fail expectations conflict with the later accepted ADR-0006 rule; this does not justify changing `inconclusive` to `fail`. The draft boundary implements blocking admission separately; no historical rerun or gate closure is claimed. |
| #31 Extract claims / verify locator | Open | Added a library boundary for supplied candidates: stage under `claims/draft/`, inspect, and promote only with a matching current locator-validity `pass`. Wrong-page `fail`, nowhere `inconclusive`, and `not_run` remain drafts. Extraction backend, automatic per-candidate locator execution, capability wiring, and representative end-to-end extraction remain unimplemented. Keep open. |

## New boundary

`DraftClaims` is exported from `@gentle-science/ledger`. It accepts already supplied claim/evidence records, not a paper or an LLM request. Promotion uses `commitTransaction()` and pins the evidence-link bytes and target revision. It does not equate locator validity with semantic support or scientific validity. Existing direct ledger transaction APIs are unchanged and are not automatically gated.

The owner authorized a narrow shared-scanner change: recognizable direct `claims/draft/*.json` envelopes are not unjournaled admitted entities. Unknown draft files, ordinary orphan entities, and admitted-file changes still produce integrity findings. Drafts remain inspectable after promotion; restaging replaces the current candidate per claim ID, not an append-only extraction history.

## Evidence and limits

- Worker focused compilation/tests: 27/27 pass; scanner RED observed an unexpected draft drift finding before the fix. Initial draft tests failed because the exported interface did not yet exist, not because each individual gate was independently exercised in RED.
- Final parent workspace checks after correction: `pnpm test && pnpm typecheck && pnpm lint && git diff --check`, exit 0; core 45, ledger 103, library 154, compute 13, writing 36 (351 total). Lint reports 4 warnings and 2 informational findings; not warning-free.
- Parent public `FileLedger.check()` differential against pre-change HEAD `c4f9e45`: both probe processes exit 0, stderr empty. Prepared/recovered/valid ledger, ordinary orphan files, foreign draft files, and admitted-content drift are unchanged. Only intentional-draft findings disappear, as authorized. The first harness setup failed before running a probe because the installed TypeScript package has no transpile API; Node's built-in type transformation was used in a corrected isolated harness. Scratch copies were removed; no history-dependent test was committed.
- Native read-only assessment: high via explicit risk item 3 escalation; native assessment itself was unassessable because of untracked files. RDD is off; no native approval or receipt is claimed.
- Independent verification found one S3 blocker despite the initial 347-test suite: edited evidence could point to a different/nonexistent target while keeping the cached pin on an admitted source. One correction binds actual target kind/id to the pin; behavioral RED was 31 tests / 29 pass / 2 fail, then GREEN 31/31. After runtime quota cleanup and explicit owner authorization, independent verifier `mvef8hsm-8-9yig` rechecked only that blocker: both ID and kind mismatch probes rejected with `draft evidence target does not match the pinned target identity`. Admitted-file/journal hashes, entities, events, and transaction counts were unchanged; draft reasons persisted. Probe exit 0, stderr empty. This resolves the blocker without claiming a new full independent sweep.
- No frozen expectations/results were edited, no new PDF/LLM case was run, and no GitHub issue was closed.

## Still needed for M0 closure

The technical blocker recheck and final workspace checks are complete. Earlier startup attempts failed with EDQUOT before tests; owner-authorized cleanup removed four stale verifier scratch copies, reducing tmpfs user usage from 9507M to 1114M of 9507M and preserving the active session. No extension was disabled. This operational failure is not a passing or failing project test.

Still resolve the remaining #31 extraction/capability scope and obtain the deliberately deferred independent human references and equal-quality manual/system comparison before claiming empirical utility or reliability. More agent agreement cannot substitute for those measurements. No CI matrix, publication, issue closure, or complete M0 milestone acceptance is claimed.
