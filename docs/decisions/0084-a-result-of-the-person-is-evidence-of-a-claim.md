# ADR-0084 — A result of the person is evidence of a claim, and gives its values to the text

**Date:** 2026-12-24
**Status:** Accepted (2026-12-24, by the maintainer's order to build the proposed records that add value). Drafted while building [ADR-0082](0082-the-data-behind-a-chart-are-read-from-its-drawing.md), whose decision 10 cannot be finished without it.
**Implementation:** built, decisions 1 to 8. What decision 7 became is under "As built".
**Extends:** [ADR-0056](0056-pdf-reader-and-annotations.md) decision 9, [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md)
**Changes, if accepted:** [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md), which says that a kept output and an `artifact` of the ledger stay two things
**Related:** [ADR-0001](0001-scoped-versioned-checks.md), [ADR-0002](0002-recoverable-portable-ledger.md), [ADR-0016](0016-ledger-and-code-harness.md), [ADR-0062](0062-the-notebook-as-a-workplace-dock-variables-completions-notes-and-kept-outputs.md)

## Context

A claim of an investigation rests on what others published and on what the person measured. The page of claims draws both ("Your result: life ratio"), and the ledger can hold both. The application writes only the first: the evidence a person can pick is a passage of a reference. Outputs kept from a notebook, tables read from a chart and tables extracted from a PDF have an `R-` reference, a hash and a record of where they came from, and none can be put under a claim.

Two more things wait for the same step. `\kqvalue` prints only what a ledger admitted, and the application admits no result, so a number of the person's own is typed by hand. And a claim cannot be marked as resting on estimated data, because no estimated data can be under one.

## Decision

1. **A result enters the ledger when it is used as evidence, and not before.** Picking a kept output for a claim admits it as an `artifact`, just before the evidence is added. It has its own transaction, because a draft claim has none, and admitting the same result again does nothing. Keeping an output stays what it is: a file and its record.
2. **It is admitted in the ledger of the claim.** The same result under claims of two libraries is admitted in each, with the same id, so nothing is asked of the person.
3. **The `artifact` says what it is and where it came from:** the `R-` reference, its title, its type, the hash of the bytes, and the origin its record already keeps (the notebook and cell or the chart or table with its source). The file is not copied into the ledger.
4. **The check is mechanical.** "Found" means that the kept file is there and has the hash that was admitted. It never says that the result supports the claim (ADR-0029): that is a judgment, and a person makes it.
5. **A result that changes does not change under a claim.** Keeping the output again makes another result. The claim goes on with the one it had, and says that there is a newer one.
6. **An estimate stays an estimate.** The `artifact` of a table read from a chart says so. A claim with one among its evidence shows "Rests on estimated data" in its row, and the evidence shows it beside its name. It is a fact about the evidence, not a failed check, and it changes no state (ADR-0001). When the source of the chart is retracted, the claim is marked as any other that rests on it.
7. **One value in the text.** A single number (a cell of a kept table, or a point of a chart) is admitted by the same step when the person puts it in the text, and `\kqvalue` prints it from there. An estimated one is written with its uncertainty and its source.
8. **On screen** it is one more button in the window of a claim, "Add a result", beside "Add a passage" and "Add a note", with the same window to choose. **It needs its state in `ledger.html`**, which is drawn before it is built.

### As built: one value in the text (decision 7)

- **Choosing it.** The window "Insert a value" lists the values of the accepted claims, the numbers already taken from a table, and the kept tables (`files-manuscript.html#insert-value-cell`). A table shows its rows; the person presses a number and says how many decimals are printed. The table shows the most there are: a number is never given more precision than it has.
- **What is admitted.** An `artifact` of type `value`, `V-` and the start of the hash of what it is, so the same number is the same record. It holds the number as printed and as the table has it, its row and column by name and by place, the `R-` reference and title of the table, the hash of the file it was read from, and for an estimate that it is one and its uncertainty. The table is admitted before it, and the number uses it, so a retraction of the source reaches both. The server reads the cell from the kept file; the window only says which one.
- **In which library.** No claim decides it. A library that has the number already answers; else it is the one an estimate was read from, then one that has the table, then the first of the project that can be written in. Without one, the window says why no table is offered.
- **What is written.** `\kqvalue{V-3f1a09c2/value}`. An estimate has its uncertainty beside it when its table says one, and the credit a table read from a figure already has: `(read from Figure 5 of~\cite{wang2022})`.
- **When the table changes.** Details compares with what was kept last from the same place. The cell is found by the names of its row and column, and by its place only when the table kept its shape. It says that there is a newer number only when the number as printed is another one. The PDF keeps the admitted one.
- **What is not there.** A point of a chart goes in as a cell of the table that was kept from the chart. A table extracted from a PDF is offered once it is kept as a result ([ADR-0082](0082-the-data-behind-a-chart-are-read-from-its-drawing.md)). `\kqvalue` prints the characters of the number as they are (ADR-0068): a negative number written with a hyphen in the table has a hyphen in the text; one written with a minus sign (U+2212) prints as a minus.

## Alternatives

- **Admit every kept output.** Simpler to say, but the ledger would fill with what nobody uses, and keeping a figure would need a library.
- **Let a claim point at an `R-` reference without admitting it.** No new record, but the ledger could then not say what a claim rested on once the project changed, which is what it is for.
- **A mark for estimates that the person ticks.** It would be forgotten exactly where it matters.

## Consequences

- The path from data to text is closed: cell, kept result, claim, sentence, each naming the one before.
- A person without a library still has no ledger, and so no claims and no `\kqvalue`. This record does not change that.
- The ledger holds the hash and not the bytes: a result whose file is deleted is reported as missing and cannot be recovered from it.
- An investigation shared without its kept outputs shows its own results as not found.

## Reconsider when

- Results are shared between projects, or a project has a ledger of its own.
