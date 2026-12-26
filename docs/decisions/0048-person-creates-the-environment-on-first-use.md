# ADR-0048 — The person creates the environment, on first use, from packages they choose

**Date:** 2026-11-02
**Status:** Accepted (2026-11-25, the maintainer asked to close the notebook ADRs; built and verified). History: Proposed (maintainer's decision recorded; no code yet; the proposal is drawn in `notebook-first-use.html`, ADR-0049)
**Implementation:** [ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md): the service is `packages/workbench-server/src/environments.ts` (pixi, in the app's data folder), and the notebook view's first-use proposal is built. The Miniconda offer at install (decision 1) is not.
**Supersedes:** —
**Related:** [ADR-0042](0042-execution-environment-and-isolation-provenance.md) (environment descriptor, snapshot, conda-only posture, one lock per platform); [ADR-0044](0044-local-python-kernel-for-the-notebook.md) (the kernel); [the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)

## Context

Every command runs inside a conda environment on every OS (ADR-0042, amended). Something has to create that
environment. Three options were on the table: the app creates it from a pinned micromamba, the user creates
it, or the app provisions one silently. The maintainer chose a fourth: the person creates it, and is asked to, in
the moment they need it.

## Decision

1. **Installation offers pixi (per-user install script, pinned by URL and sha256; superseded wording, ADR-0061); the offer is not built.** When the app is installed, it offers to download and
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
- **The kernel changes its interpreter.** the kernel uses the default environment's interpreter (`server.ts:521`), not `python3` from `PATH`
  (ADR-0044). Under this decision it uses the default environment's interpreter, found with `pythonPath`
  (`packages/compute/src/platform.ts`).
- **The proposal dialog needed a mockup page first.** UI that the maintainer has not seen is not drawn ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)).
  It is now drawn in `notebook-first-use.html` (ADR-0049, 2026-11-02); `environments.html` covers the Environments
  screen.
- **Windows execution is still missing.** `EnvironmentSandbox` is POSIX-only (ADR-0042, amended). A conda
  environment created on Windows cannot run a command until a Windows shell path exists.
- **Grants stay declarations** under the environment-only posture (ADR-0042, amended). This record does not
  change that.

## Alternatives considered

- **The app creates the environment from a pinned micromamba.** Rejected by the maintainer: the person should install
  only what they need, and the app should not install software behind their back.
- **The app provisions a fixed environment silently.** Rejected: it installs packages the person never chose.
- **Fall back to the host Python when no environment exists.** Rejected: it would make the result depend on
  whatever the host has, which is the reproducibility problem ADR-0042 exists to remove.

## Licensing: what may be shipped, and what may only be referenced

Checked on 2026-11-02 against the sources named here. This is a reading of the terms, not legal advice.

- **conda and micromamba** are BSD-3-Clause ([conda LICENSE](https://github.com/conda/conda/blob/main/LICENSE);
  [mamba LICENSE](https://github.com/mamba-org/mamba/blob/main/LICENSE)). Redistributing them in binary form is
  permitted with the notice kept.
- **The Miniconda installer** is under the [Miniconda EULA](https://www.anaconda.com/legal/terms/miniconda):
  redistribution is permitted with the copyright notice kept, but neither "Anaconda, Inc." nor "Miniconda®" may
  be used to endorse or promote a product, and Miniconda may not be used to reach Anaconda repositories in a way
  that circumvents paid licensing.
- **Packages from the Anaconda `defaults` channel** (`repo.anaconda.com`) are governed by the
  [Anaconda Terms of Service](https://www.anaconda.com/legal/terms/terms-of-service): free for companies with fewer
  than 200 employees, and a license is required for 200 or more outside academic use
  ([announcement](https://www.anaconda.com/blog/update-on-anacondas-terms-of-service-for-academia-and-research)).
  Bundling those packages in our product would bring that restriction along.
- **Packages from conda-forge** keep the license of each package ([contributing guide](https://conda-forge.org/docs/maintainer/adding_pkgs/)).
  Most are permissive; some are not, so each one is checked before it is bundled.

What this means for the flow above, decided here:

1. **Nothing is bundled.** The app does not ship conda, micromamba, Miniconda or any package. Installation
   references the upstream installer, pinned by URL and sha256, and the person downloads it when they accept.
2. **The packages are fetched by the person's own conda,** from the channel the person's environment is
   configured with, when the person creates it. The app does not redistribute them.
3. **The default channel is conda-forge,** not `defaults`, so the Anaconda terms do not attach to what the app
   proposes. Choosing `defaults` remains the person's act and is under their own agreement with Anaconda.
4. **If the app ever bundles the installer,** it keeps the EULA notice and does not use "Miniconda" or "Anaconda"
   as a product name. The Kinquiria name is the only one it uses.

These conditions bind item 17a (the installer offer) and the channel choice in item 17b.

## Amendment (2026-11-02): the tool is pixi

Asked which tool to build on, the maintainer asked for the choice that scales best, is allowed by the licences, and
works the same on every operating system. **pixi** is chosen. Reasons, checked against sources:

- **Licence:** BSD-3-Clause ([pixi LICENSE](https://github.com/prefix-dev/pixi/blob/main/LICENSE)), the same family as conda and micromamba.
- **Channel:** pixi resolves from conda-forge by default, so the channel decision above still holds.
- **Multiplatform lock:** one `pixi.lock` covers every platform the project declares, and pixi resolves each
  platform individually ([multi-platform](https://pixi.prefix.dev/latest/workspace/multi_platform_configuration/),
  [lock file](https://pixi.prefix.dev/latest/workspace/lock_file/)). This replaces the one-explicit-lock-per-platform
  scheme of ADR-0042 for projects that use pixi; `packages/compute/src/environment.ts` (`lockFor`; tested in `environment-lock.test.ts`) describes the explicit
  conda lock and is kept for that case only.
- **Mockups:** `environments.html` already draws pixi.
- **Windows caveat:** the MSI installer may need administrator rights; the per-user install script does not
  ([issue](https://github.com/prefix-dev/pixi/issues/3338)). The per-user script is what the installation step
  will reference, pinned by URL and sha256, as ADR-0048 requires.

Where this record says "conda" for creating or locking an environment, read **pixi**. The licensing section above
still holds: pixi is not bundled, and the channel is conda-forge.

