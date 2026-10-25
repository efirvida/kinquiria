# Code session with a read-only grounding pack (#186, ADR-0013 decision 17)

Done by the orchestrator directly.

## Allowed edit surfaces

packages/harness/**
odd/tasks/code-session.md

## Observed

- **Code-mode prompt** (`CODE_MODE_PROMPT`, appended when `GS_SESSION_KIND=code`): the orchestrator never writes code, gathers what the project knows with the grounding tools and delegates with `code_delegate`, repeatedly if needed, leaving gentle-pi's own discipline untouched.
- **Grounding pack** (`extensions/grounding.js`), loaded by `code_delegate` into the separate gentle-pi process (`-e`):
  - `workspace_search`, `workspace_read`, `library_retrieve`, `ledger_lineage`, `ledger_findings` and `discovery_search`, all read-only, plus `propose_change`;
  - bound to the research directory through `GS_GROUNDING_*` variables, so no tool takes a workspace parameter and the code process cannot point them elsewhere;
  - nothing registered when no research directory is bound.
  - The orchestrator already has the same tools in its own session (lazy).
- **Grounding brief** (`GROUNDING_BRIEF`, passed with `--append-system-prompt`): take equations, parameters, constants and methods from the sources and notes; cite the source and its locator; write "not found in the project's sources" instead of filling a gap from memory; record findings with `propose_change`.
- **No writes:** the pack has no ledger, library or notes writer. A finding becomes a pending proposal, and the test shows the target file is not written.
- **Settings name tasks:** the code task is configured with `GS_CODE_MODEL` and `GS_CODE_THINKING`, and the README states that the workbench names tasks, never agents.
- **Tests:** RED (module missing), then GREEN: 5 tests (brief content; `code_delegate` passes the extension, the appended brief and the bound variables; the exact read-only pack; nothing bound means nothing registered; the code-mode prompt only in a code session). Harness 308/0; biome at the baseline.

**Not done:**
- **"querying the server rather than the research files":** no workbench server exists yet, so the pack reads the research directory directly through the same read-only harness functions. When the server exists, the pack's functions are the seam to point at it.
- A live gentle-pi run with the pack (it needs a model budget).
