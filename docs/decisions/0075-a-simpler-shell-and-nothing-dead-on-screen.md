# ADR-0075 — A simpler shell, and nothing on screen that does nothing

**Date:** 2026-12-23
**Status:** Accepted (maintainer, 2026-12-23: the rules of the interface review, and icons without names in the side bar unless the person asks for them)
**Implementation:** built: the shell, and the pages one by one (`shell-foryou.spec.ts`, `parity.spec.ts`).
**Supersedes:** "drawn in the unavailable state" for what is not built, in [ADR-0033](0033-map-and-notebook-agent-proposals-claims-and-backlinks-not-built.md), [ADR-0034](0034-manuscript-review-comments-claims-and-pdf-preview-not-built.md), [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) and [ADR-0066](0066-first-version-scope.md) section 2; the Agent, Review and Claim tabs of every dock
**Related:** [ADR-0013](0013-desktop-workbench.md); [ADR-0073](0073-analysis-scripts-beside-notebooks.md)

## Context

A review of the interface on 2026-12-23 read the 72 records of that day, the 70 mockup pages and the code. The records decide 418 features that reach the screen; 144 are built, 72 in part and 199 not. 53 of the 70 pages show 40 or more controls at once, the worst 90. *Review* did nothing in any of its ten docks, and the same answer to a suggestion had five names. The maintainer does not want a person to be overwhelmed.

## Decision

1. **What is not built is not drawn in the application.** The mockup draws the finished page. The parity list names each element that is missing and the unit that will build it.
2. **What is built and cannot work now is still drawn, with the reason:** no network, no model, no environment, read-only.
3. **Six places and Settings:** Agent, Files, Library, Notes, Analysis, Claims. Environments opens from Analysis and from Settings.
4. **The side bar shows icons only.** The name is the tooltip and the accessible name. *Settings > Appearance > Side bar* can show the names too.
5. **The dock has *Agent*, *Details* and *Review*,** and at most one tool tab of the view. *Review* appears when there is something to review.
6. **The status bar shows what runs and what is wrong.** An idle kernel, the environment, the encoding and a working sandbox are not shown there.
7. The other rules and limits are those of the review:
   - Daily work is in view, weekly work is one click away, audit detail is under *Details*, and set-up is in Settings.
   - One list, *For you*, holds what waits for the person. It leads to the place, and answers in the row only when the question is small.
   - A suggestion is *Accept / Reject* and a permission is *Allow / Deny*. A decision is taken once, with no second dialog.
   - One filled button per region; the actions of a row appear on the selected, hovered or focused row; one *Filters* and one *…* per page; a folded section shows its count.
   - Plain words. An explanation lives in the empty state or behind an information button.
   - Limits of a page: 40 controls in view when it opens; 6 controls and *…* in its header; 5 sections in a side panel; 3 tabs and one tool tab in a dock; 3 items in the status bar when nothing is wrong; 8 rows in a context menu; 8 rows in Settings.
   - Never hidden, whatever the page: evidence against beside evidence for; *inconclusive* and *not checked*, never shown as a pass; the *n* of every figure; what was not found or not enriched; a passage that lost its place; a save conflict and the unsaved mark; what a cut diff or output leaves out; a blocked suggestion and its reason; the state of the kernel; an overridden setting. There is no single "verified" mark.

## Consequences

- *Positive:* fewer controls on every page, and no control that does nothing.
- *Negative:* an absent function no longer announces itself. The parity list has to be kept, or a feature could be forgotten.
- Every mockup, accessibility baseline and parity entry changes.

## Amendment 2026-12-24: the agent without a model

The maintainer asked for it: AI is optional, so a person who never set up a model must not meet controls that need one. It replaces "no model" in decision 2 with these cases. The mockup of any page draws the first and the third with `?model=none` and `?model=down` in its address (`docs/design/mockups/no-model.js`).

1. **No model was ever set up.** A control that needs the agent, inside a page that works by hand too, is not drawn: buttons, rows of menus, offers and the words that announce them. No empty group, separator or heading is left behind.
2. **Where the agent is what the place is for,** one line says "The agent needs a model." and one button opens *Settings › Models*: the Agent page, the *Agent* tab of every dock, a review by the panel, the question of Discover, the empty review queue. What can be done by hand is said there and stays in front.
3. **A model was set up and cannot be used now** (no network, a key that is refused, a plugin that loads): decision 2 holds. The control is drawn, unavailable, with its reason.
4. **A provider is connected and no model was chosen.** The controls are drawn and answer. What they say, that a model has to be chosen, comes with the link to *Settings › Models*.
5. **Until it is known, nothing is drawn and nothing is said.** When a model is set up in Settings the controls appear without a restart.
6. One usable model is enough to draw every control. A model that only searches by meaning is not one of these: it does not answer.

`agent.status` says which case it is (`setUp`, `cause`). One hook and one line serve the whole application: `ui/AgentModel.tsx`.

## Amendment of 2026-12-30: what the mockups drew and will not be built

The list of allowances still named elements that were drawn and that no unit was going to build. Each was looked at again. What helps a person is built (see `tests/ui/parity-allowlist.json` for what is left); the rest leaves the mockups, so that they say only what the application is.

| Taken out | Why |
|---|---|
| The visual editor of a manuscript | A second editor of the same text, which has to understand every macro or damage it. The PDF beside the text, with the jump both ways, does that work. |
| TinyTeX in the setup | Tectonic is the LaTeX the application gives; whoever needs more has a TeX Live of their own, which is used, and is told which packages are missing. |
| texlab, GROBID | Nothing uses them. Completion and references are read by the application itself. |
| Making an environment for Julia | IJulia is not on conda-forge, the only place environments are made from (ADR-0061). A Julia kernel that an environment has is used. |
| "Require a review of calculations", "Ask before running code outside a notebook" | No part of the application read them. The confirmations that exist cannot be turned off, and what the agent runs is isolated (ADR-0042). |
| Comments on a file of code or text | A comment belongs to a text that others read: manuscripts and claims have them. In code, a comment is a line of the code. |
| "Keep" and "Make a note" for an interactive output | What is kept can be shown and checked again later. A page that runs its own code is neither; the figure or the table behind it is kept. |
| "Runs of this notebook", "Compare…" | Only the last run of a cell is kept, as in Jupyter. What is worth comparing is kept, and "Run again and compare" compares it. |
| "Repair the environment…" | No run is refused for the versions of its packages, so there is nothing to repair before running. |
| "Used by" of an environment | It is not recorded, and guessing it from the last runs would say that an environment can be removed when it cannot. |
| "used in claim C-004" beside a kept output | The claim says what it rests on. The way back is in Claims. |
| "Take the newest value" | The macro always prints the value of the accepted claim, so it is the newest. |
| "Research session with Codex" | The application has one agent. Another program works with a project from its own window (ADR-0083). |
| "Invite a person…" to a review | A review copy is sent and its answer comes back as a file (ADR-0086); nobody has to be invited. |
| "Also let coding agents remember it" for a note | The agent reads the notes of the project already, so a second copy in its memory could only grow old. |
| "Link to a claim…" in the menu of a manuscript | The value of a claim ties the text to it, and the application checks that the two agree. A sentence tied by a comment would be a mark that nothing checks. |
| "Tidy the LaTeX" | It needs `latexindent` and its Perl modules, which most computers do not have, and it rewrites lines that others are reviewing. The editor indents while the person writes. |
| Suggestions of the agent in a data file (*Review* of a table) | Data are kept as they came. A column that is worked out, or a row left out, belongs in a script or a notebook that says how, and can be run again. |
| Accepting evidence that the agent marked in a PDF (*Review* of the reader) | "Find evidence in this PDF" asks the agent, which answers with the words and their page. The person reads the passage there and uses it as evidence with the bar that every passage has, so there is one way and not two. |
| The page of two readings of a claim, side by side | The panel of reviewers (ADR-0079) does it with readers that do not see each other and a third that compares them. |
| The open problems inside a theme | They are in Claims, once. A theme says how many its references state and leads to them (ADR-0017). |
| A list of sites and of folders for the commands of the agent | Every command says which files and which sites it uses, and the person is asked with them in front (ADR-0042). A list that stays would give to commands of tomorrow what nobody read. An answer can still be remembered, and forgotten, in the same page. |
| "How isolation works" | Its first line says what is isolated and what is not, and the application checks again by itself. |
| Which reader reads each part of a PDF; a reader outside this computer | The application has one reader, and what it could not read is said in the PDF itself. A printed table and a formula are read by the model that the person already uses, asked each time. |
| "Keyword variants suggested by the model", in Settings | It is work on the vocabulary and is in Library, where the suggestions are. |
| "How well the agent does" in a review | It needs works that two people decided, which one person's project does not have. The protocol says that it is not measured, and the report how often the person changed what the agent said. |
| "Other agents" | Another program works with a project from its own window, and what it may do is in the same page (ADR-0083). |
| File viewers to install | Those there are come with the application: a file opens, and nothing is installed first. |
