# M4 human reuse test (#58) — preparation
Objective: a packet a human researcher can use with only Node.js, frozen scoring, and a blind rehearsal that finds packet defects before a person spends time on it.
Branch: `feat/m4-minimal-cli` (local). No push/PR: the remote destination, operation and credential have not been authorized.

## Specs

- **S1 — Authorized.** Owner: "por favor trabaja en modo desatendido basado en tus propias recomendaciones", after I recommended either push/PR or preparing #58. Remote work stays out (the global rule needs explicit destination, operation and credential), so I am preparing #58 locally.
- **S2 — Self-contained.** The participant never needs this repository, because it holds the answers to rounds C and D. The packet ships the CLI and two exports, one of them with a planted edit.
- **S3 — Frozen before any run.** Expectations are fact-checked by command and kept private until the human run is scored. Their sha256 is committed.
- **S4 — Rehearsal is not the gate.** A blind LLM stranger tests the packet; its result never counts for #58.

## Tasks

- **T1** | S2,S3 | parent | done — `experiments/m4/human/` (builder, packet texts, protocol), private packet, expectations and fact-check; hashes in `protocol.md`
- **T2** | S4 | parent + fresh subagents | done — R1 6/6 and 0 misleading (not #58); packet and expectations v2 (L2)
- **T3** | S1–S4 | owner | blocked — waiting for the human run: needs a participant and the private packet-v2

## Log

- **L1** — Frozen v1 in `79b3e66`. Every expectation was fact-checked by command on the packet. The packet hash proves that a participant's `check`/`handoff` writes nothing.
- **L2** — Rehearsal R1, with details in the `protocol.md` amendment.
  - **Deviation:** the runtime refused `gentle-ai-verify`, so the participant was a fresh `jd-judge-b`.
  - **Result:** a fresh `jd-judge-a` scored 6/6 pass, 0 misleading. Wall time was about 110 s, and the packet was unchanged afterwards.
  - **Defects found:** a packet README line that wrote into the packet, and ambiguity in the expectations for H2(c), H3 and H5.
  - **CLI defect:** the fact re-check found an `EPIPE` crash with `| head`. RED came from a spawn test, closing stdout, that showed the stack trace. GREEN was 16/16, 3 times in a row. Typecheck 0, lint baseline (`7097abb`).
  - **v2:** the packet was rebuilt with the fixed CLI and the expectations clarified after seeing the answers (outcome-aware). R1 was not rerun.
  - **Product findings (not fixed):** the drift diff, the mapping from a check to its judge item, and the meaning of a `limits` qualifier.
- **Slice boundary.** Owner authorized push and two stacked PRs. The split keeps the history as is, because the protocol cites `6a50dfd` and `7097abb`:
  - **(1) CLI #56**, branch `feat/m4-minimal-cli`: `af0cbb6`, `6a50dfd`. It is about 520 lines, over the 400 budget; the CLI and its tests are one work unit and would not split cohesively.
  - **(2) #58 preparation**, branch `feat/m4-human-reuse-prep`, based on (1): `79b3e66`, `7097abb` (the CLI `EPIPE` fix found during that preparation), `33496ad` and this note.
