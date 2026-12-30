# ADR-0023 — Pre-submission readiness: checks that quote their evidence, and an AI-use statement from provenance

**Date:** 2026-10-26
**Status:** Accepted (intent, 2026-12-10, acceptance review; built 2026-12-24). History: Proposed (no spike run)
**Implementation (2026-12-24):** `packages/writing` reads the text (rules, numbers, sentences); `workbench-server/src/submission.ts` puts the check together and keeps it; `renderer/views/files/check/` draws `submission-check.html`. See the amendment of that date for what is not built.
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0006](0006-structural-locators.md); [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0013](0013-desktop-workbench.md); [ADR-0019](0019-systematic-review-as-ledger-records.md); [ADR-0021](0021-measuring-our-own-recall-and-extraction.md); [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md)

## Context

Authors now run a manuscript through tools before submitting. Paperpal's checker runs 30+ checks and "Journal Fit". Penelope.ai and StatReviewer check journal requirements and reporting guidelines inside publishers' systems. Community checkers mark each CONSORT/PRISMA/STROBE item present, partial or missing and quote the passage. statcheck recomputes a p-value from the reported statistic and degrees of freedom; GRIM tests whether a mean is possible for the stated N. q.e.d and several reviewer-persona tools structure a manuscript into claims and point out gaps. ICMJE, COPE and JAMA ask authors to disclose AI use.

Most of this is deterministic or a matter of finding a passage. It fits the ledger better than it fits a chat. We already fail closed on untraceable figures, tables and numbers, check the bibliography, and keep claims with scoped checks. What we lack is the checks above, and a way to say what the agent wrote.

Constraints:

1. **A check is scoped, versioned and quotes its evidence** (ADR-0001, ADR-0006). No overall "ready" score.
2. **A tool's rules belong to a version.** Journal requirements and guidelines change; a result is bound to the version it used.
3. **Deterministic first.** A model may find the passage for a guideline item; it does not decide that the item is met.
4. **The disclosure statement is a fact about records, not about style.**
5. **UI needs mockup pages** ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)).

## Decision

1. **Journal requirements are data.** A requirement set is a versioned record: word and figure limits per section, required sections, reference style (a CSL file), required statements (data availability, conflict of interest, AI use), file formats. It is imported from a person's entry or from a published template, never scraped silently. The set records its source and date. A manuscript is checked against the set the person selected, and the report shows that set's version.

2. **Reporting-guideline checks list every item.** For a chosen guideline (PRISMA, CONSORT, STROBE, and others added as data), each item has a state: `present` with the quoted passage and its locator, `partial`, `missing`, or `not applicable` with a reason. A model may propose the passage; a person or a deterministic rule confirms `present`. The guideline's version is part of the result. The report states what the guideline does **not** cover.

3. **Numeric consistency is recomputed.** Deterministic checks, run on the text and on ledger values:
   - reported test statistic, degrees of freedom and p-value agree (statcheck-style, APA patterns, with stated limits);
   - a reported mean is possible for the stated N and precision (GRIM-style);
   - percentages sum and match counts;
   - a number in the text equals the ledger value it is bound to (the fail-closed rule, extended to typed numbers that are bound to nothing);
   - sample sizes agree between abstract, methods, tables and figure captions.

   Each finding shows the passages involved and the arithmetic. A finding is a question to the author, not an error verdict: the checks have known false positives and negatives, and the report says so.

4. **Reference integrity** extends `checkBib`: every `\cite` key resolves to a library source with a resolved identity; a source flagged retracted by any provider is listed with the provider and date (ADR-0020 supplies the signal); a reference to a work not found in any provider is reported as unresolved, not as wrong. Titles, years and authors are compared with the library record and differences are listed.

5. **Whole-manuscript blind review.** `review_panel` (ADR-0012) can be run on the manuscript as a unit, with reviewers framed by role (methods, statistics, domain, clarity) and the `judge` mapping agreement and disagreement. Each review is stored as its own check, as for claims. The output is findings with quoted passages, a ranked list, and no accept/reject recommendation and no score.

6. **Claim coverage.** From the ledger, list claims in the text with no evidence link, with only `mentions`, with one source, or with checks missing in a dimension (ADR-0001), and text sentences that look like claims but are bound to none. The first list is exact; the second is a proposal.

7. **The AI-use statement is generated from records.** The sidecar knows which spans were accepted agent proposals (ADR-0022 decision 7) and which tasks the agent ran. The statement lists, in words: tools and models used, the tasks (literature search, screening proposals, drafting, language editing, analysis code), the sections touched, and that a named person reviewed and accepts responsibility. Layer-1 rule suggestions are not AI use and are not listed as such. The person edits the statement before use. It is a draft.

8. **No readiness score and no pass/fail.** The report is a list of findings grouped by check, each with its scope, version, evidence and its known limitations. "Ready to submit" is the person's decision.

9. **Local.** None of these checks needs a service. Guideline passage finding and panel review use the configured model; the rest do not.

10. **Measured before claimed.** Each check is run on a frozen set of manuscripts with known issues (planted and real) under ADR-0021's method, and the report says how often it missed and how often it raised a false alarm.

## Options considered

### Option A — Send the manuscript to Paperpal, Penelope or similar

- **Pros:** Mature, journal-specific.
- **Cons:** Unpublished work leaves the machine; no access to ledger bindings; each check is a vendor's opinion, not a scoped check.
- **Rejected because:** of constraints 1 and 3, and local-first. A person may still use them outside the app.

### Option B — A single AI reviewer prompt

- **Pros:** Cheap, immediate.
- **Cons:** Prose in a chat; not queryable, not versioned, not comparable across revisions.
- **Rejected as the design, kept as the spike.**

### Option C — A "readiness score"

- **Pros:** Easy to show.
- **Cons:** A global verdict (ADR-0001), and it invites optimising the score.
- **Rejected because:** of ADR-0001.

### Option D — Build an AI-text detector to pre-empt journals' tools

- **Pros:** Anticipates what some editors run.
- **Cons:** Unreliable; and we know the provenance directly.
- **Rejected because:** the AI-use statement from records is stronger and honest.

## Consequences

### Positive

- Findings with quotes and arithmetic that an author can verify in a minute.
- The existing fail-closed rule extends to numbers typed by hand.
- Guideline coverage becomes inspectable and repeatable across revisions.
- The AI-use statement is exact, and cheap for the author.
- Reuses panels, checks, sidecar and library; little new machinery.

### Negative

- **Rules are maintenance.** Guidelines, journals and CSL files change; a stale set gives confident wrong answers. Each set shows its date and source.
- **Numeric checks have limits.** Regex extraction of statistics misses non-APA formats, tables as images and rounding conventions. False alarms will annoy.
- Guideline item matching needs a model to find passages; its misses look like "missing".
- Whole-manuscript review is costly in model calls and subject to the same blind-panel limits as claims (shared training data, correlated errors).
- The AI-use statement depends on the sidecar being complete. Text pasted from elsewhere is not recorded, and the statement says it covers only what the app saw.
- Journal requirement data entry is manual work until a trusted source exists.
- Needs mockup pages: a readiness panel, a guideline checklist view, a statement draft.

### Neutral

- Does not decide that a paper is sound.

## Compliance

- **ADR-0001:** each check scoped, versioned, no global status.
- **ADR-0006:** quotes carry locators.
- **ADR-0012:** panel review and the `verifier`/`critic` postures.
- **ADR-0013:** manuscript sidecar as the source of origin records.
- **ADR-0020:** retraction signal for reference integrity.
- **ADR-0021:** measured before claimed.
- **ADR-0022:** origin of accepted rewrites.
- **[The mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification):** no UI before a mockup.
- **Reconsider if:** on the maintainer's own manuscripts the numeric checks produce more false alarms than findings, or if journals begin to require a machine-readable AI-use format that differs from a prose statement.

## Amendment: acceptance review (2026-12-10)

**Accepted as intent.** ADR-0066 listed it as waiting; it is now built before the release. `checkManuscript` and `checkBib` in `packages/writing` are the only parts that exist.

**Changes to the decision, to build:**
1. Decision 7: the AI-use statement is a draft made from the provenance. The sentence that a named person reviewed the text is written only after that person confirms it; the application never asserts it.
2. A number the checks cannot read (a table kept as an image, a figure) is reported as "not checked", never among the ones that pass.
3. The retraction line of decision 4 gives the date of the last check (ADR-0020) and says "not checked" when there is none.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment: as built (2026-12-24)

1. **No rules and no checklist come with the application.** Decision 1 and 2 name guidelines "added as data": the person writes them or loads a file, and each has its source and the day it was taken. None was invented, and none of the published ones is copied before its licence is known.
2. **An item is present only when a person says so.** A model suggests a passage; its words are looked for in the text, and words that are not there are no suggestion.
3. **A sentence that looks like a claim** (decision 6) is found by a few words in English and Spanish. The page says so.
4. **GRIM** is applied only where the text speaks of answers on a scale of points, because it holds only for whole numbers.
5. **The reference style** is compared by its name in LaTeX, not with a CSL file (decision 1).
6. **The statement** is made from the work of the whole project, not of one manuscript, because a conversation is tied to no manuscript.
7. **Not built:** the measurement of decision 10. The page says that how often it is wrong has not been measured.

## Amendment: the letter to the editor and the answer to the reviewers (2026-12-26)

1. **Both are ordinary files beside the manuscript**, `cover-letter.md` and `answer-to-reviewers.md`, or the next free name. They have no page, format or store of their own. The person asks for them in the menu of the manuscript (`files-manuscript.html` #letter, #answer).
2. **The server writes the request to the agent from the records:** the title, the abstract, the rules of the journal, the claims that the text gives values of with their evidence, and the statement on the use of AI when the journal asks for one or the manuscript has it. The comments of the reviewers go whole, as data and not as instructions, split into points by fixed rules. Where the points cannot be told apart, what one reviewer wrote is one point.
3. **What changed is compared, not remembered:** the list of changes comes from a version with a name, because only those have the whole manuscript. With no version the agent may not say that something changed.
4. **The agent suggests a new file, and nothing is written until the person accepts it.** What only the authors know is left in sight as `[to complete: …]`.
5. **The answer is checked without a model:** each point has to be in its quotations, word for word. The suggestion names the points that are not. This says nothing about whether the answer is good, or whether a link is on the right change.
6. **A link in a Markdown file to a file of the project opens it**, at the line after `#L`.
7. **The comments can come from files** (2026-12-30): text, Word (.docx) and PDF, one or several. Their words go into the box, after what is there, and the person reads and corrects them before the agent is asked. They are read in the window, and the file is not kept. Word keeps the numbers of a list apart from its text, so they are counted again: without them the points of a reviewer cannot be told apart. The comments in the margin of an annotated manuscript are not read.
8. **Not built:** the check of the points after the application was closed between the request and the draft.

## Amendment (2026-12-27): the methods from the records

The statement on the use of AI is written from what is recorded (decision 7). A section of methods has parts that are recorded too, and that a person otherwise writes from memory, months later. "Methods from the records…", in the menu of the manuscript, writes them (`manuscript.records`):

- **The literature search**: the words of each search, the sources that answered, how many of their matches were read of how many there were, the years and the day. A search made again is told once, as it was the last time. Up to twelve are told, first those that gave works to the library, and the others are counted. How many of the searches a language model worded, and which model, is said.
- **The data and their analysis**: the analyses that made the kept results, the data each one read, the data that are kept as they came, and what the last complete run from the beginning gave, also when it was not the same.
- **The programs**: the language and the packages that were asked for, with their versions, only when an analysis made a kept result.
- **Each systematic review** that was searched: the methods of its report (ADR-0019 decision 7), from the same function.

It is in the language of the manuscript. It says what was done and never why, and the window says what it cannot say: how the data were measured and why each analysis was chosen. The person leaves parts out, and the rest goes in as one suggestion of theirs, at the end of the section of methods or in a section that is made before the references. Its words are changed there, as any text.

The agent gets the same parts from `manuscript_have` with the type `methods`, and is told to say nothing of the search, the data, the analyses or the versions that neither they nor the person say.
