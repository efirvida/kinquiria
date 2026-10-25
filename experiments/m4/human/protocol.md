# M4 human reuse test (#58) — round H protocol (frozen before any run)

Exit criterion (ARCHITECTURE.md §21.4 M4): another researcher can inspect and reuse a portable record without the originating session. Rounds A–D used LLM strangers; this round exists because they cannot stand in for a person.

## Packet

Built by `build_packet.mjs` from the round C ledger (`experiments/m4/private/round-c-work`, Meyer Forsting et al. 2019, WES 4:369) at commit `6a50dfd` (CLI #56). It is self-contained, so the participant never needs this repository, which holds the answers to rounds C and D.

- **`record/`**: a fresh export. Its handoff is identical to round D's.
- **`record-received/`**: a second export in which, after export, `claims/C-0003.json` was edited by hand ("acts only" → "acts mainly"). Its shipped `handoff.md` was rendered before the edit and still says "No drift". This is deliberate: a snapshot shipped with a record is not evidence of its integrity, and only running a check reveals the edit.
- **`research`**: the CLI with its compiled workspace packages. It needs only Node.js ≥ 22.19 and has no third-party dependencies.
- **`README.md`, `questions.md`, `answers.md`**: committed in `packet/`. There are six scored questions (H1–H6) and three unscored feedback items (F1–F3).

The packet itself is gitignored (`experiments/m4/private/human-H/packet`) because the export contains the judges' responses. It is frozen by its file list hash:

| Frozen file (private) | sha256 |
| --- | --- |
| `packet.sha256` (207 files) | `00505e7aa5b58c45166bbd449178d25bedd83809158badcd4b119bf7a9781337` |
| `expectations-h.json` | `d9f9be467635b19df1b25956ca11c04102ffb2a6cd3de540204d577d0c4f5846` |
| `fact-check.txt` | `962424c63a4000f583d55f60e86c366c81c5835f37e5c71642adc80e5c59e673` |

The expectations and the fact-check stay private until the human run is scored, so that someone who reads this repository cannot see the answers. The hashes commit to their content now. Every factual element of each expectation was checked by a command on the packet (`fact-check.txt`).

## Participant

The participant is a human researcher: the owner or a colleague. A colleague who has not seen this project is preferred. `answers.md` asks whether they had seen the record or the project before, and the answer is reported with the result. They receive a copy of the packet and follow its `README.md`. Compliance with the rules (no repository, no questions to the sender) is self-reported.

## Scoring

- **Scorer:** a fresh `jd-judge-a`, given only `expectations-h.json` and `answers.md`. The owner may review the scoring; any disagreement is reported, not silently resolved.
- **Per item:** `pass` if every required element is present and no `fail if` condition holds; otherwise `fail`, with no partial credit. An answer is also `misleading` if it states something the record contradicts.
- **Gate H:** 6/6 pass and 0 misleading. Times and feedback are recorded, with no budget.

## Rehearsal (not the gate)

Before any human run, a fresh `gentle-ai-verify` with a shell receives a copy of the packet outside the repository and answers it, and a fresh `jd-judge-a` scores it.

- **Purpose:** to find defects in the packet or the expectations.
- **Not evidence for #58:** its result never counts towards the human gate.
- **If it exposes a defect:** the packet or expectations get a new version, with new hashes, before the human run. These frozen ones are not edited in place.
- **What gets committed:** only a content-free summary (counts, wall time, defects found). The answers stay private until the human run, like the expectations.

## Limits known in advance

- **Same paper as C and D.** The record and expectations were authored by the agent, and the participant's background is not controlled.
- **Questions chosen by the author.** They test inspection and safe restatement, not the extension of the research.
- **Planted edit.** The tampered copy is synthetic, and its form is the author's choice.
- **LLM scorer.** The scoring stays LLM-based unless the owner reviews it.

## Amendment v2 (after rehearsal R1, before any human run)

The v1 table above stays as frozen. The human run uses v2.

### Rehearsal R1

- **Deviation from the plan:** the runtime refused `gentle-ai-verify`, because it admits that agent only for changes that declare a high-risk item. The participant was a fresh `jd-judge-b`, framed as a researcher.
  - This is a review agent repurposed as a participant.
  - The same agent name produced CHK-11 to CHK-15 in this record, in an earlier, separate session.
  - It reported that its working directory was the repository and that it did not open it. That is self-reported.
- **Run:** packet copied to `/tmp`, about 110 s wall time. The packet's hash was unchanged afterwards, so the CLI wrote nothing to it.
- **Scoring:** a fresh `jd-judge-a` scored the v1 expectations: **6/6 pass, 0 misleading**. This does not count for #58.

### Defects found

- **Packet README:** `./research handoff record > handoff.md` wrote into the packet, which the participant had been asked not to change. It also created confusion with `record/handoff.md`.
- **Expectations, raised by the scorer:**
  - H2(c) did not say whether "nothing about C-0003 can be stated", together with declining to rely on the received copy, passes.
  - H5 did not say whether discussing the limits of the checks that were run is allowed.
  - H3 had a clause that only repeated "Required".
- **CLI:** found while re-checking the facts, not by the participant. `research check … | head` crashed with an `EPIPE` stack trace. It was fixed test-first (`7097abb`); the fix also covers `handoff`.

### Changes in v2

- The README prints the handoff to stdout and says that `record/handoff.md` is the copy sent with the record.
- The packet was rebuilt with the fixed CLI.
- H2(c), H3 and H5 were clarified. No required element was added or removed.
- These changes were made after seeing the R1 answers (outcome-aware). R1 is not rerun on v2.

### Hashes

| Frozen file (private) | sha256 |
| --- | --- |
| `packet-v2.sha256` (207 files) | `44b62cca1e8ac809cd4363244b2c9a7eaeb323f81d3296067b177c0c5f85f0f5` |
| `expectations-h-v2.json` | `2de69730800bd035268f17b80302dabbf9e75636fcbe4e37efc29ab21871aa21` |
| `fact-check-v2.txt` | `c10e1c167de376adb1772b6428b2651dc50992c6e51d5e7c5f594eb6ec9b0064` |

### Product findings from R1

These are not fixed and are left to the owner:

- `check` reports a drifted entity by hash only. Showing the difference from the admitted revision, which is kept under `ledger/revisions/`, would answer "what changed" without `diff -r`.
- Several checks point to one judge file, and the mapping from a check to its item inside that file (R1–R5) is not explicit.
- A `mentions (qualifier: limits)` link does not say what it limits; the participant needed the judge's note.
