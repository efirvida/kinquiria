# Orchestrator end to end: the judge and the thinking audit (2026-10-25)

Pi 1.4.0, pi-subagents 0.82.1 and gentle-pi 4.3.0 ran in the dev container, on NaN models (`glm5.3-flash`, `qwen3.6`), at `low`/`medium` thinking. The code under test was `3004d6c`, which includes `d2ff789`: the judge runs on the first panel model, the child configuration is found after a label, and `delegate` defaults to the parent's model.

The orchestrator ran the existing runner (`run.mjs`) directly, after the worker failed twice at startup with zero tokens spent. The authorized budget was about 136k reported tokens. A parent-owned watchdog was set to kill every `pi` process at 125k; it **never tripped**.

| Case | Outcome | Reported tokens | Evidence (`results.jsonl`) |
| --- | --- | ---: | --- |
| E4 thinking audit | **PASS** | 24,546 | One launch, no repair. `thinkingRaised: [{from: low, to: medium, reason: "closer reading"}]` was collected from our audit file. |
| E3 blind panel with judge | **PASS** | 58,511 | Three launches (two verifiers and the judge) with no repair. Both reviewer files exist. `review_panel` returned `status: completed` with a validated judge report that maps the agreements of R1 and R2. The parent marker was absent from all eight child requests. |
| E6 recording | **PASS** | 0 | The verifiers' judgements were recorded as checks through the ledger API. `findings()` and `ledger_findings` report the same two `open` semantic-support findings. |
| E2 delegation (repeat) | PASS | 17,572 | A one-launch scout report. This run was used to measure the child prompt, but that measurement used the broken marker (see below). |
| E2 with the fixed marker | NOT_RUN | 0 | The runner's own budget guard refused to start the case at 100,629 reported tokens. It was not overridden. |

**Total: 100,629 reported tokens** in the runner's accounting. The watchdog's count from the same file was 100,629.

## A false positive, corrected

The observer flagged "orchestrator prompt present" with `text.includes(ORCHESTRATOR_PROMPT.split("\n")[0])`. The prompt starts with a newline, so that line is empty and the flag was **true for every request**. The rerun's note that "all children had the orchestrator prompt" is therefore unsupported; it is corrected in its README. The marker is now `"Research orchestration (ADR-0012)"`, with a test.

Separately, the orchestrator prompt is now added only when the `delegate` tool is active (children's agents do not declare it), or when `PI_SUBAGENT_CHILD=1`. The reason: pi-subagents 0.82.1 runs children in-process, so the environment variable alone cannot be relied on. This is tested with fakes; **whether children receive the prompt has not been measured live** with the fixed marker.

No credential value appears in these files: 7 credential strings were checked against 41 files, with 0 hits. The container and its temporary files were removed.
