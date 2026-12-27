# ADR-0096 — What is to read, what was read, and what I take from it

**Date:** 2026-12-27
**Status:** Accepted. The maintainer approved it as part of the proposal of 2026-12-26; its shape was decided while it was built and is open to change once it is used.
**Implementation:** built 2026-12-27.
**Extends:** [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md), [ADR-0056](0056-pdf-reader-and-annotations.md)

## Context

A library of some hundred works does not say which of them the person still has to read, nor what each one was worth to them. The notes keep what they saw in a passage. The sentence that a person says of a paper when a colleague asks, "what I take from it", had no place, and the agent could not know it.

## Decision

1. **A reference is to read, read, or nothing was said of it.** The person marks it, in the details of the reference and in the reader. Opening a PDF marks nothing.
2. **What was read can have a sentence: "What I take from it".** It is short on purpose; what is longer is a note. It stays when the mark changes.
3. **It belongs to the project** (`.kinquiria/reading.json`), not to the library: what a work gives to one study is not what it gives to another, and a shared library that cannot be written to has its marks too.
4. **A reference that was joined with another keeps its mark**; of two marks, the newest counts.
5. **The Filters of the Library find what is to read and what was read.** No column and no counter: a list of debts is not what a person needs to see each time.
6. **The agent reads it and never writes it** (`reading_list`, and the reference that is given with a message). The sentence is the person's reading of the work, not a quotation of it: what a work says is still looked for in its text and cited, and when the two do not agree the agent says so.

## Alternatives

- **To mark as read what was open for a while.** It would be right often and wrong without a sign, and "read" is something that a person says.
- **A tag.** Tags belong to the notes and the keywords to the vocabulary; a state among them would be counted as a subject.
- **Stars or an order of priority.** Nobody asked for it, and an order that is not kept up to date misleads.

## Consequences

- The library exported to another program does not carry the marks.
- Two people with the same project share one mark for each work.
