# ADR-0053 — The kernel's lifecycle and long runs are configurable, with stable defaults

**Date:** 2026-11-02
**Status:** Accepted (owner's direction). Decisions 1, 2, 3, 5 and 6 built (`settings.ts:52-60`, `kernel.ts:76`, `server.ts:463-469`, `KernelCard.tsx:119-137`); decision 4 (the Jobs lane) not built. Corrected 2026-12-08 by the T6.3 audit.
**Implementation:** none. Today: idle stop 300 s fixed and cell wall limit 120 s fixed (`packages/workbench-server/src/kernel.ts`), Interrupt and Restart drawn disabled (`notebook.html`), compute runs capped at 600 s (`packages/compute/src/local.ts`).
**Supersedes:** ADR-0044 decision 7's fixed 300 s default.
**Related:** [ADR-0044](0044-local-python-kernel-for-the-notebook.md); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (Jobs card); [ADR-0042](0042-execution-environment-and-isolation-provenance.md); [research note](../research/2026-11-claude-science-notebook-execution.md) §2

## Context

Three questions from the Claude Science comparison were put to the owner: how long an idle kernel lives, whether
Interrupt works, and how runs longer than a few minutes are handled. The owner asked for what is most intuitive,
stable and configurable. Claude Science reaps idle kernels after 1 800 s (user range 60–21 600 s), kills the kernel
on a cell timeout, and runs long work as jobs with a deadline, a grace period and a harvest.

## Decision

1. **Idle kernel.** Default **30 min**; configurable from **1 min to 6 h**. When an idle kernel stops, the notebook
   says so in words and the next run starts a fresh namespace.
2. **Interrupt and Restart work.** Interrupt sends SIGINT to the running cell; the namespace survives when the cell
   answers within the grace period (ADR-0044). Restart stops the kernel and starts a fresh one. Both are enabled in the
   mockup when they apply (Interrupt while a cell runs, Restart while a kernel exists).
3. **Cell time limit.** Default **10 min**; configurable from **10 s to 24 h**. On the limit the cell is interrupted,
   given a grace period, and only then the kernel is stopped: what the cell printed is kept. We do not kill the
   kernel outright as Claude Science does.
4. **Long work is a job, not a cell.** A run expected to take longer goes to the Jobs lane (ADR-0043): its own
   process, a deadline (default **4 h**, up to **72 h**), a grace period (default **60 s**) and a harvest of its
   outputs; the notebook stays usable. Each job can set its own deadline.
5. **Where it is configured.** Idle and cell limits per project in Settings, with the defaults above; the deadline per
   job when it is started. The exact page and controls need mockup changes (owner to approve).
6. **Stability first.** A setting outside its range is refused with the reason, never clamped silently.

## Open

- Mockup changes: Interrupt and Restart enabled in `notebook.html`; the Settings controls for idle and cell limits;
  the job deadline when a job starts.
- The 600 s cap in `packages/compute/src/local.ts` applies to compute runs, not to notebook cells; whether jobs reuse
  `packages/compute` (wrapper, deadline, harvest) is decided when the Jobs lane is built.

## Amendment of 2026-12-24: the two settings of a job wait for the jobs

The Jobs lane of decision 4 does not exist yet, so nothing read `notebook.jobDeadlineSeconds` and `notebook.jobGraceSeconds`. Both leave the settings, and *Stop a job after* and *Time a job has to finish* leave `settings-notebooks.html`. The decision stands: the lane brings them back with the defaults and the ranges written above. A settings file that has them still opens; they go at the next change.
