# ADR-0053 — The kernel's lifecycle and long runs are configurable, with stable defaults

**Date:** 2026-11-02
**Status:** Accepted (maintainer's direction).
**Implementation:** built. The idle stop, the cell limit, Interrupt and Restart since 2026-12; the jobs of decision 4 on 2026-12-26 (`jobs.ts`, `views/analysis/Jobs.tsx`), as the last amendment says.
**Supersedes:** ADR-0044 decision 7's fixed 300 s default.
**Related:** [ADR-0044](0044-local-python-kernel-for-the-notebook.md); [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (Jobs card); [ADR-0042](0042-execution-environment-and-isolation-provenance.md)

## Context

Three questions from the Claude Science comparison were put to the maintainer: how long an idle kernel lives, whether
Interrupt works, and how runs longer than a few minutes are handled. The maintainer asked for what is most intuitive,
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
   job when it is started. The exact page and controls need mockup changes (maintainer to approve).
6. **Stability first.** A setting outside its range is refused with the reason, never clamped silently.

## Open

- Mockup changes: Interrupt and Restart enabled in `notebook.html`; the Settings controls for idle and cell limits;
  the job deadline when a job starts.
- The 600 s cap in `packages/compute/src/local.ts` applies to compute runs, not to notebook cells; whether jobs reuse
  `packages/compute` (wrapper, deadline, harvest) is decided when the Jobs lane is built.

## Amendment of 2026-12-24: the two settings of a job wait for the jobs

The Jobs lane of decision 4 does not exist yet, so nothing read `notebook.jobDeadlineSeconds` and `notebook.jobGraceSeconds`. Both leave the settings, and *Stop a job after* and *Time a job has to finish* leave `settings-notebooks.html`. The decision stands: the lane brings them back with the defaults and the ranges written above. A settings file that has them still opens; they go at the next change.

## Amendment of 2026-12-26: the jobs are built

- **What a job is.** A script as it is on disk, or the code cells of a notebook from the first to the chosen one, in a kernel of its own that is started for it and stopped with it. It uses the environment and the permissions of the project, like any other run. `packages/compute` is not used: it runs commands in a container, and a job runs the person's own environment.
- **Its time.** The person chooses it when the job starts: 30 minutes, 2 hours (the default, as the mockup draws it, in place of the 4 hours above), 8 hours, 1 day or 3 days. When it is over, or the person presses *Stop the job*, the code is interrupted (`KeyboardInterrupt` in Python) and has 10 seconds, 60 seconds (the default) or 5 minutes to save; then its process is ended.
- **No settings.** The dialog is where both times are chosen, so `notebook.jobDeadlineSeconds` and `notebook.jobGraceSeconds` do not come back.
- **What is kept.** One file for each job in `.kinquiria/jobs/`: how it ended, the time, processor and memory it used, the files of the project it wrote (from the kernel's own audit of the files it opens) and the last of what it printed. A script's job is also in *Runs of this file*, as a run from a clean start. The output of a notebook's cells is not changed.
- **It lives as long as the application.** The dialog says so. Closing the window, or leaving the project, with a job running asks first (`analysis.html#leave`); then the code is interrupted and has five seconds to save. The job says the next time that the application was closed while it ran. A job that asks for a line with `input()` gets an empty one, because nobody is there.
