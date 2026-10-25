# Small fixes: deadline test race (#83), masked key dialog (#158), markdown lint (#39)

Three independent fixes. Make one logical change per item, so they can be committed separately; list in `## Observed` which files belong to which item.

1. **#83:** make the harness deadline test deterministic. Under load, the nested `AbortError` can win over the deadline's `timeout` error. Fix the code (deterministic precedence of the deadline error) if it is a code race; otherwise fix the test, and explain which. Prove it by running that test file 20 times in a row with no failure.
2. **#158:** the credential dialog does not mask the typed key. Check whether Pi 1.4.0's extension UI offers a masked or secret input. The types are in `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`; find the exact path in the worktree's node_modules. If it does, use it. If not, keep `input`, show a clear warning that the key will be visible, offer reading from the environment instead, and record the upstream gap in `## Observed`. The item "observe the real dialog with a person" stays open.
3. **#39:** give every fenced code block a language (`text` when none fits), normalise table separators, then re-enable the disabled rules in `.markdownlint.json`. Do it in one mechanical pass with a script outside the repo, and **never change a fence's content**. Verify with a markdownlint run if a binary is available in node_modules; otherwise with a script of your own, and say which. Do not touch `docs/design/mockups/**` HTML or `experiments/**/*.json`.

## Allowed edit surfaces

packages/harness/**
packages/discovery/src/**
.markdownlint.json
ARCHITECTURE.md
CHANGELOG.md
CODE_OF_CONDUCT.md
CONTRIBUTING.md
README.md
SECURITY.md
docker/README.md
docs/**
experiments/**
odd/**
packages/**
.github/**

## Common rules (every unit)

- **Read the issue first:** `gh issue view <N> --repo efirvida/gentle-science` (read only; never comment, edit or close an issue). Its acceptance criteria are the spec, together with the ADRs it cites in `docs/decisions/`.
- **Test-first** for every behaviour: record the RED, then the GREEN.
- Follow the local style of the package you edit: TypeScript in `src/`, tests next to the sources, records that are readable files, append-only, consistent with the existing `records.ts`/`catalog.ts` patterns.
- No network installs. Do not change `pnpm-lock.yaml`. No live model calls, no credentials, no network calls in tests (use the existing injectable HTTP/fakes).
- Anything that changes the scientific record needs a person's confirmation, following the existing pattern in `packages/harness/src/write-tools.ts`. The agent can ask; it cannot decide.
- New agent tools are exposed lazily through `packages/harness/src/manifests.ts` (`capability_search`/`capability_describe`), with honest `limitations`.
- Checks: `node_modules/.bin/tsc --build`; `node --test` on the packages you touched (`packages/<pkg>/dist/*.test.js`, plus `packages/harness/extensions/*.test.mjs` if harness); `node_modules/.bin/biome check .` at the repo root, which must stay at the baseline of 4 warnings and 2 infos.
- Do not commit. Fill `## Observed` in your task file with what was built, the RED and GREEN evidence, and what remains open, with issue items mapped to evidence. Return a summary of at most 1.5k tokens.

## Observed

Done by the orchestrator directly; the worker failed at startup with no tool calls.

- **#83** (`18f8441`). Cause: the deadline fires while the PDF is read. `pdftotext` is spawned with the same signal, so Node rejects with its own `AbortError`, and which error the caller saw depended on timing. Fix: in both the library (`extractPdfClaims`) and the tool's outer deadline (`extensions/evidence.js`), when the deadline fired and the caller did not cancel, the deadline's error is rethrown. RED: deterministic with `timeoutMs: 1`, which gave `AbortError: The operation was aborted`, exactly as reported, at both the API and the tool level. GREEN: the evidence tests run 20 times in a row with no failure; harness 251/0.
- **#158** (`571573a`). Pi 1.4.0 has no masked input: `ExtensionUIContext.input(title, placeholder, {signal, timeout})`, and pi-tui's `Input` has no mask option. The dialog now says plainly that the typed value will be visible, and offers the environment variable instead. Test-first (RED: wrong wording). **Still open:** observing the real dialog with a person, and the upstream gap. The workbench's own settings (ADR-0013 decision 14) are the planned masked entry.
- **#39.** The disabled rules hid 31 fences without a language and 811 table pipe-style issues (MD060 "compact"). A script outside the repo fixed both mechanically: a bare opening fence gets `text`, and table rows are rewritten as `| a | b |` with separator alignment colons kept and fence contents never touched. Verified with markdownlint-cli2 0.24 (markdownlint 0.42), installed outside the repo: MD040 and MD060 are 0, and the total is 592, the same as before the rules were re-enabled. Ignoring whitespace, the only change is the 31 `text` info strings; fence positions are unchanged in all 50 files.
  - Correction: a first commit claiming the rules "already pass" was wrong, because markdownlint-cli2 still applied the repo's `.markdownlint.json`. It was undone before any push.
  - **Finding:** the repo's own config still reports 592 other issues (mostly MD022 and MD032: blank lines around headings and lists). They are not part of #39, and markdownlint does not run in CI.
