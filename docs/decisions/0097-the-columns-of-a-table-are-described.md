# ADR-0097 — The columns of a table are described, beside it

**Date:** 2026-12-27
**Status:** Accepted. The maintainer approved it as part of the proposal of 2026-12-26; its shape was decided while it was built and is open to change once it is used.
**Implementation:** built 2026-12-27.
**Extends:** [ADR-0072](0072-the-csv-viewer-is-our-own-grid-and-draws-charts.md), [ADR-0093](0093-the-package-to-deposit-is-an-ro-crate-folder.md), [ADR-0095](0095-a-number-goes-with-what-its-table-says-of-it.md)

## Context

`stress_max_mpa` says something to the person who wrote it. `r`, `t1` and `mode = 3` say it to nobody else, and to that person only for some months. The unit was known only when the name of the column had it, and the agent guessed the rest.

## Decision

1. **Each column can say what it is, in a sentence, and its unit.** It is written in one window, from the Details of the table. The Details show what was said and how many columns are described.
2. **It is kept beside the table and not in it** (`.kinquiria/columns.json`). The file does not change, so any program reads it as before, and a table that is kept as it came can be described too.
3. **A column is known by its name.** What was said follows the file when it is renamed or moved in the application, and the column when it is renamed in the table.
4. **What is not said is not guessed.** A column with no description says so to the agent and in the package.
5. **The agent reads it** (`table_columns`) before it uses a table, **and can write it when the person allows it** (`table_describe`), seeing every sentence first. It writes what a source says: the person, a protocol, the code. What it only reads from the name it leaves for the person.
6. **The unit goes with a number that is put in the manuscript.** What the person wrote goes before what the name of the column says.
7. **The package to deposit carries it twice:** for people in its README, and for programs in `<table>-metadata.json`, the place and the form of the W3C's metadata for tabular data. The unit is `schema:unitText`, because that form has no word of its own for it.
8. **The table that was read from a chart says what the person called its axes** (added 2026-12-30). Its columns are `x` and `y` for every chart ([ADR-0082](0082-the-data-behind-a-chart-are-read-from-its-drawing.md)), so the name of each axis, with its unit, is what is said of them. It is read from the chart file and not copied, so it changes with the axes; what the person writes of a column goes before it.

## Alternatives

- **To write it in the table**, as a second heading or as comments. Most programs would read it as data.
- **A file beside each table from the start.** The person would see two files for each one of theirs. The package makes them, where they are of use.
- **Types, ranges and rules for each column.** They check data, which is another task; nobody asked for it.

## Consequences

- A column renamed by another program, or by a script, loses what was said until its name comes back.
- Two columns with the same name share one description.
- A kept table has its own descriptions; it does not take them from the data its analysis read, because a column with the same name may be in another unit there.
