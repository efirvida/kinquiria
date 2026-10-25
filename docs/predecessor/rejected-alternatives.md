# Rejected alternatives from the discontinued predecessor

The source project, SciWriter AI, is discontinued. Its code is not reused. Source checkout: `/home/efirvida/Desktop/dev/sciwriter-ai`; last commit: **`c9375f1 2026-09-22`**, recorded with `git -C /home/efirvida/Desktop/dev/sciwriter-ai log -1 --format='%h %ad' --date=short`.

This record paraphrases ADR-001 through ADR-009, not the implementation. Their statuses include planned, proposed and partially implemented decisions. Reasons below are the predecessor's claims, not independently verified facts about the packages discussed. Source paths are relative to that checkout. Item IDs support the final crosswalk.

**Counting:** 36 alternatives, including explicit non-adoptions, inapplicable candidates and prohibited approaches outside the formal options lists. Repeated discussion of one alternative within an ADR counts once; the same alternative in different ADRs counts separately. Deferred ideas and the corrected ADR-003 bug claim are recorded separately and excluded from that count.

## ADR-001 — Persistence

**Decision:** Use SQLAlchemy Core and Alembic, retaining SQLite and raw SQL for FTS5 virtual tables. Migrate repositories incrementally rather than rewriting them together.

**Source:** `docs/decisions/ADR-001-orm-migration.md`, “Decision”, “What this explicitly does NOT mean”, “Options Considered”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 1A | Keep raw `sqlite3` and add a manual version table | Leaves type safety, manual version maintenance and raw-SQL rollback problems unresolved; only adds a version number to the existing brittle design. |
| 1B | Full SQLAlchemy ORM | Mapped classes duplicate a separate domain layer; object tracking adds unneeded complexity for a data pipeline, and FTS5 is harder to control. |
| 1D | Replace the database with TinyDB, PeeweeDB or similar | Existing FTS5 schema and MCP tools depend on SQLite semantics; replacement would invalidate existing `project.db` files. |
| 1P | PostgreSQL migration | Explicitly excluded; no reason given specifically for PostgreSQL. The separate Option D rationale concerns replacing the database generally. |

## ADR-002 — Retrieval

**Decision:** Improve retrieval in independent sprints: structural chunks, hybrid BM25/semantic retrieval with RRF, then grounding checks and query routing. Preserve flat FTS5 rows as a compatibility fallback.

**Source:** `docs/decisions/ADR-002-rag-hybrid-search.md`, “Reference analysis: LightRAG”, “Reference analysis: RAG-Anything”, “Decision”, “Options Considered”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 2A | Keep the existing pipeline | Leaves whole-paper granularity, inaccessible floats, blind chunking and absent grounding checks; large single-row papers overwhelm FTS5 ranking as the corpus grows. |
| 2B | Replace FTS5 with Qdrant, ChromaDB or Weaviate | Breaks repositories and existing databases; adds a heavy dependency; the ADR reports concurrent-write problems with local ChromaDB and considers a full vector database excessive for a single-user tool. |
| 2L | Adopt LightRAG, including its knowledge graphs | LLM extraction at ingest costs too much time and money; required model size/context cannot be enforced; async-first integration complicates a synchronous pipeline; listed storage backends introduce non-SQLite dependencies. The RAG-Anything discussion repeats this rejection. |
| 2R | Adopt the full RAG-Anything stack | The source adopts selected ideas “without adopting its stack”; no reason given for the stack as a whole. Its LightRAG and MinerU components have separate reasons. |
| 2M | MinerU PDF parser | Requires an ML model for which a GPU is recommended; PyMuPDF and pdfplumber already meet the stated need. |

## ADR-003 — Agent and skill gaps

**Decision:** Prioritize query expansion, traceable evidence extraction, forward citation chaining and other skill/workflow improvements. The document also specifies visible delegation-failure diagnosis and recovery.

**Source:** `docs/decisions/ADR-003-agent-improvements.md`, “Decisions”, “GAP-A4”, “GAP-A11”, “Backlog”.

**Rejected alternatives:** No explicit alternative-design list or rejected dependency is stated. The gaps describe deficiencies and replacements, not a separate set of evaluated alternatives.

**Correction, not a rejected alternative:** The proposed P0 fix for a supposedly missing `kb_meta_search` was closed as invalid: the tool existed and the inventory was wrong. Preregistration support is deferred to a later version because it requires substantial OSF API work; it is not rejected.

## ADR-004 — Memory

**Decision:** Implement the SciWriter Memory System inside the existing MCP server, with project-isolated memory, separate profile/workflow/action records and selected retrieval/deduplication patterns from other systems. Replace Engram as a required dependency, but allow it to remain optional.

**Source:** `docs/decisions/ADR-004-memory-system.md`, “Reference Analysis” (including “Comparative summary”), “T1 — Capability Decoupling”, “Decision”, “Options Considered”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 4A | Keep Engram as a documented hard requirement | The ADR attributes silent state loss, inadequate physical project isolation and missing scientific phase/workflow structure to this arrangement; it also couples SciWriter to an external release cycle. It explicitly calls this an architectural mismatch, not poor project quality. |
| 4B | Adopt mem0 as a dependency | Adds storage abstractions and configuration; its dialogue-oriented User/Session/Agent schema does not match scientific workflow queries. Cloud use adds dependency, cost and privacy concerns; the vector-store abstraction is not the chosen SQLite/BLOB design. Option B says OSS needs vector-store setup, although the reference analysis also claims SQLite support with zero external dependencies; this inconsistency is unresolved. Concepts are retained. |
| 4C | Adopt MemOS as a dependency | Enterprise Docker/Redis/Neo4j/Qdrant and multi-tenant architecture do not fit the single-researcher tool; the Local Plugin is early and underdocumented, with additional transitive dependencies. The isolation concept is retained. |
| 4D | Adopt Cortex-cowork as a dependency | Small single-author community raises abandonment risk; compiled `sqlite-vec`, Claude Code lifecycle coupling and elaborate internal mechanisms add build and architectural complexity. Five patterns are retained, not the package. |
| 4T | Use TinyEngram as an agent-memory dependency | Not applicable: it is a transformer fine-tuning module, while SciWriter uses API models without fine-tuning. A separation concept is retained. |
| 4L | Adopt the LycheeMem package | The comparative summary marks the package as not adopted; no reason given. The taxonomy, heat and decay-resistance ideas are retained. |
| 4S | Merge profile, project memory, workflow state and actions into one generic table | Mixing static knowledge and dynamic operations would require complex filtering to avoid retrieval contamination. The ADR invokes TinyEngram's separation result as its basis; this record does not validate that analogy. |

## ADR-005 — Improvements from external reference systems

**Decision:** Plan eight skill/prompt/workflow changes covering confidence scoring, query rewriting, iteration budgets, PICO, grants integration, structured output, resumption and progress summaries. Keep the main work outside the Python backend, apart from a deferred companion schema change.

**Source:** `docs/decisions/ADR-005-agent-skill-workflow-improvements.md`, “4. Apex Scholar”, “Options Considered”, “Decision” / “Not adopted in this ADR”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 5A | Make Dynamic Skill Loading the main change in this ADR | OpenCode cannot hot-swap tool sets at runtime under the described agent model; this needs infrastructure work and a separate ADR after its tool-loading API stabilizes. Deferred, not rejected permanently. |
| 5B | Fold all improvements into ADR-003 | ADR-003 is finalized and concerns internal gaps; external reference systems provide a distinct evidence base deserving a separate document. |
| 5C | Put PICO only in the literature-review workflow | Screening belongs in the bibliography skill; duplicating it in the workflow creates maintenance debt. Prefer an opt-in `pico:` configuration block. |
| 5O | Adopt Apex Scholar's Overleaf-style collaborative editor | Marked not applicable because SciWriter targets local LaTeX. |

**Other deferrals, not rejections:** LLM auto-scraping needs a new Python MCP tool and a backend-focused ADR; reasoning-trace persistence is assigned to ADR-004; an interactive knowledge graph is assigned to a UI/export-focused ADR. The source gives no further rejection rationale for the latter two.

## ADR-006 — Data execution

**Decision:** Propose researcher-triggered, approved deterministic scripts over explicit raw data, executed locally, with outputs passed to drafting. Inputs must remain unchanged and the researcher chooses the statistical method.

**Source:** `docs/decisions/ADR-006-data-execution-environment.md`, “Context”, “Decision”, “Guardrails (Non-Negotiable)”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 6B | Let the LLM invent, estimate or predict numerical results intuitively, including text-only data analysis | The source says LLMs hallucinate numerical results; fabrication violates the PRD prohibition. Deterministic execution on supplied data is distinguished from that banned behavior. |

No named execution backend is rejected: Docker and isolated `uv run` environments are sandboxing examples, not a settled choice.

## ADR-007 — Manuscript review

**Decision:** Propose three blind parallel reviewers for methodology, domain evidence and editorial quality, followed by a synthesized decision letter. Refinement addresses critiques; unaddressable critiques pause for human intervention.

**Source:** `docs/decisions/ADR-007-adversarial-review.md`, “Context”, “Decision”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 7S | Retain a single-agent manuscript review | The source attributes confirmation bias and superficial feedback to one reviewing LLM, especially when it uses the drafting model. Separate reviewing personas are intended to counter that bias. |

The two-judge ecosystem skill is an inspiration, not an explicitly rejected reviewer count.

## ADR-008 — Global library

**Decision:** Propose one global `~/.papermine/library.db`, content-addressed artifacts and SQLite-native concurrency, decoupled from project directories. Import legacy corpora explicitly without modifying their sources; retire old schema creation rather than dropping existing data.

**Source:** `docs/decisions/ADR-008-global-literature-library.md`, “Decision”, “Options Considered”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 8A | Keep project databases and add a “global” project | Violates the one-global-library decision, retains project ceremony and fails standalone operations without a project directory. |
| 8B | One library with the old module-global connection cache | A shared connection across server threads without locking is a concurrent-write hazard; the global library makes that routine. |
| 8C | Wrap every write in a cross-process `filelock` | Adds a dependency for SQLite's guarantee; long locks cause stalls and reader starvation as described by the ADR; cannot prevent SQLite lock-upgrade deadlocks from processes that bypass the external lock. Prefer `BEGIN IMMEDIATE`. |
| 8D | PostgreSQL or a papermine daemon | Adds a service and operational surface, abandons the retained FTS5/BM25 substrate and solves a higher-throughput problem than several local clients require. |
| 8E | Alias the new data directory to the old one, or rename only the API | Leaves the old product name, permits unmigrated paths to keep working silently and makes the authoritative library ambiguous. |
| 8F | Automatically fall back to `~/.sciwriter/` | Creates two possible authorities and directory-dependent query behavior; silently adopts a retired project registry rather than a corpus. Corpus import was explicitly chosen instead. |

## ADR-009 — Retrieval and collections

**Decision:** Propose non-exclusive collections plus metadata filters over the global library, one hybrid RRF retrieval contract and explicit signal/degradation reporting. Use consented, separate provisioning of local `BAAI/bge-m3`, SQLite BLOB vectors and retained server-side canonical synonym expansion.

**Source:** `docs/decisions/ADR-009-hybrid-retrieval-and-collections.md`, “Decision”, “Options Considered”.

| ID | Rejected alternative | Reason in the source |
| --- | --- | --- |
| 9A | Metadata filters alone | Year or venue predicates cannot express a line of work and do not solve corpus-growth noise. |
| 9B | Keep project databases as retrieval scope | Already conflicts with the global-library decision; retains project ceremony and broken standalone operation. |
| 9C | Lexical/BM25 only | Loses semantic recall; known synonym expansion does not cover paraphrase. |
| 9D | Embeddings only | Heaviest installation, model-dependent reproducibility and no usable retrieval before provisioning. |
| 9E | Default to a small embedding model | Worse multilingual behavior; cross-language matching is a core requirement in the described workflow. |
| 9F | Bring your own model, with no default | The source expects most users to configure none, leaving apparently complete hybrid results silently lexical-only. |
| 9G | Sidecar vector index instead of SQLite BLOBs | Creates a second store with consistency, lifecycle and backup obligations before the SQLite scanning bottleneck has been measured. Revisit only with measurement. |
| 9H | Client-side query expansion | Clients could return different results for the same query/library; the server response could not report the expansion actually performed, as the retrieval contract requires. |

## Crosswalk to this project's checked decisions

The following maps all 36 item IDs, grouping related alternatives to keep the table short. These are counterpart decisions, not claims of identical rationale or implementation. All current ADRs **0001–0016** were read; architecture references below are to the inspected opening sections. “No counterpart” means none found in those checked decisions, not proof that the repository never discusses the topic. Deferrals and the ADR-003 correction are not alternatives in this table.

| Predecessor alternatives | Current counterpart and difference |
| --- | --- |
| 1A, 1B, 1D, 1P | [0002, Decision](../decisions/0002-recoverable-portable-ledger.md#decision) and [0005, Structured reference graph and storage](../decisions/0005-canonical-bibliographic-ingestion.md#structured-reference-graph-and-storage): readable records/events are authoritative; SQLite is derived. No SQLAlchemy/Alembic or replacement-engine selection counterpart. |
| 2A | [0007, Decision](../decisions/0007-grounded-retrieval.md#decision): grounded, addressable retrieval is required, with visible missing/degraded evidence; [0001](../decisions/0001-scoped-versioned-checks.md#decision) separates retrieval from semantic support. |
| 2B, 2L, 2R | [0007, Options considered](../decisions/0007-grounded-retrieval.md#options-considered): rejects full RAG frameworks and keeps one derived index; engine selection awaits evidence. |
| 2M | [0004, Decision](../decisions/0004-local-first-scientific-extraction.md#decision): local-first escalation and bounded backend evaluation, not an endorsement or rejection of MinerU. |
| 4A | [0013, Other views, decision 8](../decisions/0013-desktop-workbench.md#other-views): notes are durable files; Engram is an optional bridge with visible unavailability, not the store. |
| 4B, 4C, 4D, 4T, 4L | No counterpart selecting or rejecting these memory packages. [ARCHITECTURE.md §1.3 D2](../../ARCHITECTURE.md#13-las-ocho-decisiones-que-definen-esta-arquitectura) distinguishes session state from explicitly promoted durable research records instead of selecting an SMS dependency. |
| 4S | No counterpart to the four-table static/dynamic memory split. |
| 5A | [ARCHITECTURE.md §3.1](../../ARCHITECTURE.md#31-infraestructura-general-reutilizable-transplantable) adopts selective tool exposure; [0014, Decision 3](../decisions/0014-agent-access-to-workspace-knowledge.md#decision) specifies lazy workspace tools. Different runtime, not the OpenCode deferral. |
| 5B | No counterpart to this ADR-organization choice. |
| 5C | [ARCHITECTURE.md §5.3](../../ARCHITECTURE.md#53-systematic-review-y-evidencia-clínica) makes systematic-review methods optional skills/report templates; no counterpart assigning PICO screening to a particular agent file. |
| 5O | [0013, Writing](../decisions/0013-desktop-workbench.md#writing): canonical LaTeX and a sidecar review layer; not an adoption of a collaborative Overleaf editor. |
| 6B | [0016, Decision](../decisions/0016-ledger-and-code-harness.md#decision) and [0001, Decision](../decisions/0001-scoped-versioned-checks.md#decision): executed code, environment and outputs belong to a Run; reproduction does not establish methodological validity. |
| 7S | [0012, Decision 3](../decisions/0012-orchestrator-postures-and-subagent-runtime.md#decision): on-demand blind panels and a judge retain separate checks and disagreement, not a global scientific verdict. |
| 8A, 9B | [0009, Decision and Options considered](../decisions/0009-named-libraries-with-resolution-path.md#decision): named libraries and qualified identities support sharing and isolation; neither one mandatory global library nor project-only scope. |
| 8B, 8C | [0002, Decision](../decisions/0002-recoverable-portable-ledger.md#decision): recoverable operations and an initially serialized local writer. Not the predecessor's shared-authoritative-SQLite concurrency mechanism. |
| 8D | [0007, One derived index, not several](../decisions/0007-grounded-retrieval.md#one-derived-index-not-several-2026-10-24): server databases remain unevaluated candidates, with portability/no-server trade-offs; engine choice requires measurement. |
| 8E | No counterpart to the predecessor's product-directory rename or alias. |
| 8F | [0009, Options considered, Option C](../decisions/0009-named-libraries-with-resolution-path.md#options-considered): rejects unqualified fallback; permits explicit resolution with library-qualified identities. |
| 9A | [0009, Decision](../decisions/0009-named-libraries-with-resolution-path.md#decision): collections remain grouping within a library, not isolation; no equivalent rejection of metadata-only narrowing. |
| 9C, 9D | [0007, Decision and Options considered](../decisions/0007-grounded-retrieval.md#decision): lexical first, embeddings only on recorded need; differs from mandatory hybrid retrieval. |
| 9E, 9F | No counterpart choosing an embedding model, its size or a bring-your-own default. |
| 9G | [0007, One derived index, not several](../decisions/0007-grounded-retrieval.md#one-derived-index-not-several-2026-10-24): one derived index, engine undecided until measured need; not committed to BLOB vectors. |
| 9H | [0011, Keywords](../decisions/0011-authors-institutions-and-keywords.md#keywords) and [0005, Identity and admission](../decisions/0005-canonical-bibliographic-ingestion.md#identity-and-admission): expansion is declared and concept equivalence attributed; no equivalent decision here allocating all expansion to the server. |
