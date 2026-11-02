# Claude Science: cell execution, and corrections to the 2026-11-01 study

**Date:** 2026-11-02. **Artifact:** the same installed build as the
[2026-11-01 study](2026-11-claude-science-reverse-engineering.md) (bundle `0.1.63`, runtime `0.1.60-release`).
**Method:** static reading only. The product was not run. `identity/`, tokens, `.netrc`, licences and
database contents were not opened.

**Why a second pass.** The first study read the bundle through byte windows of a 13 MB one-line file: REA's
parser failed on the Bun bundle, and Wakaru was not installed. On 2026-11-02 the owner installed Wakaru:
`wakaru bun extract` took the modules out of the executable, and `wakaru --unpack=inspect` split the main
module into 2 250 readable files. Citations below are `file:line` in that unpack (`/tmp/cs-wk-unpack`, not kept
in the repository). `claude-science:N` is line N of the raw main module. `runtime/` is
`~/.claude-science/runtime/0.1.60-release/`. Tags: **[observed]** and **[inferred]**.

REA's `analyze_javascript_application` still timed out on the unpack (60 s MCP client limit), even on a
19-file subset. The REA server is now configured with `REA_WAKARU_COMMAND` and a 1 800 s timeout; a REA
pass is pending a session restart.

## 1. Corrections to the 2026-11-01 study

| Claim in the first study | Now | Evidence |
| --- | --- | --- |
| "No frontend in the binary", no visual layer | **Wrong.** The web UI ships in the runtime, not in the binary | `runtime/web-dist/index.html`, `web-dist/vendor/3Dmol-2.5.4.min.js` **[observed]** |
| A failed sandbox is not downgraded | **Overstated.** Only a seccomp failure is not downgraded; a missing capability on an ordinary host runs unsandboxed with a warning | `entry/chunk_NWc.js:323` "Running unsandboxed because sandbox.hard_fail=false"; `:410` seccomp **[observed]** |
| Quoted mount-refusal wording | Not found verbatim; the text is "a sandboxed command was not started: its sandbox's mounts did not match the plan" | `claude-science:30018` **[observed]** |
| 10 GiB compressed harvest cap | **Wrong.** The wrapper's harvest has no size check. The 100 GiB constant is the upload limit | `compute/wrapper.sh.tmpl:105–106`; `J$t.js:6946`, `L$e.js:588–589` **[observed]** |
| Interrupt is an in-band frame | **Wrong for the default.** POSIX default is SIGINT; the frame only with `OPERON_KERNEL_INBAND_INTERRUPT=1` | `Uvr.js:55043–55060`, `:52335–52337` **[observed]** |
| `producing_cell_id` is an indexed provenance column | Column exists; the index migration is `SELECT 1`, built by an operator command | `drizzle/sqlite/0130_…sql` **[observed]** |

Confirmed with line numbers: the job wrapper's deadline, grace and `.phase` sentinels
(`wrapper.sh.tmpl:9–12, 45–52, 85–126`); `{{artifact:ID}}` references; the provenance columns on
`artifact_versions`; the stdlib-only `repl` control plane; the empty `.operon-sandbox-pin`.

## 2. How a cell runs

- **An environment is required.** `python`, `bash` and `powershell` take a required conda `environment`
  (`Uvr.js:88484, 88542`). Without one: "Conda environment is required for code execution" (`KD.js:8139`).
  No host fallback **[observed]**.
- **One kernel per (session frame, environment)** (`Uvr.js:87228–87234`); `repl` with `fresh: true` gets an
  ephemeral kernel, at most 2 per frame (`KD.js:8072`) **[observed]**.
- **Timeout kills the kernel**, and the namespace is lost (`Uvr.js:54458–54476`). **Idle reap** defaults to
  1 800 s, user-settable 60–21 600 s (`J$t.js:3565–3566`); the agent is told a replacement started with an
  empty namespace **[observed]**.
- **Background cells**: `background: true` returns at once; the output arrives as a `cell_result`
  notification **[observed]**.
- **Packages**: installing does not restart the kernel, uninstalling does; `pip` from a cell writes nothing
  into a managed environment **[observed]**.
- **Approval per call, showing the code.** `_requestApproval("local_exec", …)` with the code
  (`yV.js:9265–9275`), for `python`, `r`, `bash`, `powershell`, `manage_packages`, `manage_environments`
  (`entry/chunk_Nsr.js:776–784`); `list` modes exempt; already-sandboxed hosts skip it; standing grants via
  `ln.check` (`yV.js:9219`); a `skip_approvals` mode exists **[observed]**. Grant scope not traced.

## 3. What is recorded

- `execution_log` (`K3.js:741–775`): frame, cell index, kernel id, kernel kind, conda env, language,
  source, stdout, stderr, exit status, `origin` (default `agent`), files read and written, error line,
  `user_intervention` **[observed]**. **No wall, CPU or memory column.**
- `cell_source_log` (append-only, garbage-collected) and `host_call_log` are separate tables **[observed]**.
- **Notebook export**: an nbformat 4.4 file built from the execution log, each cell with
  `metadata.operon {cell_id, exit_status, wrapped}`, and a replay with
  `conda run -n <env> jupyter nbconvert --execute` (`A$e.js:580–597, 1085, 1091`) **[observed]**.

## 4. What this means for Kinquiria

Already decided or in progress: the environment is required with no host fallback (ADR-0048); one kernel per
notebook (ADR-0044, being fixed); SIGINT, grace, then kill on timeout, so the namespace can survive (better
than theirs, keep it); run saves first (ADR-0051).

Candidates, ranked, for the owner (see the conversation of 2026-11-02 and
`odd/tasks/notebook-code-review-fixes.md`):

1. Bind notebook execution to the pixi environment, fail-closed, with an environment snapshot per run.
2. A confirmation when the agent edits or runs a cell, showing the code (**owner decision**; ADR-0046).
3. A per-run cell record (source hash, exit, error line, origin, plus the usage they do not keep);
   amends ADR-0043.
4. Background runs for the agent, resolved by `notebook.run.done`.
5. Large outputs to the agent as a preview plus an explicit read.
6. The environment-only posture in the status bar (already in the mockup).
7. Idle default 30 min, configurable (**owner decision**; amends ADR-0044 §7).
8. Enable Interrupt (**owner decision**; the mockup draws it disabled).
9. Export with run metadata and an `nbconvert` replay.
10. Output → artifact with lineage ("Keep as artifact", ADR-0043).
11. A long-job lane (**owner decision** on the 600 s cap in `packages/compute/src/local.ts`).

Not to copy: running unsandboxed when the sandbox is missing; approval bypass modes; empty-but-valid pins;
shell sentinel files as the job authority; `.ipynb` metadata as the provenance record; killing the kernel on
timeout.

## 5. Open

- The scope of a remembered `local_exec` grant (`ln.check`).
- The per-cell timeout value for `python`.
- Who writes `execution_log` rows, and who sets `producing_cell_id` on save.
- Whether cell images or HTML reach the model directly (probably not: images go through `read_file`).
