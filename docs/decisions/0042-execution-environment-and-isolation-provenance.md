# ADR-0042 — Execution environment and isolation posture are declared, verified and recorded on every Run

**Date:** 2026-11-01
**Status:** Accepted (2026-12-08, decided under the same rule: ADR-0048 and ADR-0061 rely on it; the environment descriptor and the isolation posture implemented in packages/compute; the persistent kernel deferred; POSIX only; amended 2026-11-02 for the environment-only posture)
**Implementation:** `packages/compute/src/environment.ts` (descriptor, snapshot, verification), `packages/compute/src/isolation.ts` (posture and refusal), `packages/compute/src/compute.ts` (submit gate, refresh propagation), `packages/compute/src/local.ts` (sandbox posture, fail-closed backend). Tests: `environment.test.ts`, `compute.test.ts`, `local.test.mjs`.
**Supersedes:** —
**Related:** [ARCHITECTURE.md, security boundaries](../../ARCHITECTURE.md#security-boundaries); [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0016](0016-ledger-and-code-harness.md)

## Context

A `Run` records `envDigest`, which hashes the host: platform, architecture, kernel, Node version, the sandbox package version and the bytes of `/bin/bash`. The code says so itself: the digest "describes this captured local runtime, not a locked scientific environment". An artifact produced under that digest cannot state which scientific environment produced it.

Nothing blocks when an environment description cannot be verified. An empty or missing pin is treated as no pin. The isolation layer that applied to a run is not recorded, and a sandbox result that did not report isolation was accepted as if it had.

## Decision

1. **Environment descriptor and verified snapshot on every Run.** A `RunSpec` declares an `EnvironmentDescriptor`. `kind: "conda"` requires a non-empty name and a non-empty lock (the exact lock text, for example `conda list --explicit`), and an optional micromamba pin (`sha256` digest and size). Any descriptor that cannot be described throws `UnresolvedEnvironment`; nothing defaults silently.
2. **Explicit `none`.** A Run without a scientific environment declares `kind: "none"`, and the snapshot records it. `none` rejects any lock, name or pin, so "host toolchain only" is a registered fact, not an absence.
3. **Verification at submit.** `ComputeService.submit` compares the declared descriptor with the recorded snapshot. A mismatch, or an unresolved descriptor, makes the Run `blocked` with a `blockedReason`. Blocking is a recorded outcome, not an exception, and the backend is not contacted. Grant reasons keep priority.
4. **Isolation posture recorded per Run.** The posture lists the layers applied (`bwrap`, `seatbelt`, `winsbx`, `none`), the status (`enforced` or `unavailable`) and the digests of the sandbox helper assets. A result whose posture is missing, not `enforced`, or has no real layer **fails** the Run with a reason. It is never degraded to a weaker run.
5. **Helper assets are identified by digest**, not by name alone. A helper that is absent is omitted from the record, never guessed.

## Alternatives considered

- **A bare pin file with no verification.** Rejected. The claude-science installation ships `envs/.operon-sandbox-pin` empty, and nothing fails. A pin that can be empty without consequence makes provenance decoration.
- **Keeping the host digest only.** Rejected. It describes the machine, not the science, and it cannot distinguish two different analyses run on the same host.
- **Requiring remote attestation now.** Rejected. No attestation source is available or verifiable here, so the requirement could not be met and would stall the work.

## Consequences

### Positive

A Run states the environment it claims and proves that the claim matches what was recorded. A missing or weakened sandbox is visible on the Run and fails it, instead of passing silently.

### Negative

- An unresolved descriptor blocks work instead of degrading it. A researcher must write a lock or declare `none`.
- `kind: "none"` runs are weaker evidence: they show what the host toolchain produced, nothing about a pinned scientific stack. Readers must treat them as such.
- Digests prove identity, not reproducibility. Two identical digests do not show that the result reproduces.
- Nothing here replaces the execution-reproduction check of [ADR-0001](0001-scoped-versioned-checks.md).
- Helper discovery follows the shipped layout (`vendor/seccomp/<arch>/…`), so the record names what is actually shipped instead of a fixed list that may resolve to nothing. A `bwrap` posture whose helper set cannot be identified is `unavailable`, and the Run fails: an enforcement claim that cannot name its helper is not a verified posture.

## Not decided here: persistent kernel with per-cell metrics

The persistent kernel is deferred and needs its own record and slice. Its design, for reference:

- A long-lived cell host inside the sandbox, speaking a JSON-lines protocol.
- A namespace that persists across cells.
- Per-cell `usage{wall_s, cpu_s, peak_rss_kb}` recorded on the Run.
- A cap on each cell's output, with a **measured** counter of dropped bytes.
- An in-band interrupt that keeps the namespace.

It is not implemented. It needs a streaming `Sandbox.open()` contract, which is a change to the existing contract, and a security decision about running user code persistently beyond one command's lifetime. Those two decisions are why it is not part of this record.

## Amendment (2026-11-02): environment-only posture

The maintainer's decision is that every command runs inside a conda environment, on every operating system, and
that no OS isolation layer is required for now. Two consequences had to be written down, not left implicit:

- Before this amendment, `RuntimeSandbox` refused every Run outside Linux and `isolationRefusal` refused any
  posture without a real layer, so no Run could succeed on macOS or Windows. The policy and the behaviour now
  agree again.
- A new status, **`environment-only`**, states that the command ran inside its conda environment and that no
  OS layer was applied. It is accepted only with `layers: ["none"]`: it cannot name `bwrap`, `seatbelt` or
  `winsbx`. It is never called a sandbox. `enforced` keeps its meaning and its refusal; `unavailable` still
  fails the Run.

Implemented in `packages/compute/src/environment-sandbox.ts` (`EnvironmentSandbox`, POSIX only; Windows needs
the platform slice). A Run through `LocalBackend` with it completes with that posture recorded.

What this gives up, stated plainly: **grants for network hosts, read paths and write paths are declarations
under this posture.** The process is not held to them. Choosing `enforced` again later means an OS layer
(`bwrap` on Linux; `srt-win` on Windows is an elevated, alpha install that makes the user profile readable to
sandboxed commands). That choice is the maintainer's and is not made here.

## Amendment (2026-11-02): one lock per conda platform

A `conda list --explicit` lock is specific to one platform (`win-64` is not `linux-64`), so one text lock
cannot serve every operating system. The descriptor's `lock` may now be a record of locks keyed by conda
platform. A text lock keeps working only when its first line declares its platform (`# platform: <name>`),
and it then serves that platform alone. `lockFor` refuses a lock for any other platform and never
substitutes one: a lock for another OS installs the wrong binaries. The snapshot records the covered
platforms (`lockPlatforms`), sorted, and the digest does not depend on key order.

`packages/compute/src/platform.ts` names the conda platform of each supported OS and architecture and the
layout of each: `bin/python` on POSIX; `python.exe` at the root and `Scripts` on Windows, as Claude Science
ships it. The layout is pure, so each OS is testable from any machine. Creating or locating an environment
on disk is not in this slice: it needs the maintainer's decision on how environments are provisioned.

