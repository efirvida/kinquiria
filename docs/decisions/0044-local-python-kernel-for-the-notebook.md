# ADR-0044 — A local Python kernel for the notebook, opt-in and with declared limits

**Date:** 2026-11-01
**Status:** Accepted (2026-11-24, the owner approved the audit). History: Proposed (implemented; wired through the server's `pythonKernel` option, then opt-in and off by default; on by default since the amendment of 2026-11-04, and since ADR-0061 it runs in the project's default environment).
**Implementation:** **Current state (2026-11-24):** the kernel is on by default (amendment of 2026-11-04, decision 6 is superseded by it); with no default environment it refuses with a reason and does not fall back to the host Python ([ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md) decision 2; the host Python remains only for tests and development via `KINQUIRIA_PYTHON_KERNEL=host`); `kernel_worker.py` is a bridge to a real ipykernel ([ADR-0064](0064-the-notebook-keeps-everything-a-jupyter-user-relies-on.md) decision 3), so decisions 2 to 5 below describe an executor that no longer exists. Files: `packages/workbench-server/src/kernel.ts` (`createPythonKernel`, `pythonKernelAvailability`), `kernel_worker.py` (the bridge), `kernel.test.ts`, wiring in `server.ts` (`pythonKernel?`), `notebook.ts` (`kernelUnavailableReason`), `kernel-wiring.test.ts`.
**Supersedes:** —
**Related:** [ADR-0013](0013-desktop-workbench.md) (decisions 10, 12, 13, 20); [ADR-0015](0015-deterministic-ui-testing.md); [ADR-0042](0042-execution-environment-and-isolation-provenance.md); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md); [`odd/tasks/notebook-python-kernel-and-e2e.md`](../../odd/tasks/notebook-python-kernel-and-e2e.md)

## Context

`packages/workbench-server/src/notebook.ts` reads, lists, saves and runs cells through an injected
`Kernel`, and this build ships none: a run answers `kernel_unavailable` with
"no managed environment or Jupyter server in this build". A notebook without execution is a document
without a measurement, and the four mechanisms the owner asked for (provenance per cell, captured outputs,
a job lane, an honest environment state) need real cells behind them.

The owner's request was explicit: a minimal test environment that can talk to the agent, run Python cells
and show figures.

## Decision

1. *(Partly superseded: the process is still one per notebook, but it starts the environment's interpreter and an ipykernel, not the host `python3`.)* **One process per notebook, cells serialized.** `python3 -I -B -u kernel_worker.py`, one JSON line per
   cell on stdin and one per answer on stdout. The namespace persists across cells, which is what a notebook
   means; a cell that raises or is interrupted leaves the worker alive and the namespace intact.
2. *(Carried over 2026-11-24: ADR-0064 decision 3 keeps this measured, now by the ipykernel bridge rather than the custom executor.)* **Captured streams are capped and the cap is measured.** 1 MiB per stream, with the dropped byte count
   reported. A silent truncation is not allowed: the reader must be able to tell that text was lost.
3. *(Carried over 2026-11-24: ADR-0064 decision 3 keeps this measured, now by the ipykernel bridge rather than the custom executor.)* **Figures become `image/png` outputs.** `MPLBACKEND=Agg`; after a cell, every open figure is saved to a
   PNG buffer and closed. `plt.show()` is a no-op, so it neither blocks nor warns repeatedly.
4. *(Carried over 2026-11-24: ADR-0064 decision 3 keeps this measured, now by the ipykernel bridge rather than the custom executor.)* **The error is a structure, not a dump.** `ename`, `evalue`, the cell's own traceback lines with
   `File "<cell>", line N`, and the failing line/call. No absolute path from the machine, and no frames from
   the worker itself, leave the process.
5. *(Partly superseded: use is now stored with the cell, amendment 2026-11-04.)* **Use is measured per cell.** `wall_s`, `cpu_s` and peak RSS are reported to the caller
   (`onCell`). Today they are reported and not stored; storing them is the mockup's provenance strip
   (ADR-0043) and a later slice.
6. *(Opt-in superseded 2026-11-04: on by default; host-Python fallback superseded by ADR-0061.)* **Boundaries are declared, not implied.** The kernel is **not** sandboxed: ADR-0042's posture does not
   apply, no network restriction is imposed, and packages are not managed. That is why it is **opt-in**: with
   no option, the server still answers `kernel_unavailable`. A run never writes the `.ipynb`; outputs stream
   as events and the view saves what a person keeps.
7. **Idle processes go away.** A kernel with no cell for `idleSeconds` (default 300) is stopped; the next
   cell starts a new one and the namespace starts over. `dispose()` exists for a host that shuts down.

## Alternatives considered

- **One process per cell.** Rejected: it loses the namespace, which is the difference between a notebook and
  a batch runner.
- **A Jupyter server.** Rejected for this slice: it adds a dependency, a port and a second lifecycle to own,
  for a kernel we can host in 300 lines. Reconsider when kernels other than Python are wanted.
- **Wrapping the kernel in the `bwrap` sandbox.** Not rejected on principle, deferred: the sandbox runs one
  command to completion, and a persistent cell host needs a streaming contract (`Sandbox.open`), which is a
  change to a security-relevant interface. Until then the honest answer is "opt-in and unsandboxed", not a
  posture that is not in force.
- **Shipping the sidecar as a generated string constant.** Rejected: it hides the Python from review and
  from the Python it actually is. The file ships beside the module and the resolver falls back to `src/`.

## Consequences

### Positive

Cells run, prints come back, figures come back as PNG, errors point at a line, and the call reports what it
cost. The E2E specs (`odd/tasks/notebook-python-kernel-and-e2e.md`, T3) have something real to drive.

### Negative

- A local `python3` becomes a dependency of that mode, and `matplotlib` a dependency of figures. Both are
  reported by `pythonKernelAvailability`, including the degraded case (figures off, cells still run).
- The kernel is a trust boundary the user opts into: a cell has the user's rights. The UI must say so where
  the kernel is chosen, and this record must not be cited as if it provided isolation.
- The Python side has no TypeScript types: the protocol is validated defensively on both sides, and an
  unreadable answer stops the process instead of being reinterpreted.
- `dist/` does not carry the sidecar in this workspace; the resolver falls back to `src/`, and a publish step
  must copy the file. Recorded here so it is not discovered by a user.

## Amendment (2026-11-04): the production entries turn the kernel on

Driving the app as a person did showed that no production entry passed `pythonKernel`: only the test launcher did, so
in the app itself a cell could never run. `http-entry.js` and `utility-entry.js` (Electron) now pass
`pythonKernel: {}` unless `KINQUIRIA_PYTHON_KERNEL=0`. This changes decision 6 from opt-in to on by default: a notebook
that cannot run is not a notebook, and the person presses Run themselves while the agent asks first (ADR-0052). The
kernel is still not sandboxed and the Kernel card says so ("host toolchain only"). When no Python 3 is found the
server still answers `kernel_unavailable` with the reason. A run that ends now also reports its execution count and its
measured use (`notebook.run.done`: `executionCount`, `usage`), which the view stores with the cell (decision 5 is
no longer "reported and not stored").

A run the agent starts (`execute_cell`) now waits for the run to end, writes the outputs, the count and the use into
the cell and the file (as the view does for a run it starts, ADR-0051), and answers with how it ended and what it
printed, capped. Before this the outputs were only events, so with no notebook open the result was lost and the agent
could not tell what its cell had done. The agent can also add a cell (`notebook_insert`): it asks first, as for an
edit (ADR-0052), marks the cell as the agent's (ADR-0033 decision 2) and does not run it.

## Amendment (2026-11-04): the host Python is a stop-gap, not the design

[ADR-0048](0048-person-creates-the-environment-on-first-use.md) decision 5 (the owner's) says that without a default
environment the notebook says so and does **not** fall back to the host Python, and [ADR-0050](0050-notebook-opening-and-the-no-environment-screen.md)
decision 3 says the person sees the create-environment screen instead. The default-on kernel above uses the host's
`python3` and states it ("host toolchain only"); it contradicts those two decisions and exists only because
environments cannot be created yet (ADR-0042: "creating or locating an environment on disk is not in this slice").
It is to be replaced, not extended: when environments exist, the kernel uses the default environment's interpreter
and with none it refuses with the reason. Until then, `KINQUIRIA_PYTHON_KERNEL=0` restores the refusal.


## Amendment (2026-11-04): the worker is a bridge to a real ipykernel ([ADR-0064](0064-the-notebook-keeps-everything-a-jupyter-user-relies-on.md) decision 3)

Decisions 2–5 above describe a worker that executes cells itself (`exec`, `FdCapture`, matplotlib `Agg`). That executor is
gone. `kernel_worker.py` now starts the environment's **ipykernel** with `jupyter_client` and relays its messages; the
host protocol is extended compatibly (JSON lines, one cell at a time, the namespace shared across the notebook's cells):

- **Per cell**, the worker sends `execute_request` and writes one line per IOPub message as it arrives (`stream`,
  `display_data`, `update_display_data`, `execute_result`, `error`, `clear_output`, `status`), then a `done` line. A
  result is therefore no longer one line at the end: `Kernel.run` yields each output when the kernel produces it.
  MIME bundles pass whole; ANSI escapes in streams and tracebacks are kept; `input_request` is answered through the app.
- **What stays measured, per cell, by the bridge:** wall time; CPU time (user + system) and peak resident memory of the
  *kernel process*, read from `/proc/<pid>` (Linux; elsewhere CPU and memory read 0, no dependency is added); the 1 MiB
  per-stream cap, with the dropped bytes counted and said in a closing line (`[kernel: N bytes of stdout were dropped; the
  cap is 1048576 bytes per stream]`); the result's `text/plain` is held to the same cap.
- **Figures** are matplotlib's inline `display_data` with `image/png` (ipykernel's own backend; `MPLBACKEND` is no longer
  forced to `Agg`). They are outputs like any other and are kept as files where the notebook already keeps them.
- **Interrupt** (cancel, wall limit) reaches the kernel through `jupyter_client`; the namespace is kept. **Restart** is
  `restart_kernel`: the namespace is lost and the execution count starts again. The wall limit also bounds a cell that
  waits for `input()`.
- **Variables, inspection and completion** (ADR-0062) run inside the kernel: completion is `complete_request` (IPython's
  jedi completer); variables and inspect are silent `user_expressions` through a small helper module kept in
  `sys.modules` under a private name, so nothing is added to the person's namespace and no cell code runs beyond naming
  a value. They answer `busy` while a cell holds the kernel, as before.
- **Not started without ipykernel.** If `ipykernel` or `jupyter_client` is missing in the environment the worker refuses
  to start and the cell's error says which package is missing and that the environment needs it; there is no fallback to
  the old executor. `pythonKernelAvailability` (host-Python mode) reports it too.
- The kernel process leads its own session (as `jupyter_client` starts it), so the host also kills its process group on
  `dispose` and when the worker dies badly.

Superseded by this: the traceback is ipykernel's (ANSI-coloured, `Cell In[n], line k`), no longer "only the cell's frames,
no machine paths"; `input()` no longer ends in `EOFError` (a caller with no way to ask a person gets an empty answer); the
`resource`/`/proc/self` measurement and the file-descriptor capture of the worker are removed (ipykernel captures fd 1/2
itself).

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- Decision 1's `python3 -I -B -u kernel_worker.py`: the kernel is the environment's interpreter running a bridge to an ipykernel (ADR-0061 decision 2, ADR-0064 decision 3).
- ADR-0064 amends this record and is missing from its header.
