# M4 R1 product findings
Objective: fix the three product findings of the M4 rehearsal R1 (`experiments/m4/human/protocol.md`, "Product findings from R1"), each test-first.
Branch: `feat/m4-r1-findings`, delivered as two PRs: (A) S1 drift diff, `feat/m4-r1-drift-diff`; (B) S2 and S3, which share `handoff.ts`, `feat/m4-r1-handoff-items`. Authorization: owner handoff `odd/handoff-system-ready.md` (front 3). Frozen M4 records, packet, hashes and builders were not touched, regenerated or rebuilt; all fixtures are synthetic and live inside the tests.

## Specs

- **S1 — drift diff.** For each `content-hash-mismatch` whose admitted bytes exist under `ledger/revisions/<aa>/<hex>.json`, `research check` prints a capped line diff between them and the live file. Missing or non-intact admitted bytes are stated instead. `check` stays read-only and keeps its exit codes; `--json` carries the diff.
- **S2 — check → judge item.** The handoff states, per check, which item of the evidence file it corresponds to, or that none is recorded.
- **S3 — `limits` qualifier.** The handoff (Markdown and JSON) states what a `limits` link limits: the claim (id, text), the passage and page, who declared it, and the qualifier note when recorded.

## Tasks

- **T1** | S1 | test-first | done — see L1
- **T2** | S2 | test-first | done — see L2
- **T3** | S3 | test-first | done — see L3

## Log

- **L1 — drift diff.**
  - **RED.** `drift-diff.test.ts` (stub returning `[]`): 7 failures in ledger, e.g. `prefixes removed and added lines…` actual `[]`, expected `['  4','- 5','+ five','  6']`; `caps the output…` actual `0`, expected `5`. CLI: 3 failures, e.g. `The input did not match /^- {3}"text": "a claim",$/m` with the output being the hash-only line `drift content-hash-mismatch claims/C-0001.json: live bytes (sha256:…) differ from the last admitted revision (sha256:…)`.
  - **GREEN.** `packages/ledger/src/drift-diff.ts` (`lineDiff`: common head/tail trimmed, hand-written LCS, context 2, cap 40 with `… N more lines`; `describeDrift`: reads `ledger/revisions`, checks the retained bytes hash to the admitted hash). `DriftReport.admittedByteHash` set only in the `content-hash-mismatch` push of `FileLedger.check()`. CLI prints the lines under the finding and adds `diff` in `--json`. Ledger 145/145, CLI 19/19.
  - **Tests.** `drift-diff.test.ts`: `lineDiff` ×4, `describeDrift` ×3. `cli.test.ts`: `prints a line diff…`, `says the admitted bytes are missing…, and stays read-only`, `includes the diff in the JSON result`; the existing read-only test still passes.
  - **Limits.** Text diff of whole files, no word-level diff. Above 4M LCS cells the changed stretch is shown as one replacement. A reappeared deleted file has no admitted bytes and prints no diff.
- **L2 — check → item.**
  - **Finding in the data.** Real checks (`experiments/m4/round-c/build_record.mjs`) record `evidence` as a bare path to the judge's responses file. The item (R1–R5) appears only inside the free-text `reason` ("R1: judge says …"), not in any field. Parsing `reason` would be guessing, so it was not used.
  - **Decision: new optional field.** `CheckRecord.evidenceItem?: string`, validated non-empty when present (`packages/core/src/checks.ts`). Additive only. No contract JSON schema describes check records (`event.schema.json` lists entity kinds only), so none changed; the CI schema job covers `*.schema.json` files that were not edited. Existing records, including the frozen M4 ones, do not carry it, so their handoff says `item: none recorded` until a new check records one.
  - **RED.** Core: `accepts an evidence item next to the evidence pointer and rejects an empty one` — actual `[]`, expected `['$.evidenceItem']`. Ledger: `states which item of the evidence file each check corresponds to…` — `item: 'R3'` missing from `{ path: 'judge.json', included: false }`.
  - **GREEN.** `AppliedCheck.evidence.item`; Markdown `evidence: <path> — item R3 (…)` or `— item: none recorded (…)`. Core 46/46.
  - **Limits.** The handoff cannot tell which item a legacy check meant.
- **L3 — `limits`.**
  - **RED.** `says what a limits link limits…` — `limits` undefined on the statement limitation, expected `{ claimId: 'C-0001', claimText: 'BEM predicts thrust' }`.
  - **GREEN.** `LinkReport.limits` and `qualifier.note`; statement limitations gain `limits`, `page`, `note`. Markdown: `limits claim C-0004 ("claim"): "relative only", page 9, declared by agent-x — note: …`. The existing statement expectation was widened by `limits` (intended shape change).
  - **Limits.** Real records have no qualifier note (`{ value, by }` only); the note is read when a future record adds `qualifier.note`. The claim is the one the link belongs to; it is not inferred from the passage.
