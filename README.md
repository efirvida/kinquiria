# gentle-science

**A research harness on [Pi](https://github.com/badlogic/pi-mono).** It adds a typed provenance ledger for scientific claims, a shareable literature library, and optional computational capabilities — without imposing a workflow.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Status: architecture complete](https://img.shields.io/badge/status-architecture%20complete-blue)](#status)
[![CI](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml/badge.svg)](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml)

---

## Status

**Architecture complete. Implementation not started.**

The full design lives in **[ARCHITECTURE.md](ARCHITECTURE.md)** — 24 sections, 11 principles, every open decision closed with either a resolution or an explicit default and trigger. This repository currently contains the contracts, the project structure and the plan. The ledger and the scientific capabilities are the next milestones: see [Roadmap](#roadmap).

We say this plainly on purpose. The point of this project is not to look finished — it is to make scientific claims traceable, and a project that inflates its own status is already failing at that.

---

## What it is

A harness for research where **every claim carries its derivation**, whether the evidence comes from a paper or from a simulation you ran yourself. It adapts to the research instead of the other way around: a purely bibliographic investigation and an HPC-intensive one are the same system with different capabilities enabled.

## What it is not

| Anti-pattern | Why it is out of scope |
|---|---|
| ❌ Not a paper writer | Writing is one optional capability. The manuscript is a *projection* of the ledger, never a parallel document. |
| ❌ Not a literature search engine | Search is one capability. The value is the cumulative **library**, not the query. |
| ❌ Not a coding agent | Coding is an optional capability (`code.*`, `compute.*`). A bibliographic investigation never materialises it. |
| ❌ Not a rigid scientific pipeline | There is no research phase and no mandatory step. Gates exist on *integrity*, never on *sequence*. |
| ❌ Not tied to a provider | Model routing is declarative per capability and posture. No provider is named anywhere in the design. |
| ❌ Not tied to a discipline | Validated against six very different research scenarios, deliberately none of them central. |

---

## The core idea

A `Claim` is a **falsifiable assertion**. It never stands alone: it is linked to evidence through an `EvidenceLink` that carries a **locator** — the page, section, figure or sentence span where the evidence actually is.

```text
        Claim
          │  supported_by
          ▼
     EvidenceLink ──── evidence_from ────▶ Source  (DOI / arXiv / PMID)
          │                                   │ has_asset
          │                                   ▼
          │                                Asset   (PDF, dataset, figure)
          │
          └─ locator: p.4 §3.2, Figure 2b
                     ▲
                     │
        status is DERIVED ── never written by an author
```

Three rules do the actual work:

1. **Nothing is knowledge until it is in the ledger.** Sessions are where you think; the ledger is where you know. They are separate tiers with an explicit promotion path.
2. **Verification status is derived, never asserted.** `verified` exists only if an independent verification activity exists. **The mechanical oracle gates; the model review only informs.**
3. **Whatever is optional never gates integrity.** If a capability is unavailable, the research degrades to a visibly honest `unverified` — it never becomes invalid, and it never silently becomes "fine".

The consequence is a question none of the systems we studied can answer:

```text
oracle_coverage(question)
  → "68% of this question's claims rest on Runs with a mechanical
     oracle; 32% do not."
```

---

## How it composes

This project is deliberately built out of other people's good work. Each layer covers what the others do not:

| Layer | Provided by | What it contributes |
|---|---|---|
| Runtime — sessions, tools, providers, packages, MCP | **[Pi](https://github.com/badlogic/pi-mono)** | The substrate. Not modified. |
| Agent + coding harness — subagents, context budget, delegation, model routing, code review | **[gentle-shell / gentle-pi](https://github.com/efirvida/gentle-shell)**, **[gentle-ai](https://github.com/efirvida/gentle-ai)** | Operating discipline and an *advisory* code review. |
| Research epistemology — evidence over fluency, provenance, adversarial verification, honest status | **[Feynman](https://github.com/Companion-Inc/feynman)** (concepts) | The epistemic contract and the research postures. |
| Scientific knowledge model — typed derivations, admission gates, hybrid retrieval, collections | Ideas from a discontinued predecessor (adapters pending) | The ontology of a research object. |
| **The ledger + the library + the capability contract** | **this project** | The one layer none of the above provides. |

**Nothing here is forked, vendored or patched.** Every third-party component is consumed as a package, a pinned ref, or an external binary behind an adapter with a contract fixture — so it can be updated without touching this codebase.

---

## Roadmap

Each milestone has a **binary exit criterion**. No percentages.

| Milestone | Objective | Exit criterion |
|---|---|---|
| **M0** · Foundation & go/no-go | Repo, CI with a runtime matrix, `srh-core` contracts, the thesis spike | The spike answers whether derived `status` produces real value. **If not, the architecture is revised before M1.** |
| **M1** · Minimal ledger | `srh-core` + `srh-ledger`: entities, append-only events, derived index, `research check`, lineage queries | You rebuild the index from files and **detect a deliberately corrupted file** |
| **M2** · Vertical A — bibliographic | `lit.search`, `doc.fetch`, `doc.parse_pdf`, `evidence.extract_claims` + `verify_locator`; `scout` and `verifier` postures; one chain | **Falsation gate:** `lineage(claim)` reaches a page in a real PDF and `impact(source)` answers |
| **M3** · Vertical B — computational | `compute.execute` with mandatory `env_digest`, mechanical oracle, `oracle_coverage`, falsation tests | A re-run yields `verified`; a deliberately broken result yields `supported`, never `verified` |
| **M4** · Shareable library | Named libraries with a resolution path; reference identity carrying `library_id`; dedup as a view | Enabling a second named library is a **config change, not a migration** |
| **M5** · Capability surface | Manifest, lazy exposure via `capability_describe`, `gentle-ai` adapter with a contract fixture, domain lenses | Updating `gentle-ai` to a new major requires **no change to the ledger** |
| **M6** · Writing, bibliometrics & extras | Manuscript projection, `bib.generate`, `manuscript.check`, bibliometrics over the library | A number in the manuscript traces to an `Artifact`, and `manuscript.check` fails when it does not |

Beyond M6 — HPC providers, figure digitisation, RO-Crate export, collaboration — is **backlog by design**. The architecture makes every capability optional, which is what allows the system to be genuinely useful at M3 instead of only at the end.

---

## Repository layout

```text
gentle-science/
├── ARCHITECTURE.md              the design: requirements, decisions, evidence
├── packages/
│   ├── core/                    @gentle-science/core   — entity kinds, event schema, capability contract
│   ├── ledger/                  @gentle-science/ledger — events, derived index, research check, queries
│   └── harness/                 @gentle-science/harness— the Pi package: orchestrator, postures, skills
├── docs/decisions/              architecture decision records
├── odd/tasks/                   durable feature documents (one per substantial feature)
└── .github/                     issue forms, PR template, CI
```

Packages are **independently versioned and publishable**. A package can graduate to its own repository later without changing anything structural — independence is about not forking, not about repository count.

---

## Design decisions

The eight decisions that define the system, the eleven principles, and the closure of every open question are in **[ARCHITECTURE.md](ARCHITECTURE.md)**:

| Section | Read this if you want to know… |
|---|---|
| **§1.3** | The eight decisions (D1–D8) and the reasoning behind each |
| **§6** | The eleven principles (P1–P11) |
| **§7.4** | How the ledger and the code harness compose — two loops, one bridge |
| **§22.3.1** | The library scoping decision (*named libraries with a resolution path*) |
| **§23** | The extension architecture: independent packages, zero forks |
| **§24** | The ledger write path: granularity, authorship, the mechanical gate |
| **§20.1** | The closure of every open question |
| **§21.5** | Implementation order — **by risk, not by dependency** |
| **Apéndice A** | Traceability: every claim in the design, with its evidence |

Architectural decisions that change the design are recorded as ADRs in [`docs/decisions/`](docs/decisions/).

---

## Contributing

See **[CONTRIBUTING.md](CONTRIBUTING.md)**. In short: open an issue first, work on a branch, and keep every change reviewable as a single work unit with its tests. One substantial feature in flight at a time — that constraint is an explicit response to how the predecessor project failed, not a stylistic preference.

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

---

## License

[MIT](LICENSE). Chosen for compatibility with Pi, `gentle-shell` and `gentle-ai`, all of which are MIT. Third-party components keep their own licenses — see [ARCHITECTURE.md §18](ARCHITECTURE.md) for the full reuse matrix, including the license traps that shaped the design (Pandoc's GPL as an external process only, `citeproc-js` avoided, PyMuPDF excluded).

## Citation

If you reference this work, use **[CITATION.cff](CITATION.cff)**.
