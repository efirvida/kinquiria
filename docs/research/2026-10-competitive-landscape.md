# Competitive landscape: AI services for scientific research

**Date:** 2026-10-26
**Purpose:** find what comparable services do, where we differ for scientific work, and which improvements are worth proposing.
**Status:** research note, not a decision. Proposals are in [ADR-0019](../decisions/0019-systematic-review-as-ledger-records.md), [ADR-0020](../decisions/0020-watching-the-literature-and-retractions.md), [ADR-0021](../decisions/0021-measuring-our-own-recall-and-extraction.md) and the issue list at the end.

## How this was done, and its limits

- Public web pages, vendor documentation, changelogs and a few papers, read 2026-10-26. No product was used hands-on and no account was created.
- **Almost every number below is the vendor's own claim** (sensitivity, accuracy, "months of work in a day"). Where an independent source exists it is named. None of it was reproduced.
- The owner's idea of searching Google was tried through the browser tool and stopped at a CAPTCHA (HTTP 429). Search engines and library guides (Deakin, UBC, HKUST, SMU, UNC) were used instead. Scite's site returned 403, so Scite is described from search snippets only.
- "Ours" below means what the repository does today, checked against the code and the ADRs, not what the ADRs hope for.

## The field in six groups

### 1. Evidence-synthesis assistants (the closest to what we do)

| Service | What it does | Notable, from its own documents |
| --- | --- | --- |
| **Elicit** | Research reports, a full *Systematic Review* workflow, a *Research Agent*, a shared Library, scheduled *Routines*, API and MCP | Systematic review "built for PRISMA 2020" (2026-05): boolean, MeSH and semantic search together; dedupe; up to 40,000 papers; **dual-review screening where the AI can be the second reviewer**; exclusion reasons with supporting quotes; extraction from text and figures, **every value one click from its quote**; PRISMA flow diagram, search strategies and study-characteristics table exported. Claims 97%/93% sensitivity/specificity on abstracts and a 1.0% hallucination rate on 5,100 data points (preprint). Routines re-run a task daily or weekly and report what changed. |
| **Consensus** | Search over 400M+ papers; *Research Agent* (Pro) and *Deep Review* (50–100 papers, up to 20 parallel searches, citation crawling) | *Consensus Meter* (yes/no/mixed over the top 20), Claims & Evidence table, research-gap heat map, **trace of retrieved / eligible / included counts**, "Full Text used" badge on each citation, filters in plain language (quartile, sample size, study type), MCP and API. Says it refuses to answer if nothing meets its quality threshold. |
| **Undermind** | One long "deep search" per question | Mimics a human searcher: asks follow-ups, reads hundreds of papers, follows citation trails until new results stop, reports a topic-match score and a timeline. Independent comparisons (moara.io blog, library guides) rank it first for recall on narrow questions. Keeps watching a topic and notifies. |
| **Scite** | Smart Citations: how later papers cite a paper | Classifies each citing statement as supporting, contrasting or mentioning; flags retractions; MCP service over 250M+ articles. Described from snippets only. |
| **SciSpace** | Literature review, PDF chat, a general "Agent" with 150+ tools | Wide, shallow toolbox: LaTeX manuscripts, posters, grants.gov search, data analysis. Library guides describe it as discovery + chat + formatting rather than rigorous review. |
| **Ai2 Asta** | Find papers, summarize literature, analyse data (beta); open source | **AstaBench**: 2,400+ problems, 11 benchmarks, accuracy-versus-cost Pareto frontier, **date-restricted retrieval** so tests stay reproducible. Its own tests of 57 agents found literature review the most mature task and data analysis the hardest (best agent 53.0%). Corpus tool over 200M+ papers through MCP. |
| **Anara, Paperguide, Afforai, NotebookLM, Zotero add-ons** | A library of your PDFs with cited chat | Anara: per-chat scoping with @mentions, Deep Search with sub-agents, model choice. NotebookLM (2026-06): a **cloud computer per notebook that writes and runs code**, 100+ skills, web source discovery, outputs as xlsx/pptx/charts. Zotero itself ships **no built-in AI** and says it does not plan to. |

### 2. Systematic-review management (the human, regulated end)

**Covidence, Rayyan, DistillerSR, EPPI-Reviewer.** Dual screening with conflict resolution, blind mode, extraction forms, risk-of-bias, PRISMA diagram, audit trail. Their AI is deliberately modest. Covidence publishes a directory of each automation feature with its model, validation basis, and a safety rule ("humans screen all references regardless of rank"; extraction suggestions "must be verified by a human"), plus copy-paste text for the methods section. Rayyan offers active-learning prioritisation. This is the bar for what reviewers and journals accept.

### 3. "AI scientist" systems (hypothesis and experiment)

| System | Idea | Caveats stated by the authors or by independent coverage |
| --- | --- | --- |
| **Edison Scientific Kosmos** (from FutureHouse) | Structured *world model* kept across hundreds of agent trajectories; a run reads ~1,500 papers and executes ~42,000 lines of analysis code; every conclusion traceable to code or passage | $200 per run. 79.4% of conclusions accurate by its own estimate. "Often goes down rabbit holes or chases statistically significant yet scientifically irrelevant findings"; they run it several times on the same goal. |
| **Google Co-Scientist** (Nature, 2026-05) | Generation, proximity, reflection, ranking, evolution and meta-review agents; Elo "tournament of ideas"; ChEMBL, UniProt, AlphaFold as tools | Hypotheses, not evidence; collaborators validate in the lab. Rolling out as "Hypothesis Generation". |
| **Sakana AI Scientist v2** (Nature) | End to end: idea, experiments, paper | One of three generated papers passed a *workshop* review; the authors list hallucinated citations, duplicated figures, weak methodology. |
| **Claude Science** (Anthropic, beta, 2026) | Desktop/server app that runs analyses on **your** laptop, HPC (Slurm over SSH) or cloud; 60+ databases | Every artifact stores its code, environment, plain-language description and the conversation; **a background reviewer flags claims it cannot trace to evidence**; connects ELNs and existing scripts. Closest in spirit to our code loop. |
| **OpenAI Prism** | Free LaTeX editor with ChatGPT/Codex inside | OpenAI states Prism **shuts down on 2027-01-01**. A cautionary data point for hosted writing tools. |

### 4. Literature-graph explorers

**ResearchRabbit, Litmaps, Connected Papers, Inciteful, Open Knowledge Maps.** Seed paper → citation graph → visual triage. Litmaps adds email alerts for new matching papers; ResearchRabbit adds shareable collections and Zotero import. They are discovery aids; none records why a paper was kept.

### 5. Reference managers

Zotero (no AI, local-first, AGPL), Paperpile, Mendeley. Institutions pair Zotero with NotebookLM or an LLM through scripts. The workflow gap is real: the reference manager and the AI tool do not share state.

### 6. General assistants with research modes

ChatGPT/Gemini/Claude deep research, Perplexity. Library guides rate them good for background, weak for exhaustive searching. Independent work in 2026 (a Nature news analysis, GhostCite, a reference-hallucination study of commercial deep-research agents) keeps finding **fabricated or invalid citations**, which is the problem our ledger was designed around.

## What the field converges on (and we should notice)

1. **Sentence-level or value-level citation with the quote one click away** is now the minimum for credibility (Elicit, Consensus, Anara, Kosmos).
2. **PRISMA-shaped reproducibility**: documented searches, dual review, exclusion reasons, flow diagram. Elicit moved here in 2026 to win regulated buyers.
3. **Counts at every funnel stage** (Consensus: retrieved / eligible / included).
4. **Work that continues without you**: Routines, alerts, monitors.
5. **Agents as an interface, not only an app**: MCP and APIs at Elicit, Consensus, Scite, Asta, Claude Science.
6. **Published evaluation**: AstaBench, BioDecisionBench, Elicit's screening metrics, Covidence's validation pages. Trust is being bought with numbers.
7. **Provenance of computation**: code + environment welded to each result (Claude Science, Kosmos, NotebookLM's code runner).

## Where we differ

### What we have that none of them has (verify before using in marketing)

- **A ledger of claims with scoped, versioned checks** (locator validity, semantic support, reproduction, methodology) and no global "verified" (ADR-0001). Competitors give citations; none gives a checkable record of *what kind* of support a claim has.
- **Retract a source and see what depends on it.** Competitors flag retractions at most as a badge.
- **Blind review panels on different models plus a judge that gives no verdict** (ADR-0012). Co-Scientist debates inside one model family and ranks; it does not keep each review as its own check.
- **Per-provider honesty in search**: each provider reports answered / failed / rate limited / could not express the query; same paper from five databases becomes one source; titles never merge works.
- **Local-first, portable, owned data.** The Prism shutdown shows the risk of the alternative.
- **Manuscripts that fail closed** when a figure, table or number cannot be traced.
- **Agent proposes, person decides** as an enforced rule, not a UX choice.

### What they have that we do not (honest gaps)

| Gap | Who does it | Our state (checked) |
| --- | --- | --- |
| Screening as a workflow: criteria, exclusion reasons with quotes, dual reviewer, conflict resolution, flow diagram | Elicit, Covidence, Rayyan | `ARCHITECTURE.md` (line 232) chose PRISMA as "skill de método + plantilla", not built. No screening record exists. Relevance classifier is #152, still open. |
| Extraction table with a quote per cell and a verification state | Elicit, Covidence | Locators exist (ADR-0006); no matrix/table of extracted values. |
| Scheduled monitoring that reports what changed | Elicit Routines, Undermind, Litmaps | Saved searches exist in Discover; nothing re-runs them or diffs results. |
| Retraction / correction **watch** | Scite, Zotero | The `retracted` flag is read from Crossref/OpenAlex as a dated provider claim (`packages/library/src/descriptors.ts`), never refreshed, never linked to ledger impact. |
| Citation *intent* (supports / contrasts / mentions) | Scite | Citation edges exist; ADR-0017 plans problem relations; no per-edge intent. |
| Reporting-guideline checks (PRISMA, CONSORT, STROBE…) | Covidence templates, Elicit exports | Nothing. Would fit the ledger's *methodology* check dimension. |
| Semantic ranking over a large corpus | Elicit, Consensus, Undermind, Asta | Deliberately deferred (ADR-0018, gated on a measured lexical miss). The underlying gap is the **hosted full-text corpus**: they index 100M+ papers; we hold what the person collects. |
| Paywalled full text | Elicit and Consensus (publisher agreements) | Lawful open access only. No institutional-access path. |
| Collaboration, teams, shared libraries | Elicit (multiplayer), Rayyan, Covidence | #38 open; dual review needs it. |
| Outward MCP / API so other agents use our library and ledger | Elicit, Consensus, Scite, Asta | ADR-0014 rejected an MCP server **for our own agent**. Exposing to third parties was not considered. |
| Published measurements of our own quality | Elicit, Asta, Covidence | #164/#165 measure classification only. Nothing measures discovery recall or extraction accuracy. |
| Hypothesis generation | Co-Scientist, Kosmos | None. Probably should stay none for now; see below. |
| Zotero as a live library | Several | `.bib`/RIS import only (`packages/library/src/ingest.ts`). |

### What we should deliberately not copy

- **An autonomous "AI scientist" loop.** Kosmos and Sakana show the failure mode: significant-but-irrelevant findings, hallucinated citations. Our rule (agent proposes, person decides; the oracle gates) is the opposite of that bet. If hypotheses are ever added, they should be ledger *proposals with evidence for and against* and enter through a spike, not a feature.
- **A single confidence meter.** Consensus's meter and Elicit's accuracy percentages are global verdicts. ADR-0001 forbids exactly this. Counts and denominators, not scores.
- **Per-run pricing logic and a hosted corpus.** That is a different business. We keep the local library as the unit.

## Proposals, in priority order

| # | Proposal | Form | Why first |
| --- | --- | --- | --- |
| 1 | Systematic review as ledger records: protocol, screening with reasons and two reviewers, extraction with a locator per value, PRISMA flow derived from the records | **ADR-0019** + issues | Largest gap that the ledger solves better than a hosted product: the audit trail *is* our product. Also the entry to regulated users. |
| 2 | Literature watch and retraction watch, as proposals only | **ADR-0020** + issues | Cheap; reuses saved searches and the `retracted` descriptor; closes the "retract a source → impact" loop automatically. |
| 3 | Measure ourselves: discovery recall against published reviews' included sets, extraction accuracy on a frozen set, cost-accuracy reporting, date-restricted retrieval | **ADR-0021** + issue | Everyone in the field publishes numbers. We publish none. Also the gate for any semantic-search work (ADR-0018). |
| 4 | Citation intent per edge (supports / contrasts / mentions) from provider data first, classifier later | Issue; extends ADR-0017 | Needed by the problem map and by claim checks. |
| 5 | Reporting-guideline checks as a methodology check family | Issue | Natural for the checks model; unlocks PRISMA/CONSORT/STROBE templates. |
| 6 | Zotero two-way (read local API, write back notes and tags) | Issue | Removes the "second library" objection. |
| 7 | Outward read-only MCP/API over library and ledger | **Needs an owner decision** (touches ADR-0014/§10.5) | Strategic; every serious competitor ships one. |
| 8 | Institutional access path (user-supplied session or Zotero PDFs) | Issue after legal review | Biggest recall limiter for paywalled fields. |
| 9 | Hypotheses as proposals with for/against evidence | Spike only | See "not to copy". |

Already covered by open issues and not repeated: collaboration (#38), vector index (#37, ADR-0018), RO-Crate/PROV (#36), Slurm (#35), figure digitisation (#34), relevance classifier (#152), open problems (ADR-0017).

## Sources

Vendor and project pages, all read 2026-10-26: elicit.com (home; blog: Systematic Review for PRISMA 2020, Research Agent, Routines, multiplayer); docs.consensus.app (Research Agent); help.consensus.app (Meter, changelog); undermind.ai; scite.ai (search snippets only); scispace.com; allenai.org (Asta, AstaBench, resources); anara.com; edisonscientific.com/news/announcing-kosmos; deepmind.google blog on Co-Scientist; claude.com/product/claude-science; openai.com/index/introducing-prism; blog.google NotebookLM (2026-06-08); support.covidence.org automation overview; rayyan.ai; zotero.org (Zotero 8).

Independent: Nature, "Towards end-to-end automation of AI research" (Sakana); Nature news, "Hallucinated citations are polluting the scientific literature"; arXiv 2602.06718 (GhostCite); arXiv 2604.03173 (reference hallucinations in commercial deep-research agents); moara.io search-engine ranking; PMC articles on Elicit in systematic review; library guides at Deakin, UBC, HKUST, SMU, UNC.

---

# Addendum (2026-10-26): writing, results and submission

The first pass covered literature and workflow. This one covers what happens after the evidence is gathered. Same limits apply: vendor claims, nothing used hands-on. Proposals are in [ADR-0022](../decisions/0022-writing-assistance-in-the-manuscript-editor.md) and [ADR-0023](../decisions/0023-pre-submission-readiness.md).

## What exists, by job

### Language and style

| Service | Notes |
| --- | --- |
| **Grammarly** | Everywhere-integration; strong on surface grammar, clarity, concision. Library guides rate it poor for scientific focus and journal-specific advice, with no LaTeX support. |
| **Paperpal** (Cactus/Editage) | Writing assistant, paraphraser, translation, AI proofreader, reference checker, plagiarism/AI detector, and a **Manuscript Checker: 30+ checks** across language, formatting and technical compliance, with "Journal Fit". Overleaf extension. Prime $25/month. Cambridge's evaluation (cited by Paperpal itself) found its suggestions the most useful of seven tools in an academic context, and noted accuracy still varies. |
| **Writefull** (Digital Science) | Models trained on published papers; section-aware widgets (abstract/title generators, phrase bank); **inside Overleaf**, tuned to LaTeX; says it does not store or train on texts. Analysed 250,000+ abstracts to find the usual phrasing of each abstract part. |
| **Overleaf AI** | Since 2026-07 included in all plans: chat over the project, LaTeX error fixes, Writefull language suggestions, table/equation generation from images or text. |
| **LanguageTool / LTeX+** | Open source (LTeX+ is MPL-2.0), offline, supports LaTeX, Markdown and BibTeX; languages other than English. Rule-based plus n-gram, not a language model. |

### Results: figures, statistics, analysis

| Service | Notes |
| --- | --- |
| **BioRender** | *Leo*: agent that asks planning questions, offers four grayscale layouts, keeps every element editable. *Graphing*: raw data to publication graphs, curve fitting, positioned against GraphPad Prism. Closed, hosted, subscription. |
| **Julius AI, Hex, Deepnote** | Natural-language data analysis and agentic notebooks. A CASRAI review of Julius lists **reproducibility, statistical validity and confidentiality** as the open questions for research use. Hex ships an MCP server. |
| **MakeMyFigure** (bioRxiv preprint, 2026) | Open platform for reproducible quantitative plots and multi-panel figure construction. An academic signal that figure *assembly* with provenance is an unmet need. |
| **NotebookLM, Claude Science** | Code execution next to the sources; Claude Science stores code, environment and conversation with each artifact (see main note). |

### Checking before submission

| Service | Notes |
| --- | --- |
| **q.e.d Science** | Structures a manuscript **into claims**, tests the structure for validity and gaps (minor/major), lets the author reject a gap. The nearest product to our claim ledger; it infers the claims after the fact, we record them while writing. |
| **Manusights, reviewpaper.ai, Purplelink** | Self-serve AI review: claim-to-evidence alignment, citation integrity, reviewer personas with an area-chair meta-review, ranked fix list. |
| **StatReviewer, Penelope.ai** | Rule-based pre-review: CONSORT/STROBE/ICMJE checks, statistical-test appropriateness, decimal precision (StatReviewer); journal requirements and reference matching inside the publisher's system (Penelope). |
| **statcheck, GRIM, GRIMMER, SPRITE** | Open forensics: recompute a p-value from the reported test statistic and degrees of freedom; test whether a mean is possible for the stated N; reconstruct datasets from summary statistics. Narrow and deterministic. |
| **Open reporting-guideline checkers** | Community tools (e.g. a "check-reporting" skill covering 36–47 guidelines, Explore Science) mark each guideline item present / partial / missing **and quote the passage**. |
| **JournalReady, PPS Submission Check** | Local, in-browser preflight of a DOCX against a journal's requirements. A reminder that local is acceptable to users here. |

### Policy: AI use in manuscripts

ICMJE recommends journals require authors to **disclose** AI-assisted technologies in the cover letter and in the work, and says AI cannot be an author. COPE and JAMA say the same: humans stay accountable. A 2026 PMC letter notes disclosure rates remain low even where policies exist.

## Reading the "humanize" and "AI detector" features

- **Detectors** (Paperpal, Grammarly) are probabilistic and are not evidence of anything about a given text. We do not need one: we know which passages an agent proposed, because proposals are recorded. **That is a stronger fact than any detector can give.**
- **"Humanizers"** exist to make generated text evade detectors. That is the opposite of the disclosure that ICMJE, COPE and JAMA ask for. We should not build it. The legitimate part of the need ("this reads like a template") is ordinary style editing, which ADR-0022 covers.
- What publishers do ask for is a **disclosure statement**. We can generate it from provenance. That is a real differentiator and cheap, because the sidecar already records who proposed what.

## What this changes in our picture

1. **The Grammarly idea is already half-designed.** ADR-0013 plans LTeX+ (offline LanguageTool) in the editor, a "Rewrite more clearly" agent item in the context menu, a "3 grammar" status item and a grammar-finding context menu; the mockups draw them. None is built. What is *not* designed is the **academic-style layer** that Writefull and Paperpal sell (section-aware phrasing, journal register, ESL fluency, translation) and anything on the **submission side**.
2. **We can do something none of them can: language edits that cannot break the science.** A hosted editor rewrites `We observed a 12% increase` into prose that may change the number or the cite. Ours knows `\gsval{}` values, `\cite` keys, `\ref` labels and claim bindings. Edits can be checked mechanically against them: the same macros, the same cite keys, the same numbers before and after.
3. **Pre-submission checking is mostly deterministic and fits the ledger.** Reporting-guideline items, numeric consistency, journal limits, reference integrity and AI disclosure are rule or record checks, not opinions. The model is used only to find the passage for an item, and the passage is quoted.
4. **Blind panels double as a pre-submission review.** q.e.d and the reviewer-persona tools sell what `review_panel` plus `judge` already do on a claim. Pointing it at a whole manuscript, with the area-chair step as the judge, is configuration, not a new system.
5. **Figures are our strongest position and our weakest surface.** Provenance (figure → artifact → Run → data) is something BioRender and Julius cannot offer. But we have no way to assemble multi-panel figures, apply journal specs, or check accessibility, and quick plots (#194) are only CSV charts.

## Proposals from this addendum

| # | Proposal | Form |
| --- | --- | --- |
| 10 | Writing assistance in three layers: rules offline (LTeX+), style proposals from the `writer` posture with invariants checked mechanically, optional language pair (write in Spanish, deliver English) | **ADR-0022** |
| 11 | Pre-submission readiness: journal requirements, reporting-guideline items with quotes, numeric consistency (statcheck/GRIM-style), reference integrity, whole-manuscript blind review, AI-use statement generated from provenance | **ADR-0023** |
| 12 | Figure assembly and journal figure specs: multi-panel layout from artifacts, size/DPI/font/colour-blind checks, vector export, caption and alt-text proposals bound to the Run | Issue (needs a mockup page first, see rule 1 of `CLAUDE.md`) |
| 13 | Statistics guidance on a Run: test choice with assumptions checked, effect sizes and intervals, multiplicity flagged, all as a *method* check (ADR-0001), never as a "significant" verdict | Issue |
| 14 | Journal templates and CSL styles as managed assets, with word/figure limits as data | Issue, inside ADR-0023 |
| 15 | Cover letter and response-to-reviewers drafts built from the sidecar's comment threads and the ledger | Issue, after #207 |
| 16 | Slides and poster from a manuscript's claims and artifacts | Issue, low priority |
| — | AI detector, "humanizer" | **Not proposed** (see above) |

**UI note.** Anything with a screen needs a mockup page first (`CLAUDE.md`, rule 1). The grammar status item, grammar context menu and the "Ask the agent" items exist in the mockups. Pre-submission, figure assembly and the disclosure panel do not. The owner needs to commission those pages before any UI work.

## Sources (addendum)

Paperpal (Manuscript Checker, product comparisons by Scientist in Progress and analisisdedatospsicologia.com); Writefull and the Nature Index piece on AI writing tools; Overleaf blog (2026-07-02) and docs on AI features; LTeX+ and LanguageTool project pages; BioRender (Graphing, Leo, release notes 2026-10-20); bioRxiv preprint MakeMyFigure; CASRAI guide on Julius AI; Hex product pages; qedscience.com; Manusights, reviewpaper.ai and Purplelink comparisons (**vendor-written, some by competitors**); Scriptorium notes on StatReviewer; Penelope.ai; statcheck.io and the PMC paper on statcheck; Statlint field guide; Aperivue medsci-skills and Explore Science (reporting-guideline checkers); ICMJE, COPE and JAMA guidance on AI; PMC letter on AI disclosure.
