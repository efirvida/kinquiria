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
- **T2** | S4 | parent + fresh subagents | pending — rehearsal and blind scoring
- **T3** | S1–S4 | owner | blocked — waiting for the human run, which needs a participant

## Log
