# ADR-0017 — Open problems and their resolutions: gaps per theme, mapped over time

**Date:** 2026-10-25
**Status:** Accepted (built in part, 2026-12-25). History: Proposed (no spike run); Accepted as intent (2026-12-10, acceptance review)
**Implementation:** built in part. Built: the record kinds `problem` and `problem-link` with the relations `poses`, `reaffirms`, `addresses`, `resolves` and `disputes`, each link with its passage and its locator check (`packages/ledger/src/problems.ts`); what the agent proposes waits outside the ledger until a person keeps it (`problems_propose`, `packages/harness/src/problem-proposals.ts`); the server methods `problems.*` and the task that reads the library (`packages/workbench-server/src/problems.ts`); the page, beside the claims (`docs/design/mockups/problems.html`, `views/ledger/Problems.tsx`), which counts later works in words and stores no `open`/`solved` state. The page filters by the themes of the works that state a problem, and says under a work that solves one problem which others that work states (amendment of 2026-12-26). What the agent proposes as `resolves` or `disputes` is read again by a second model call. Two problems that are one are merged and separated by a person, and the agent can propose it (`problems_same`; amendment of 2026-12-30). The works that cite those stating a problem are looked for from the problem itself, and the search for problems is told which claims are weak (amendment of 2026-12-30, second). Not built: the case family that measures the proposals. The trial of option D was done once on 2026-12-25 on a demonstration library: every proposal rested on its passage, and nine of twelve problems were missed, which the page says before the agent is asked.
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0007](0007-grounded-retrieval.md); [ADR-0010](0010-acquisition-and-enrichment.md) decision 8; [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0016](0016-ledger-and-code-harness.md); classification epic #162, cases #164, spike #165, taxonomy #174, assignments #175

## Context

A researcher working on a theme, or on one sub-theme of it ("x.1.1"), wants to know what is not solved there. Nothing in the system answers that today:

- The ledger stores claims and evidence links with `supports`, `refutes` and `mentions` (`packages/ledger/src/index.ts:84-107`). A claim is a statement judged now. It has no history.
- The library knows which sources exist, how they cite each other and, with #174, which themes they belong to. It does not know what a source says is still open.
- The grounding brief stops the agent from filling a gap from memory (`packages/harness/src/delegation/grounding.ts:15`). That avoids inventing, but it does not look for what is missing.

A gap also has a history. A problem stated as open in a 1985 paper may have been solved years later, in more than one way, partly, or under one reading of the problem and not another. A later paper may show that an accepted solution falls short, or say that the problem is still open. A solution often opens new problems. If these links are recorded, the knowledge base is connected by problems and how they were solved, not only by citations.

Four constraints carry the weight:

1. **Missing from the library is not missing from the field.** ADR-0005 already says that zero returned references does not mean a paper has no citations. The same applies here: finding no resolution among the library's sources does not mean the problem is open.
2. **There is no global verdict** (ADR-0001). "Solved" is a judgment about one resolution, under one reading, with its checks. It is not a status of the problem.
3. **A citation is not a resolution.** A paper that cites a 1985 problem may solve it, attempt it, restate it or only mention it.
4. **The agent proposes; a person decides** (ADR-0014). Every problem and every link enters as a proposal.
5. **Nobody should have to link papers by hand.** The point is to sort and group ideas, here the lack of knowledge on a theme, so that a researcher can follow a gap without first relating every paper. The map must therefore organise itself from proposals, and the researcher decides afterwards.
6. **The classification model does not reason deeply.** A title and an abstract say too little about whether a later paper solves an earlier problem. The text it classifies must already contain an analysis of the problem.

## Decision

1. **Two kinds of gap, kept apart.**
   - **A coverage gap** is in the library: a theme with few sources, years with none, unresolved references, sources with no full text. It is mechanical, it is counted, and it carries its denominator, like the networks of ADR-0011.
   - **A field gap** is an open problem recorded with evidence (decision 2).
   - A coverage gap never becomes a field gap by itself. It becomes a question for discovery (ADR-0008), and the queries run and their coverage are recorded.

2. **An open problem is a ledger record.** It holds:
   - an id;
   - a statement;
   - a **required** `scope`, the single reading under which resolutions are judged (ADR-0001 amendment, rule 1);
   - the themes it belongs to, bound to the taxonomy (#174; a taxonomy has no versions, superseded by [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md));
   - one or more `poses` links: the source version, the locator and the quoted passage where it is stated as open.

   It lives in the ledger because it is something the project believes, and the ledger is the only epistemic authority (ADR-0016).

3. **Problem links record what later work did.** Each link has a relation, a source version, a locator and, where the format allows, a quote. Locators are mandatory, as for evidence links.

   | Relation | Meaning |
   | --- | --- |
   | `poses` | The source states the problem as open, including when it leaves it for future work. |
   | `reaffirms` | A later source says it is still open. This dates how long the problem persisted. |
   | `addresses` | The source works on it without claiming to solve it. |
   | `resolves` | The source solves it under the problem's scope. Several `resolves` links may coexist, one per method. |
   | `disputes` | The source shows that a given `resolves` link falls short. It targets that link, not the problem. |
   | `opens` | A resolution leaves a new problem. It targets another problem id. This is what chains the map: problem, resolutions, the problems they open. |

   `resolves` and `disputes` must hold under the declared scope. A solution under a different reading is either `addresses`, or a separate problem with its own scope. The scope is not quietly widened.

4. **No stored status.** The problem view is derived. Per problem it shows:
   - the links by relation, each with its state: proposed, confirmed, overridden or unstable, as for theme assignments (#175);
   - the checks on each `resolves` and `disputes` link;
   - the date of the earliest `resolves` and of the latest `reaffirms`.

   The view's wording is "no resolution among N sources in the library, searched on providers P up to date D", never "open". It is "2 resolutions, 1 disputed", never "solved".

   **Proposed links organise the view before a person confirms them.** The map is grouped by theme and by problem from the start, with every proposed link marked as proposed. A researcher confirms, overrides or rejects links later, one at a time or in groups. A confirmed-only mode shows only what a person decided (as in #177). Proposals never feed a check, a manuscript or a handoff as if they were confirmed.

5. **Links are checked like evidence links.** Each `resolves` and `disputes` link gets a semantic-support check (ADR-0001): does the passage do what the relation says, under the scope? The verifier posture runs it, and a blind panel can be used (ADR-0012).

6. **How candidates are found.**
   - **Gap analysis for a theme** is a `scout` task (ADR-0012), not a new posture. Given a taxonomy theme, it reads:
     - the theme's coverage gaps;
     - contradictions already in the ledger (claims with both `supports` and `refutes` links);
     - claims with a single source;
     - passages in the theme's sources that state limitations, open questions or future work, found with grounded retrieval (ADR-0007) and quoted with locators.

     It returns proposed problems. It writes nothing.
   - **Resolution candidates** for a problem, proposed or confirmed, come from:
     - incoming `CitationEdge`s to the posing source;
     - forward expansion from it (ADR-0010 decision 8), with depth and budget chosen by a person.

     Each candidate is analysed (decision 7) and classified (decision 9). The result is a proposed link with its analysis and the passage it rests on. Reaching a citing paper is not a resolution (constraint 3).

7. **The classifier reads an analysis, not a title.** Classification has two stages:
   1. **Analysis.** A capable model, as a `worker` task on a declared surface (ADR-0012), reads the full text around the problem and the candidate passage. It writes a structured analysis with fixed fields:
      - the problem as posed, with its scope and the quoted `poses` passage;
      - what the candidate source says it does about the problem, quoted with locators;
      - the method, and the conditions or assumptions under which it works;
      - how those conditions compare with the problem's scope: the same, narrower, wider or different;
      - what the source says it leaves open or for future work.
   2. **Classification.** The classification model receives that analysis and returns a relation, or abstains.

   Three rules keep the stages honest:
   - **The analysis describes; it does not conclude.** It has no field for the relation and must not say "this solves it". Otherwise the classifier would only copy the analyst's verdict, and what is measured would be the analyst.
   - **Every field rests on a quote.** A field the sources do not support says "not stated in the source". A paraphrase with no quote is not allowed.
   - **The analysis is part of the packet.** It is stored, hashed and shown with the proposal. A case in the frozen set (#164) freezes its analysis together with the analyst's model and prompt version. A new analysis is a new packet.

8. **Identity follows ADR-0005.** The same problem stated in two papers is a second `poses` link, or a `reaffirms` link if it is later. Merging two problems is proposed and never done on text similarity alone. Merges and splits are reversible.

9. **The classifier gets two tasks from this** (epic #162).
   - **Themes for problems.** A problem is assigned to themes with the same `theme` family, routes `none`/`other`/`unclear`, states and abstention as a source (#175). Its packet is the problem part of the analysis: the problem as posed, its scope and its `poses` passage. This assignment is what makes "gaps in x.1.1" a query.
   - **The relation of a citing passage to a problem.** This is a new family, `problem-relation`, with candidates:
     - `addresses`, `resolves`, `disputes`, `reaffirms`, `opens`;
     - `none`, for a citation that only mentions the problem;
     - the abstention route `unclear`.

     Its packet is a new kind, `problem-analysis`: the analysis of decision 7. The current tooling accepts only `title` and `title+abstract` packets, so this needs a schema change. The family enters the frozen case set on the same terms as the others: a person writes the references, and the set is frozen before any output is seen.
   - **The #165 gate applies unchanged.** Until the decision-model spike passes, problem themes and problem relations come only from agent proposals and from a person.
   - **The spike measures the analysis.** The #165 spike for this family compares the classifier on the analysis against the classifier on the raw passage, on the same frozen cases. If the analysis does not improve agreement with the references, its cost is not justified.

## Options considered

### Option A — A problem as a claim ("P is open"), judged with `supports` and `refutes`

- **Pros:** No new record kind. The checks, views and handoff already exist.
- **Cons:** "Refuted" cannot say "solved in three ways, one disputed". It also loses `opens`, so problems cannot be chained, and it loses `reaffirms`, so persistence cannot be dated. The claim's truth changes over time, while a claim is judged as of now.
- **Rejected because:** the history and the chaining are the point of the feature.

### Option B — A stored `open` / `solved` status on the problem

- **Pros:** Simple to filter and display.
- **Cons:** A global verdict, which ADR-0001 rules out. It goes stale silently when a `disputes` link or a new source arrives.
- **Rejected because:** it violates ADR-0001. A derived view gives the same filter with its evidence.

### Option C — Problems in the library instead of the ledger

- **Pros:** A library is shared across research projects (ADR-0009), so a map of problems would be reused from one project to the next.
- **Cons:** Whether a passage resolves a problem is a judgment, not bibliographic metadata. Putting judgments in the library makes it a second epistemic authority.
- **Rejected because:** of ADR-0016. Reuse across projects is better served by exporting and importing problems with their links. **This is the choice most worth revisiting** if per-project maps turn out to be duplicated work.

### Option D — Gap analysis as a prompt only, with no records

- **Pros:** Cheapest. It can be tried tomorrow.
- **Cons:** The output is prose in a conversation. It cannot be queried, linked, checked or updated when a new source arrives.
- **Rejected as the design, kept as the spike:** the first experiment should be exactly this prompt, run on one real theme, to see whether the proposed problems and links are worth recording.

## Consequences

### Positive

- "What is not solved in x.1.1" becomes a query with evidence and a denominator, not an answer from memory.
- The base is connected by problems and their resolutions, which is closer to how a field moves than citation alone.
- `reaffirms` and the dates of `resolves` make persistence visible: "stated in 1985, still reported open in 2010, first resolution in 2016".
- Most of it reuses existing machinery: taxonomy, citation edges, expansion, retrieval, checks, proposals, the `scout` posture and the case tooling.

### Negative

- **More human labelling.** The new classification family adds to #164, which is already the gate for the epic. Writing references for `resolves` versus `addresses` takes domain expertise, and reviewers will disagree more than on relevance.
- **It depends on full text.** Limitations, future work and resolution claims sit in the body of a paper, not in its abstract. Sources without full text (ADR-0010) or with locators that reach only some formats (ADR-0006) will be under-covered, and the view must count them.
- **Scope can hide the answer.** As in ADR-0001, a narrow scope makes a resolution appear and a wide one makes it disappear. Scopes are written before resolutions are judged, and they are reviewed.
- **Coverage bias stays.** The library holds what the person collected. A problem that looks long open may simply have been solved in a venue that was never searched. The view's wording (decision 4) states this, but it does not remove it.
- **The analysis costs one capable-model call per candidate.** Forward expansion from a well-cited paper can reach hundreds of citing passages. Analysis runs within the expansion's budget, and candidates beyond it stay unanalysed and counted.
- **The classifier inherits the analysis's errors.** A missed condition or a misplaced quote leads to a wrong relation that looks well-founded. Showing the analysis and its quotes with every proposal is the only defence, and it relies on the researcher reading them.
- **A self-organising map can look more settled than it is.** Proposed links are visible before anyone checks them. The proposed marking and the confirmed-only mode must stay obvious in the UI.
- Two new record kinds, a new relation set and a new packet kind add to the schema, the views and the migration surface.

### Neutral

- The agent's role does not grow. It reads, proposes and cites. A person confirms problems and links, after the map is built rather than before.
- No new posture is needed.

## Compliance

- **ADR-0001:** no global status; links judged under a declared scope; semantic-support checks on `resolves` and `disputes`.
- **ADR-0005:** citation is not assessment; identity, merges and splits are proposed and reversible; the absence of a result is not evidence.
- **ADR-0007:** retrieval finds passages; it does not establish that they pose or resolve anything.
- **ADR-0012:** gap analysis is a `scout` task; checks use the verifier posture.
- **ADR-0014:** everything enters as a proposal bound to revisions.
- **ADR-0016:** problems are epistemic and live in the ledger.
- **Epic #162:** adds the `problem-relation` family and the `problem-analysis` packet, behind the existing #164/#165 gate.
- **Reconsider if:** the Option D spike on a real theme yields problems a person would not record, or yields resolution links that a person rejects most of the time; or per-project maps keep duplicating the same problems (then revisit Option C).

## Amendment: acceptance review (2026-12-10)

**Accepted as intent.** Nothing is built. ADR-0066 does not name this record; it is built before the release like the rest.

**Changes to the decision, to build:**
1. Decision 4: the view shows confirmed links by default. Proposed links are a separate layer the person turns on, drawn differently, so a map made by a model never looks settled.
2. The wording of an open problem counts what was read: "no resolution recorded in this library (N sources)". Never "unsolved" and never "a gap in the field": absence in a library is not evidence (ADR-0005).
3. The model that writes the analysis and the model that classifies are of one kind. Before either is used, their agreement with a person's labels is measured on a frozen set (ADR-0021), and the figure is shown with its set and date.
4. The Option D spike on one real theme of the maintainer's library comes first and its result is written here.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment (2026-12-26): what a solution leaves open is read, not recorded

`opens` is not a relation that a person or the agent writes. A work that resolves one problem and poses another already has
both links, each with its passage, and they say the same thing. The page reads the chain from them: under a work that says it
solves a problem, it names the other kept problems that the same work states ("Leaves open P-003"), and each one leads to it.
A third record would repeat the two, and could contradict them when one is withdrawn.

A problem has no theme of its own either. The filter by theme shows the problems stated by works of that theme. The tree of the themes counts them, and Details of a theme leads to them with that filter on; a theme does not draw them a second time.

## Amendment (2026-12-26): the second reading of what is said to solve or to dispute

Decision 5 is built where the risk is: when the agent proposes that a work `resolves` a problem or `disputes` a solution, a
second model call reads the page before the proposal waits. It is given the problem, its scope, the statement, the quoted
words and the page; it is not given who proposed the link, nor why. Its answer (yes, no, cannot tell) and one sentence are
stored as a `semantic-support` check on the link, and enter the record with it when a person keeps it.

- It decides nothing. A link that the reader does not support is shown with its reason, and a person can still keep it.
- No answer is no check: without a model, or with an answer that cannot be read, the page says nothing about it.
- A link that a person writes is not read again: they chose the words and what they say.
- One reader of one page is a weak check, and the record says so.
- **Measured the same day on pages written for it** (Claude Haiku 5.5, each three times). On 18 pages that the question had not
  been adjusted with, it was right in 17: no page without the support was given one (0 of 10), and 7 of the 8 with it were seen. These pages are
  short and clear, and are not real articles labelled by a person, which decision 3 of the amendment above still asks for; no
  figure is shown in the application until then.
- The question asks for a result that the work itself reached under the conditions, and does not take the limits a work
  names for a no. The reason is asked for before the answer: the other way round the model gave the right reason and the wrong
  answer.

## Amendment (2026-12-30): two problems that are one

Decision 8 is built as follows.

- **A merge is a mark.** The problem that is absorbed keeps its record, its number and its links, and gains `mergedInto` with who said so and when. Reading puts its works with those of the other, which keeps its sentence and what it applies to. Separating takes the mark away, so each comes back with exactly the works it had, those added meanwhile included. The same passage said to do the same in both counts once.
- **Only problems of one library**, because a problem rests on the references of its library, and only those a person kept.
- **The agent proposes, with its reason** (`problems_same`), as the first part of the task that looks for problems. It is asked whether a work that solves one under its conditions solves the other, and told that the same subject or the same words are not enough. The proposal is shown on both problems, with the other's sentence, its conditions and the reason, and is not part of the record until a person merges them.
- **What was tried:** on the demonstration library, with one pair said in other words and one pair with the same words under other conditions, Haiku 5.5 and Opus 5.6 each proposed the first pair and not the second. One pair of each kind is a trial, not a measurement. Asked at the end of the task instead of at its start, Haiku proposed nothing.

## Amendment (2026-12-30, second): coverage, weak claims and the works that cite

**Coverage gaps (decision 1)** are in the page of a theme, part Coverage: the years with no reference, those with no full
text, the works cited often and not in the library, and the keyword with few references. Each leads to its search. They are
not given to the agent that looks for problems: it can only propose what a work says in its own words, and that a year has
no reference is not said by any work.

**Weak claims (decision 6)** are given to it: the accepted claims about which works disagree, and those with one piece of
evidence. They say where to look. A claim is never a problem by itself.

**Resolution candidates (decision 6)** come from *Look for more › Works that cite it…* on a problem. Discover opens with
only the works that state it as the start; the person chooses steps, years and requests. The walk keeps the problem, its
list is named by it, and when the agent assesses the list it judges each work by the problem and what it applies to. What
the person adds to the library is then read whole by *Look in my library*, which is where a link is proposed with its
passage: a title and an abstract do not say that a problem is solved (constraint 6).
