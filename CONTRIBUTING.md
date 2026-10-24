# Contributing

Thanks for looking. This document is short on purpose: the process is the
project's defence against its own most likely failure mode, so it matters more
than usual.

## Before you write code

**Open an issue first.** Every change starts as an issue, and the issue must
state an **observable outcome**, not the existence of a module. "`deriveStatus()`
returns the right enum" is not an outcome. "A claim whose locator does not
validate never reaches `verified`" is.

## The working agreement

1. **One substantial feature in flight at a time.** The predecessor project
   accumulated nine design documents and zero completed ones. WIP limits are the
   fix, and they are not negotiable for the sake of velocity.
2. **Work on a branch, deliver through a pull request.** `main` is not technically protected (branch protection needs GitHub Pro on a private repository), so this is a rule we keep, not one GitHub enforces.
3. **A pull request is one reviewable work unit**, with its tests and its docs.
   If it does not fit in one sitting of reading, it is two changes.
4. **Tests come with the behaviour, not after it.** For this project that means
   testing **properties**, not just functions — order invariance for the ledger,
   idempotence for reindexing, and *falsation* for anything that verifies.
   A verifier that cannot fail is not a verifier.
5. **Nothing is forked, vendored or patched.** Third-party components are
   consumed as packages, pinned refs or external binaries behind an adapter with
   a contract fixture. If a dependency needs a change, either upstream it, wrap
   it, or record in an issue why it cannot be done.
6. **Conventional Commits.** `feat:`, `fix:`, `docs:`, `refactor:`, `test:`,
   `chore:`, `ci:`. Use `!` and a `BREAKING CHANGE:` footer for breaking changes.
7. **Architectural decisions get an ADR** in `docs/decisions/`, following the
   template. If a change alters something described in `ARCHITECTURE.md`, cite
   the section you are changing and say why.

## Definitions of done

A change is done when:

- CI is green **on every runtime in the declared matrix**, not just on your local
  one. The predecessor's main module raised `SyntaxError` on the Python version
  the package claimed to support because the dev environment was newer; that
  class of defect is what the matrix exists for.
- The behaviour is covered by a test whose failure mode you have actually seen.
- Docs that describe the changed behaviour are updated in the same pull request.
- No new heavy dependency sits on the import path of a core package. No model,
  no network client, no LLM SDK in `core` or `ledger`, ever.

## Local setup

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm lint
```

Requires Node >= 22.19.0 and pnpm 11 (see `packageManager` in `package.json`).

## Reporting bugs and requesting features

Use the issue forms. There is a dedicated form for **falsation gates** — if you
believe a core claim of the design is wrong, that is the highest-value issue you
can open, and it should say what observation would prove the claim false.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

## Keeping the README true

The README is the first thing a visitor reads, so it states what the project does today and has been verified to do, and nothing planned. When you finish and verify a feature, update the README's "What it does" and "Status and limits" in the same change; anything not yet verified belongs in the limits, anything planned belongs in `docs/` or an issue. Do not describe a capability as working because its tests pass against recorded data alone if it has never met the real service: say which it is.
