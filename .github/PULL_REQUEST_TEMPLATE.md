## What this changes

<!-- One paragraph. Link the issue: Closes #NNN -->

## Observable outcome

<!-- What someone can now observe that they could not before. Behaviour, not modules. -->

## Verified by

<!-- A mechanical oracle is preferred: a re-run, a checksum, a metric compare, or a test
     whose failure mode you actually saw. For anything that verifies something, say
     explicitly how it was made to fail. -->

- [ ] I saw this test fail before it passed (state the failure):
- [ ] CI is green on every runtime in the declared matrix

## Checklist

- [ ] One reviewable work unit; tests and docs travel with the behaviour
- [ ] Acceptance criteria in the linked issue are met, item by item
- [ ] Nothing was forked, vendored or patched (adapters, pinned refs or upstream only)
- [ ] No heavy dependency (model, network client, LLM SDK) was added to the import path of `core` or `ledger`
- [ ] If this changes a decision in `ARCHITECTURE.md`, the section is cited and an ADR is included
- [ ] Documentation affected by this change is updated here, not later
- [ ] If this closes a feature that was run and verified, the README says what it now does (and nothing it does not yet do)

## Architecture sections touched

<!-- e.g. §11.3, §24.4 — or "none" -->
