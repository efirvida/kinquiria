# M6 human semantic review (#60) — preparation
Objective: a self-contained packet and frozen scoring so a person can answer the same blind sheets the LLM judges answered, for both M6 cases, and be compared with the keys and with the two LLM judges. Modelled on the #58 packet.
Branch: `docs/m6-human-packet` (local worktree). No push/PR, no remote work, no LLM run.

## Specs

- **S1 — Frozen material is read-only.** Nothing under `experiments/m6/`, `experiments/m6-case2/`, `experiments/m4/` changes. The sheets and templates are copied byte for byte.
- **S2 — Self-contained, no answers.** The packet has no key, LLM answers or comparison. PDFs are hash-checked and gitignored (copyrighted).
- **S3 — Scored by a script that reads, never writes, the repo.** `score_human.mjs`; case-2 LLM responses may not exist yet and the comparison is then "not available".
- **S4 — Human answers are the reference; disagreements are findings.** Nothing is edited retroactively; rehearsal never counts.
- **S5 — Order.** #58 first, then this packet (see `protocol.md`).

## Tasks

- **T1** | S1,S2 | done — `experiments/m6-human/build_packet.mjs`, `packet/README.md`; packet built
- **T2** | S3,S4 | done — `score_human.mjs`, tested on synthetic answers in `/tmp`
- **T3** | S4,S5 | done — `protocol.md` with hashes
- **T-human** | S1–S5 | pending: owner run — needs a participant (after #58), the private packet, and `score_human.mjs` afterwards

## Log

- **L1** — Built the packet: 8 files (README, packet.sha256, per case sheet + template + PDF). Both PDF hashes match the recorded ones. No key/comparison/responses file; grep for key relations, qualifiers, link ids and judge names finds nothing.
- **L2** — Deviation noted: the frozen case-1 sheet mentions `experiments/m6/work/review-key.json`, `_tmp_/papers/...` and `review/responses.template.json`. Kept byte-for-byte so the human answers the same sheet; the packet README says to ignore such names. Case 2's sheet has none.
- **L3** — `score_human.mjs` verified with synthetic answers: all-correct gives 4/4 and 5/5 with human–LLM 4/4 for case 1 and "not available" for case 2; an erroneous set gives 2/4 and 4/5 with the planted claim not flagged; a null `claim_faithful` is refused (exit 1). Synthetic files stay in `/tmp`.
- **L4** — The case-1 `claim_faithful` expectation is the LLM consensus (no frozen expectation exists), so it is weaker than case 2's.
- **L5** — An earlier packet build had an example in the README containing `"relation": "mentions"`; the example was changed and the packet rebuilt before hashing. Old builds were moved to `/tmp`.
- **L-parent — Rebased onto the case-2 results (2026-10-23).** On top of the case-2 judge responses, `score_human.mjs` with synthetic key-copying answers (written to `/tmp`, then deleted) reports case 1 4/4 and case 2 5/5 with the human–LLM comparison now available for both judges (5/5 each). The packet itself was not rebuilt: `sha256sum -c packet.sha256` gives 7/7 OK and `packet.sha256` still hashes to `6d34969f…378f`. Superseded packet builds and the judges' PDF copies in `/tmp` were deleted. Delivery: shipped in one PR together with the case-2 results (two commits), so that a single push lands both.
