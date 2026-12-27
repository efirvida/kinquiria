# ADR-0094 — A kept result says when its data changed

**Date:** 2026-12-27
**Status:** Accepted. The maintainer approved it as part of the proposal of 2026-12-26; its shape was decided while it was built and is open to change once it is used.
**Implementation:** built 2026-12-27.
**Extends:** [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md), [ADR-0084](0084-a-result-of-the-person-is-evidence-of-a-claim.md), [ADR-0093](0093-the-package-to-deposit-is-an-ro-crate-folder.md)

## Context

A person corrects a row of a table of data. The figure in the article, the number in the abstract and the evidence of a claim were made before that, and nothing says so. The application already knew which files each run opened. It knew their size and their time, and it kept no trace of what was in them.

## Decision

1. **When a result is kept, the files its analysis had read are written in its record**, each with its path, its size, its time and its SHA-256. Of a notebook, they are the files opened up to the run of that cell, because a table is read in one cell and drawn in another. What the analysis writes itself is not its data. A file over 256 MB is told apart by its size alone.
2. **A file that had changed between the run and the keeping is marked then.** What was read is gone, and the result is old from its first day.
3. **Only a file that is there and is another counts.** The same content with another time, as in a copy of the project, is the same. A file that is gone or was moved says nothing.
4. **It is said where the result is used:** in the evidence of a claim and in "For you", over the figure and beside the number in the manuscript, in the check before submitting, in Kept results, and in the package to deposit. The words name the file.
5. **It stops being said when there is an answer.** The result was kept again and is the same, or it came out the same when everything ran again. When it was kept again and is another, that there is a newer one is what is said.
6. **Nothing runs by itself and nothing is replaced.** Whether the change matters is for the person to see.
7. **The agent is told too** (`kept_results`, and the claims to look at again).
8. **The package to deposit does not say that a result was made from a file that is another now.** That file is left out of what its action read.

## Alternatives

- **To compare the times of the files.** It needs no hash, and every copy of a project would mark all its results.
- **To keep a copy of the data with each result.** It would answer what changed, and it would copy large data many times. A person who wants it keeps the file as it came.
- **To run the analysis again when its data change.** It may take hours, and what the person wrote rests on what they saw.

## Consequences

- A result kept before this has no such record and says nothing.
- It follows one step. When a script writes a table that another reads, a change in the first data is seen only once that script runs again.
- Only what the kernel sees is known: a file opened by another program or by compiled code is not in the list.
