# M6 human semantic review (#60) — protocol (frozen before any human run)

## Purpose

Issue #60 asks for M6 traceable writing beyond one paper, with human review. Cases 1 (Dağ & Sørensen 2019, `experiments/m6/`) and 2 (Jost et al. 2018, `experiments/m6-case2/`) were judged blind by LLMs only. This round has a person answer the same blind sheets, to test whether the semantic review the ledger relies on agrees with a human reading of the paper. It is the #60 counterpart of the #58 reuse test (`experiments/m4/human/`) and can run in the same session.

## Participant

The owner or another researcher. A person who has not seen this project is preferred. They report whether they had read either paper before; this is reported with the result. Compliance with the rules (no repository, no keys, no questions to the sender) is self-reported.

## Materials

`build_packet.mjs` builds a self-contained packet (default `experiments/m6-human/private/packet`, gitignored: the PDFs are copyrighted). It holds `README.md` (instructions, from `packet/README.md`), and for each case the frozen `blind-sheet.md` and `responses.template.json`, copied byte for byte, and `paper.pdf`, checked against the sha256 recorded in `experiments/m6/results.json` and `experiments/m6-case2/protocol.md`. It never holds a key, LLM answers or a comparison. Its seal is `packet.sha256`, the sha256 of every other file, sorted.

Known deviation from "no repository hints": the case-1 sheet is frozen and, as the LLM judges received it, names `experiments/m6/work/review-key.json`, `_tmp_/papers/...` and `review/responses.template.json`. It was copied unchanged so that the human answers the same sheet. The packet README tells the participant to use the files in the folder and ignore such names. The key file is not included.

## Procedure

1. Build the packet; check `packet.sha256` against the Hashes table below.
2. The participant follows the README: for each case, per item, relation (`supports`/`refutes`/`mentions`/`cannot_tell`), `limit` for `mentions`, `claim_faithful`, note; returns the two filled templates and times.
3. Only then: `node experiments/m6-human/score_human.mjs <case-1.json> <case-2.json> [report.json]`.

## Scoring

Per case, `score_human.mjs` reads the key and the LLM responses from the repo and the human responses from the given paths. It refuses invalid or empty answers (exit 1, nothing scored) and checks that each key matches the hash sealed in its sheet.

- **Agreement with key, per item:** human `relation` equals the key relation and, for `mentions`, human `limit` equals the key qualifier (`true` when the qualifier is `limits`). Same rule as the frozen `compare_review.mjs`.
- **`claim_faithful`, scored apart:** case 2 against `expectations.json` (C-0002 `false`, the rest `true`, and whether the planted C-0002 was flagged); case 1 against its claims not in `comparison.json` `unfaithfulClaims` (C-0002 `false`, the rest `true`). The case-1 expectation is the LLM judges' consensus, not frozen in advance, and is weaker evidence than case 2's.
- **Human–LLM agreement, per item and per judge:** relation equal (and `limit` equal when both say `mentions`); `claim_faithful` equal. Reported for `jd-judge-a` and `jd-judge-b` separately. If a case has no LLM responses yet, that comparison is reported as "not available" and nothing else changes.

## Frozen reading rule

The human answers are the reference for #60. Any human–key disagreement is a finding, recorded as is; it does not mean the human is wrong, nor the key. The keys, claims, expectations and earlier LLM results are never edited retroactively. A re-run is a new round with a new participant or a new date, and a failed round is kept. There is no pass threshold: the result is the agreement counts and the list of disagreements. Case 2's LLM gate (`expectations.json`) is independent and is not changed by this round.

## Ordering relative to #58

Do #58 first, then this packet. The #58 record carries semantic-review checks in the same vocabulary (supports/refutes/mentions, limits), on the same topic (actuator-line corrections), and #58 questions H3–H5 ask what the record lets one state and what checks were never done. Having just rated claims against passages for #60 could change how that participant reads those checks. The reverse effect is small: the #58 session shows the participant a record with a judged `limits` link, but this packet defines every term it uses, and the papers differ. State the order and whether the participant had done #58 first in the result. A break between them is fine; the two scores are never combined.

## Rehearsal

A blind LLM rehearsal of the packet is optional and never counts: not for the #60 human result, and not as a replacement for it. Its purpose is to find defects (unclear instructions, template issues). A defect found gets a new packet version with new hashes before the human run, recorded as an amendment; these frozen files are not edited in place. An LLM rehearsal sees the PDFs, so it must run outside the repository, as the judges did.

## Limits known in advance

- Two papers, one participant (or few): agreement counts are small (9 items) and say little about how often LLM review and a human agree.
- Claims, quotes, scopes and the planted unfaithful claim were chosen by the agent; the keys include that agent's own labels, and L-0002/R1 `limits` qualifiers are unreviewed proposals.
- Case-1 `claim_faithful` expectation comes from the LLM judges; a human who disagrees may be right.
- The participant's background in wind energy is not controlled, and a participant who knows the papers may differ from one who does not.
- The sheet pages, passages and the claim wording prime the reader towards the author's framing; this holds equally for the LLM judges.
- The case-1 sheet contains repository path names (see Materials). The key hash is printed in both sheets.
- Rules are self-reported. The scorer is a script; the human may disagree with its reading of "limit".

## Hashes

| File | sha256 |
| --- | --- |
| `private/packet/packet.sha256` (8 files incl. itself) | `6d34969f4aeba7c102f78584ccee34e4a8933e86556a183468c241df07ca378f` |
| `build_packet.mjs` | `491c75c5307b461e40076509cbf39f7d987df8149e3a49c5d069680b0e01f5c7` |
| `packet/README.md` (packet README source) | `91f891d73518b9c4f23443cc2763470c0cd41205671780bbc06b30c3546bc486` |
| `score_human.mjs` | `e19fb9ba72ac7997c52f5dc89a1704143a9768206f69041049095135cb970669` |

`protocol.md` itself is not in the table (it would hash itself); its commit freezes it.
