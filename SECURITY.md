# Security Policy

## Supported versions

The project is in design phase. There are no published releases yet, so no
version is currently supported with security updates. This section will be
updated when the first release is tagged.

## Reporting a vulnerability

Do not open a public issue for a security problem.

Report it privately through GitHub's
[private vulnerability reporting](https://github.com/efirvida/gentle-science/security/advisories/new),
or by email to **efirvida@gmail.com**.

Please include: what you found, how to reproduce it, the impact you believe it
has, and any suggested fix. Expect an initial response within a few days.

## Scope notes specific to this project

Because this system is designed to make scientific claims traceable, two classes
of issue are treated as security-relevant even though they look like bugs:

1. **Provenance integrity** — any way to produce a claim that reports `verified`
   without a real verification activity behind it, or to alter evidence while
   leaving `content_hash` values looking valid.
2. **Evidence confidentiality** — any way to read from a library marked
   `share: never`, or to leak the contents of a research-private library through
   a query, an index, or an exported artifact.

Also in scope: credential handling for scholarly APIs, path traversal through
capability inputs, and unsafe deserialisation of ledger events.
