# ADR-0095 — A number goes with what its table says of it

- Status: Accepted (2026-12-27), built.
- Extends: [ADR-0084](0084-a-result-of-the-person-is-evidence-of-a-claim.md) decision 7.

## Context

A number of a kept table could go into the manuscript as a link to its record, alone: `41.7`. Its unit, how sure it is and how many
cases are behind it stood in the same row of the table, and the person had to type them, where they stop being linked and where they
are most often left out. A number without them says less than it seems to.

## Decision

1. **Read from the names of the columns.** The unit is what stands between brackets at the end of the name, when it is a unit
   ("Strength (MPa)"). A column known for a standard error, a standard deviation, a "±", an end of an interval or a count is told as
   that. It belongs to the number whose name it carries (`b_se`), else to the nearest number before it.
2. **Nothing is guessed.** A column that is not known says nothing. An interval has a level only when a column writes it ("95% CI",
   "[0.025"). One that does not hold the number is not of it. Two counts in a row are none. The window says what the table lacks:
   how sure the number is, or the level of the interval.
3. **They go in unless the person takes them out.** The window has the unit, which can be written by hand, and one box for each of
   the others. The text is `41.7~MPa (SE~0.8, $n$~=~16)`, with the words of the language of the manuscript, and every number in it is a
   `\kqvalue` of the same record: `/uncertainty`, `/low`, `/high`, `/n`.
4. **SE and SD are named.** A "±" is written only when the table itself says "±", because it does not say which of the two it is.
5. **Rounded together.** What says how sure a number is has its decimals, unless that would write a zero.
6. **A negative number has a minus** in the PDF and in the window, not a hyphen.

## Consequences

- A number put in before keeps its record and its name. The same cell put in again is another record when its table says more of it.
- The statistics behind a number are checked apart: the agent records what it found as a check of the method of a claim, with its scope,
  when the person lets it (`claim_check`).
- What the columns mean is only as good as their names. Describing them is a separate unit of work.
