# @gentle-science/harness

The planned first-host Pi integration: orchestrator contract, review postures, research skills and prompt templates. Research records must remain portable and decoupled from Pi sessions.

## Status and sequence

**Integration surface reserved; no runtime implementation or proven scientific semantics.** The core contracts it will use follow ADR-0001 (scoped checks) and ADR-0006 (structural locators).

The shared roadmap is **M0a guarantee contract; M0b dogfood falsification; M1 identity/idempotence + durable integrity; M2 imports/resolution/graph queries, native tables and bounded formula extraction; M3 one calibrated chart-to-table/local-analysis chain; M4 handoff/reuse; M5 demand-driven extensions + remote compute; M6 traceable writing**. Each milestone has run once (see the Roadmap in the root `README.md`); this package is still a stub with no Pi integration.

Bibliographic prompts and scout/verifier postures are planned for M2, including one native-table and one bounded formula-to-LaTeX case; calibrated chart digitization, local computation and method review for M3; portable handoff for M4; additional domain assets/extraction backends/remote providers only on demonstrated demand at M5; traceable writing at M6. Broad connectors, specialized viewers, multi-backend execution, sophisticated memory/vector search and simultaneous collaboration are deferred.

## Extraction and ingestion boundaries

Follow [ADR-0004](../../docs/decisions/0004-local-first-scientific-extraction.md): original structured data → geometric heuristics → local OCR/specialist ML → bounded human help → authorized cropped generalist vision. MarkItDown is an optional local Python process/API candidate, not a proven Docling replacement or scientific locator/table authority. Keep the file/stream boundary narrow and dependencies optional; network, plugins and cloud modes need explicit minimal grants. Candidate code/weight licenses and dependencies require evaluation, not a blanket MIT assumption.

Preserve original asset/version/hash, locators and tool/model/settings provenance. Native tables retain raw cells, typed values, headers/spans/units; charts retain estimated points, calibration, axes/scales/series and uncertainty. Equations prefer version-matched TeX/MathML/JATS, otherwise cropped local mathematical OCR such as pix2tex, with raw/normalized LaTeX and symbol context separate. Sandboxed rendering allows no arbitrary TeX shell/network access; rendering success is neither transcription fidelity nor mathematical validity, and SymPy is not compulsory. Record actual CPU/GPU/time, human and monetary costs; local inference may be nondeterministic and is not free compute.

All bibliographic entry paths must use [ADR-0005](../../docs/decisions/0005-canonical-bibliographic-ingestion.md)'s common normalizer/resolver before canonical admission. Harness prompts cannot bypass pending conflicts or silently merge fuzzy matches. Stable internal IDs, not citekeys, anchor canonical records. Reimports preserve original mentions without increasing canonical Sources/authorships/citation edges. CitationEdges, EvidenceLinks and collections remain separate. Query derived SQLite over portable JSON/JSONL records/history; YAML config is not another editable authority, and federation grants no writes. These are prospective contracts, not enforcement provided today.

## Postures, not job titles

Delegate for bounded context, useful reviewer separation or genuine parallelism—not because a role exists. Separation is a precaution, not proof of independent judgment.

| Posture | Intended charter |
|---|---|
| `scout` | Bounded read-only exploration with traceable evidence |
| `worker` | Bounded writing/computation within authorized surfaces and resources |
| `verifier` | Scoped checks with recorded procedure, context/exposure and limitations |
| `writer` | Synthesis without introducing unsupported new claims |
| `critic` | Domain methodological assessment, distinct from locator checks and reproduction |

## Review and execution boundaries

Use the four dimensions **locator validity, semantic support, execution reproduction, methodological assessment**, with version-bound `pass`, `fail`, `inconclusive`, `not_run` results. No global scientific `verified` follows from mechanical success or agreement between agents. Preserve support, refutation and uncertainty; changed inputs require reassessment, not automatic falsity.

Software review by gentle is evidence about software, not scientific validity. Domain review belongs with the claim/evidence record and declared profile. Different identities or model families can share errors; retain reviewer exposure and any compromised separation.

Before execution, authorize file/network/secret/resource access and limits. Artifacts retain code actually executed, inputs/outputs, dependencies/environment, tolerances and review profile; proposed code is not an executed run. Preserve iteration alternatives and failures. Promote temporary work explicitly into durable records.

See [ADR-0001](../../docs/decisions/0001-scoped-versioned-checks.md), [ADR-0002](../../docs/decisions/0002-recoverable-portable-ledger.md) and the [M0 protocol](../../odd/tasks/srh-m0-spike.md). These are design requirements, not enforcement already provided by this package.
