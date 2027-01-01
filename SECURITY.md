# Security Policy

## Supported versions

The supported version is the [latest release](https://github.com/efirvida/kinquiria/releases/latest).
A correction is published as a new release; earlier ones are not corrected.

## Reporting a vulnerability

Do not open a public issue for a security problem.

Report it privately through GitHub's
[private vulnerability reporting](https://github.com/efirvida/kinquiria/security/advisories/new),
or by email to **efirvida@gmail.com**.

Please include: what you found, how to reproduce it, the version (Settings, About), the impact you believe
it has, and any suggested fix.

Kinquiria is the project of one maintainer. A report is read as soon as possible, and no time of answer is
promised.

## Scope notes specific to this project

Because this system is designed to make scientific claims traceable, two classes
of issue are treated as security-relevant even though they look like bugs:

1. **Provenance integrity** — the application never says that a claim is
   "verified". It shows one outcome (`pass`, `fail`, `inconclusive`, `not_run`)
   for each kind of check, on one revision of the claim or of its evidence. Any
   way to make a check read as `pass` when it was not recorded for that revision,
   to keep an outcome in force after what it checked has changed, or to alter
   evidence while its recorded hash still looks valid, is in scope.
2. **Evidence confidentiality** — any way to read from a library marked
   `share: never`, or to leak the contents of a research-private library through
   a query, an index, or an exported artifact.

Also in scope: credential handling for scholarly APIs, path traversal through
capability inputs, and unsafe deserialisation of ledger events.
