# Architecture Decision Records

Decisions that change the design are recorded here, one file per decision, named
`NNNN-short-title.md`.

## Where the decisions already are

This project did not start with an empty decision log. The seeding decisions live
in [`ARCHITECTURE.md`](../../ARCHITECTURE.md), which is the authoritative design
document:

| Location | Contents |
|---|---|
| §1.3 | The eight decisions that define the system (D1–D8) |
| §6 | The eleven principles (P1–P11) |
| §7.4 | The composition of the ledger and the code harness — two loops, one bridge |
| §20.1 | The closure of every open question, each resolved or deferred with a default and a trigger |
| §22.3.1 | The library scoping decision |
| §24 | The ledger write path |

**Those are not duplicated as ADRs.** Turning an already-written, already-argued
design into a second parallel set of files would create two sources of truth for
the same decisions — the exact failure the ledger itself is designed to avoid.

ADRs here are for **new** decisions taken after this point, or for **changes** to
a decision already in `ARCHITECTURE.md`. When an ADR changes something in the
design document, the ADR cites the section and the design document is updated in
the same pull request.

## Why an ADR and not just a commit

Because the valuable part is not the decision, it is the **rejected alternatives
and the reason for rejecting them**. A decision without its alternatives cannot be
revisited later, since nobody can tell whether the constraint that ruled them out
still holds.

This is not a theoretical concern here. A predecessor project of this one recorded
nine ADRs and completed none — but the rejected-alternatives sections are still
the most useful artifact it produced, and the retrieval design that went
unexamined is the one that had to be re-solved months later, precisely because a
decision inherited from earlier was never interrogated.

## Process

1. Open an issue with the **Architecture decision** form.
2. Copy `0000-template.md` to `NNNN-short-title.md`.
3. Fill in every section. An ADR without stated negative consequences is
   marketing, not a record.
4. Link the implementation pull request.
