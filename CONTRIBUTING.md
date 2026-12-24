# Take part

Kinquiria is made for researchers, and most of what it needs cannot be found in its code.

## If you do research

You do not need to write code. These help most:

- **Tell us how you work.** What do you do by hand every week? What does a reviewer always ask you? What does your field do differently? Use the form [An idea, or how you work](https://github.com/efirvida/kinquiria/issues/new/choose).
- **Try it on something small** and tell us where you got lost. If you did not find something, that is a problem of ours and not of yours.
- **Tell us when it is wrong**, above all if it said that something was checked and it was not.
- **Translate it**, or correct a translation. It is in English and Spanish.

Issues can be read by others: do not include unpublished data, or the text of a paper under review.

## If you write code

[How it is built](docs/developers.md) is the place to start. What follows is how we work.

### Before you write code

**Open an issue first.** Every change starts as an issue, and the issue must
state an **observable outcome**, not the existence of a module. "`deriveStatus()`
returns the right enum" is not an outcome. "A claim whose locator does not
validate never reaches `verified`" is.

### The working agreement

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

### Definitions of done

A change is done when:

- CI is green **on every runtime in the declared matrix**, not just on your local
  one. The predecessor's main module raised `SyntaxError` on the Python version
  the package claimed to support because the dev environment was newer; that
  class of defect is what the matrix exists for.
- The behaviour is covered by a test whose failure mode you have actually seen.
- Docs that describe the changed behaviour are updated in the same pull request.
- No new heavy dependency sits on the import path of a core package. No model,
  no network client, no LLM SDK in `core` or `ledger`, ever.

### Local setup

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm lint
```

Requires Node >= 22.19.0 and pnpm 11 (see `packageManager` in `package.json`).

### Challenging the design

There is a form for **falsation gates**: if you
believe a core claim of the design is wrong, that is the highest-value issue you
can open, and it should say what observation would prove the claim false.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

## Keeping the README true

The README is for researchers and says what they can do today. It is written in their words and not in those of the code, and it promises nothing that is not built. When you finish something a researcher would notice, change it there in the same pull request, and keep "Where it stands today" honest. What was and was not run against real services goes in [docs/developers.md](docs/developers.md).
