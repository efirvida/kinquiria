# ADR-0048 — The person creates the environment, on first use, from packages they choose

**Date:** 2026-11-02
**Status:** Proposed (owner's decision recorded; no code yet; the proposal dialog has no mockup yet)
**Implementation:** none yet. Planned: an environment provisioning service in `packages/compute` and the notebook view's first-use proposal.
**Supersedes:** —
**Related:** [ADR-0042](0042-execution-environment-and-isolation-provenance.md) (environment descriptor, snapshot, conda-only posture, one lock per platform); [ADR-0044](0044-local-python-kernel-for-the-notebook.md) (the kernel); [`AGENTS.md`](../../CLAUDE.md) §1 (no UI without a mockup page)

## Context

Every command runs inside a conda environment on every OS (ADR-0042, amended). Something has to create that
environment. Three options were on the table: the app creates it from a pinned micromamba, the user creates
it, or the app provisions one silently. The owner chose a fourth: the person creates it, and is asked to, in
the moment they need it.

## Decision

1. **Installation offers conda; it does not force it.** When the app is installed, it offers to download and
   install Miniconda. A person who accepts gets notebooks; one who declines does not. The installer is not
   built yet; this record fixes only what it must offer.
2. **The first environment is proposed, not created, on first use of the notebook tab.** The person sees
   what would be installed and chooses the packages they need. Nothing is installed without their confirmation.
3. **That first environment is the default.** The person may create more, and may choose another as default,
   but the usual case is one environment. Extra environments exist for people who want to compare versions.
4. **The app records what was created.** After creation, the environment's lock is read from conda on this
   machine (`conda list --explicit`), per platform, and stored in the descriptor (ADR-0042). The snapshot is
   then verified on each run as already specified.
5. **Without a default environment, notebook execution says so, with the reason in words.** The notebook
   tools and the kernel answer that no environment exists yet. They do not fall back to the host Python.

## Consequences

- **One lock per platform is enough for one person.** A person creates the environment on their own machine,
  so each lock is for the platform that produced it. Multi-platform locks (ADR-0042) matter only when a project
  is shared between machines.
- **The kernel changes its interpreter.** `pythonKernelAvailability` currently uses `python3` from `PATH`
  (ADR-0044). Under this decision it uses the default environment's interpreter, found with `pythonPath`
  (`packages/compute/src/platform.ts`).
- **The proposal dialog needs a mockup page first.** `AGENTS.md` §1 forbids drawing UI the owner has not seen.
  `environments.html` covers the Environments screen; no mockup covers the first-use proposal inside the
  notebook tab. That page is the owner's to request or approve.
- **Windows execution is still missing.** `EnvironmentSandbox` is POSIX-only (ADR-0042, amended). A conda
  environment created on Windows cannot run a command until a Windows shell path exists.
- **Grants stay declarations** under the environment-only posture (ADR-0042, amended). This record does not
  change that.

## Alternatives considered

- **The app creates the environment from a pinned micromamba.** Rejected by the owner: the person should install
  only what they need, and the app should not install software behind their back.
- **The app provisions a fixed environment silently.** Rejected: it installs packages the person never chose.
- **Fall back to the host Python when no environment exists.** Rejected: it would make the result depend on
  whatever the host has, which is the reproducibility problem ADR-0042 exists to remove.
