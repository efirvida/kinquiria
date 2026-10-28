# Iterative research methods: what "agile science" offers the agent

**Date:** 2026-10-28
**Purpose:** find whether established iterative ("agile") methods for producing scientific work exist, and which of them should shape how the agent organises a research project, instead of the owner's own view of how scientific work is set up.
**Status:** research note, not a decision. Candidate decisions are listed at the end; none is proposed yet.

## The answer first

- **They exist, but the strong ones are not called "agile".** Methods that science itself built to make iteration credible have institutional backing: preregistration and Registered Reports, versioned review protocols, living systematic reviews, rapid reviews. Each one has a close software counterpart (test-first, spec-first, continuous integration, minimum viable product).
- **What is called "agile research" is mostly team management.** Scrum or Kanban adapted to research groups. The evidence is case studies and satisfaction surveys, and it is about coordinating people, not about how to reach a credible result. The owner works alone with an agent, so it applies only in fragments.
- **Iteration has a known scientific risk.** Changing the question, the criteria or the analysis after seeing data produces HARKing (hypothesising after the results are known) and p-hacking. The credible methods all answer it the same way: fix the plan before the data, version every change, and keep exploratory and confirmatory work apart.
- **Our design is already part of the way there.** [ADR-0019](../decisions/0019-systematic-review-as-ledger-records.md) proposes a versioned protocol, and [ADR-0020](../decisions/0020-watching-the-literature-and-retractions.md) proposes re-running saved searches. Both are Proposed and not built, and both are limited to literature work.

## How this was done, and its limits

- Three sources given by the owner, their references, and an independent web search, read 2026-10-27/28.
- Read in full or in large part: Biely 2024, Ilyés 2019 (PDF), Hidalgo 2019, Hekler et al. 2016. The others were read from abstracts, publisher pages or guidance documents.
- **Not read:** the MDPI article (HTTP 403; abstract only), ScrumAdemia (HTTP 429; known only from a search-provider summary), Pope-Ruark's *Agile Faculty* (cited through Biely).
- The software analogies in the table below are this note's framing. The sources themselves draw only some of them; Hekler et al. draw the link to agile software development and lean start-up explicitly.
- None of these methods was tried with the agent.

## The owner's three sources

| Source | What it actually is | Use for us |
| --- | --- | --- |
| Biely, *Agile by accident*, SN Social Sciences 2024, [doi:10.1007/s43545-023-00823-3](https://doi.org/10.1007/s43545-023-00823-3) | One participant-observer in a 14-person interdisciplinary programme, 9 months. The programme was agile without meaning to be; the frame was applied afterwards | Process ideas: "stubborn on vision, flexible on details", every task stating its purpose, backlog and review loops. No measurement |
| Menekse Dalveren, Kizgin, Derawi, *Strategic Effectiveness of Agile Approaches*, Applied Sciences 16(8):3772, 2026, [doi:10.3390/app16083772](https://doi.org/10.3390/app16083772) | **Not about science.** Compares agile methods in software development (planning frequency, sprint length) | None directly |
| Ilyés, *Create your own agile methodology for your R&D team*, FedCSIS 2019, [doi:10.15439/2019F209](https://doi.org/10.15439/2019F209) | A university R&D group (80% software development) designs its own Scrum variant; evaluated by a questionnaire | A checklist of ten aspects to assess before adapting a method. The author states there is no metric yet for the gain |

## The map: software practice and its scientific counterpart

| Software practice | Scientific counterpart | Maturity | Ours today |
| --- | --- | --- | --- |
| **Test-first (TDD)** | **Preregistration**: hypotheses and analysis plan recorded before data are seen. **Registered Reports**: a journal reviews that plan before results exist and commits to publish regardless of outcome ([Nosek et al., PNAS 2018](https://www.pnas.org/doi/full/10.1073/pnas.1708274114); [Center for Open Science](https://www.cos.io/initiatives/registered-reports)) | High, institutional | Our own development does it: M0a froze references before outputs. **The agent does not do it for the researcher** |
| **Spec-first (SDD)** | **Review protocol**: question, eligibility criteria, searches and extraction fields, versioned (PRISMA-P, PROSPERO) | High, institutional | ADR-0019 proposes a versioned protocol with decisions bound to the version. Not built; systematic reviews only |
| **Continuous integration** | **Living systematic review**: continual surveillance, with search frequency and rules for incorporating new evidence fixed in advance ([Cochrane guidance](https://resources.cochrane.org/sites/resources.cochrane.org/files/uploads/inline-files/Transform/201912_LSR_Revised_Guidance.pdf); [Cochrane Handbook ch. 22](https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-22); Elliott et al., J Clin Epidemiol 2017) | High, institutional | ADR-0020 proposes watches that re-run saved searches. Not built; no rule for when new evidence changes a conclusion |
| **Minimum viable product, right-sizing** | **Rapid review**: a systematic review with declared shortcuts, for timely decisions ([Cochrane Rapid Reviews guidance, BMJ 2024](https://www.bmj.com/content/384/bmj-2023-076335)). **Lean Research**: rigorous, respectful, relevant and right-sized ([MIT D-Lab, 2015](https://d-lab.mit.edu/resources/publications/lean-research-framework)) | Medium–high | No. A piece of work does not declare its size or its shortcuts |
| **Prototype, then validate** | **Agile Science** ([Hekler et al., Transl Behav Med 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4927453/)): a *generate* phase produces "contender" products explicitly labelled not evidence-based; an *evaluate* phase produces causal inference. Everything, **failed studies included**, goes early and often into a curated knowledge base | Medium: a proposal (v0.1), behavioural science | Partly: draft claims against promoted claims is the same distinction. Exploratory and confirmatory work are not separated as such |
| **Build–evaluate loop** | **Design Science Research Methodology** ([Peffers et al., JMIS 2007](https://doi.org/10.2753/mis0742-1222240302)): iterative build and evaluate for research whose result is an artefact | High in information systems and engineering | No |
| **Scrum, Kanban** | Team management in research: Hidalgo 2019 ([Heliyon](https://doi.org/10.1016/j.heliyon.2019.e01447)), Hidalgo & Fuster Morell 2019 ([HSSC](https://doi.org/10.1057/s41599-019-0364-0)), SCORE ([Hicks & Foster, CACM 2010](https://doi.org/10.1145/1831407.1831421)), ScrumAdemia (doctoral research, PS: Political Science & Politics), Agile Research Network (Barroca, Sharp et al.), Biely 2024, Ilyés 2019 | Low: case studies and surveys | Not applicable as a whole: one researcher with an agent, not a team |

## What the team-management literature still teaches

These are the parts that survive the move from a team to one person with an agent.

| Idea | Source | What it would mean for the agent |
| --- | --- | --- |
| Stubborn on vision, flexible on details | Biely (quoting Perkin 2020) | The project carries its question and its purpose; tasks may change, the question changes only as a recorded version |
| Every task states why ("…so that…") | Biely (after Pope-Ruark 2017) | A delegation brief names the purpose of the task, not only the task. The same "baseline report" differs by purpose |
| Kanban fitted distributed research better than Scrum | Hidalgo 2019 | A visible list of open work, ordered by the person, without time-boxed sprints |
| Keep status separate from research discussion | SCORE | Progress reports and scientific reasoning are different outputs |
| Review and retrospective at the end of a cycle | Ilyés, Biely | The agent already reports what was done and not done; asking what to change in the process is new |
| Check the context before adopting a method | Ilyés (ten aspects) | Any method we adopt is adapted to one person, an agent and a ledger, not copied |

## What follows for the agent

The credible methods share one cycle. Written for the agent:

1. **A versioned protocol is the specification**: question, purpose, criteria, planned analysis, and the declared size of the work (full, rapid, exploratory).
2. **Expectations are frozen before execution**: the test-first step.
3. **Short iterations deliver something usable**, with explicit shortcuts.
4. **Every deviation is recorded** against the protocol version, and work is marked exploratory or confirmatory.
5. **The literature is watched** with rules, fixed in advance, for when new evidence reopens a conclusion.
6. **Failures are kept**, not dropped.

Where this meets existing decisions:

| Step | Existing decision | Gap |
| --- | --- | --- |
| 1 | ADR-0019 decision 1; ADR-0025 (`project.yaml`) | The protocol is for systematic reviews only; the project descriptor has no question or purpose |
| 2 | ADR-0001 (checks bound to revisions); M0a practice | No record kind for frozen expectations made by or for the researcher |
| 3 | `literature-review` skill ("a suggested path, not a state machine") | No declared size or shortcut list; acquisition waits for discovery to finish |
| 4 | ADR-0019 (decisions bound to a protocol version) | No deviation record; no exploratory/confirmatory marking |
| 5 | ADR-0020 | No rule for when accumulated evidence reopens a conclusion |
| 6 | Ledger keeps counterevidence and refuted claims | Failed approaches are not a first-class, searchable outcome |

## Candidate decisions (not proposed yet)

- **A.** Generalise the ADR-0019 protocol into a research protocol for any project, with question, purpose, size and planned analysis, versioned in the ledger.
- **B.** A deviation record and an exploratory/confirmatory mark on runs, claims and checks.
- **C.** Frozen expectations as a record the agent writes with the person before it executes an analysis.
- **D.** A visible work list derived from the records (open findings, pending candidates, unacquired sources), ordered by the person. It stores no position in a chain.
- **E.** A declared size for a piece of work, with its shortcuts written into its report.

## Sources

- Biely K (2024) Agile by accident: how to apply Agile principles in academic research projects. *SN Social Sciences*. https://doi.org/10.1007/s43545-023-00823-3
- Menekse Dalveren GG, Kizgin I, Derawi M (2026) Strategic Effectiveness of Agile Approaches: An Inter-Method Comparative Study. *Applied Sciences* 16(8):3772. https://doi.org/10.3390/app16083772
- Ilyés E (2019) Create your own agile methodology for your research and development team. *FedCSIS*, ACSIS 18:823–829. https://doi.org/10.15439/2019F209
- Senabre Hidalgo E (2019) Adapting the scrum framework for agile project management in science. *Heliyon* 5(3):e01447. https://doi.org/10.1016/j.heliyon.2019.e01447
- Senabre Hidalgo E, Fuster Morell M (2019) Co-designed strategic planning and agile project management in academia. *Humanities and Social Sciences Communications*. https://doi.org/10.1057/s41599-019-0364-0
- Hicks M, Foster JS (2010) SCORE: agile research group management. *Communications of the ACM* 53(10):30–31. https://doi.org/10.1145/1831407.1831421
- Hekler EB et al. (2016) Agile science: creating useful products for behavior change in the real world. *Translational Behavioral Medicine* 6(2):317–328. https://pmc.ncbi.nlm.nih.gov/articles/PMC4927453/
- Nosek BA et al. (2018) The preregistration revolution. *PNAS* 115(11):2600–2606. https://doi.org/10.1073/pnas.1708274114
- Center for Open Science, Registered Reports. https://www.cos.io/initiatives/registered-reports
- Cochrane (2019) Guidance for the production and publication of Cochrane living systematic reviews. https://resources.cochrane.org/sites/resources.cochrane.org/files/uploads/inline-files/Transform/201912_LSR_Revised_Guidance.pdf
- Garritty C et al. (2024) Updated recommendations for the Cochrane rapid review methods guidance. *BMJ* 384:e076335. https://doi.org/10.1136/bmj-2023-076335
- MIT D-Lab (2015) The Lean Research Framework. https://d-lab.mit.edu/resources/publications/lean-research-framework
- Peffers K et al. (2007) A Design Science Research Methodology for Information Systems Research. *JMIS* 24(3):45–77. https://doi.org/10.2753/mis0742-1222240302
- Barroca L, Sharp H et al. (2015) Bridging the gap between research and agile practice: an evolutionary model. https://oro.open.ac.uk/42500/
