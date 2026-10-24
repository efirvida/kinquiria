# gentle-science

**Find the literature, keep it as records you can audit, and tie every scientific claim to the exact passage that supports it.** A research harness for [Pi](https://github.com/badlogic/pi-mono), built around a portable ledger instead of a chat history.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Status: experimental prototype](https://img.shields.io/badge/status-experimental%20prototype-orange)](#status-and-limits)
[![CI](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml/badge.svg)](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml)

## What it does

| | |
|---|---|
| **Search many databases at once** | One boolean query, `"adaptive mesh refinement" AND (elliptic OR Poisson)`, goes to OpenAlex, Crossref, arXiv, Semantic Scholar, PubMed and Scopus (IEEE Xplore and Web of Science are implemented too). Each provider says whether it answered, failed, was rate limited or could not express the query. Nothing is approximated silently. |
| **Build a clean library** | Results from every provider go through one path that resolves identity: the same paper from five databases becomes one source (24 records became 19 in a live run), a title never merges two works, and two people are never merged by name. What each provider says (open access, PDF address, citations, fields, funders) is kept as a dated claim, and where providers disagree the disagreement is shown. |
| **Follow the references** | The references a paper cites become ranked candidates for further reading, ordered by how many library sources cite them. A person decides which become sources. When a publisher deposited no references, a local GROBID reads them from the stored PDF (the PDF never leaves your machine); without DOIs they are kept as text, not lost. |
| **Get the full text, lawfully** | Open-access PDFs, JATS and structured XML from arXiv, Unpaywall, Europe PMC and Elsevier (with your key). Files are accepted by what their bytes are, never by what a server claims, and stored by content hash. |
| **Download in bulk** | A plan (no network) shows which sources can be fetched and why; a run fetches them under one request budget, skips what already has text, does not retry a recent failure, remembers every attempt, and resumes where the budget stopped. |
| **Search inside what you hold** | Passages are found in the stored texts with an exact address (page and character range). "No evidence" is a valid answer; it is never replaced by a guess. |
| **Tie claims to evidence** | A claim links to a versioned source and an exact locator. Checks are scoped (locator validity, semantic support, reproduction, methodology), bound to a version, and never collapse into a single "verified". Retract a source and see what depends on it. |
| **Write without losing the thread** | Manuscripts are built from the ledger and fail closed: a figure, table or number that cannot be traced stays visible and is reported. |
| **Study the library** | Bibliometric tables by year, author, keyword, institution and country, each reporting how many records it could not count. |

## How it works with an agent

The Pi package loads **26 capabilities as tools, but declares only two to the model** (`capability_search` and `capability_describe`); a tool appears when the model describes the capability it needs, so the model's context stays small. Two agent postures (`scout`, `verifier`), a literature-review skill and a `/lit-review` prompt are included. Anything that changes the scientific record (promoting a claim, retracting a source, joining keywords into a concept, accepting a candidate) asks a person first; the agent can ask, it cannot decide. Provider keys are typed by a person into a dialog or set in the environment, never passed through the model.

```text
pi -e ./packages/harness
/lit-review "adaptive mesh refinement for elliptic problems" ./library
```

## Try it

Everything runs in an isolated container with Node, Pi, Poppler, pandoc and GROBID; nothing of your own Pi configuration is touched.

```text
docker/devcontainer.sh build     # once
docker/devcontainer.sh init      # clone, install, typecheck
docker/devcontainer.sh test      # 1,100+ tests, typecheck, lint
docker/devcontainer.sh pi        # Pi with the package loaded
```

Without an agent, the `research` command opens an existing record: `research check`, `research handoff`, `research build <template>` ([`packages/cli`](packages/cli/README.md)).

## Packages

| Package | Purpose |
|---|---|
| [`core`](packages/core) | Entity, event, check, locator and capability contracts. |
| [`ledger`](packages/ledger) | Durable, recoverable ledger: transactions, drift detection, checks, lineage and impact, handoff. |
| [`library`](packages/library) | Bibliographic ingestion and identity, descriptors, text extraction, retrieval, reference trees, bibliometrics. |
| [`discovery`](packages/discovery) | Query language, eight provider connectors, credentials, full-text acquisition. |
| [`writing`](packages/writing) | Traceable manuscripts that fail closed. |
| [`compute`](packages/compute) | Grant-bound runs against a simulated backend. |
| [`harness`](packages/harness) | The Pi package: tools, agents, skill, prompt. |
| [`cli`](packages/cli) | `research check | handoff | build`. |

## The core idea: lineage, not a truth badge

A `Claim` links through an `EvidenceLink` to a versioned source or asset and a locator. Runs connect inputs and executed analysis to artifacts. The queries are **lineage** (what supports this?) and **impact** (what depends on a changed input?). Removing support invalidates dependent checks or calls for reassessment; it does **not** automatically make a claim false.

| Check dimension | What a scoped result can establish | What it cannot establish |
|---|---|---|
| Locator validity | A particular locator resolves against a particular asset version | That the passage entails the claim |
| Semantic support | A recorded assessment of a claim–evidence relation | Universal truth or absence of counterevidence |
| Execution reproduction | An executed comparison meets a declared tolerance | That the method is scientifically appropriate |
| Methodological assessment | A review under a declared domain profile | A general guarantee of scientific validity |

Each check records its subject/input revisions, procedure, reviewer or tool, limitations and result: `pass`, `fail`, `inconclusive` or `not_run`. There is **no global scientific `verified` state**. Different agent identities or model families do not guarantee independent judgment; reviewer context/exposure and possible shared errors must be recorded.

Temporary session work becomes a durable research record only through explicit promotion. Pi is the first host, but records must remain interpretable without its sessions. Records are readable entity files plus append-only events and a rebuildable index, with an explicit recovery protocol; durability is tested on one machine and one local filesystem, and a second writer is refused rather than coordinated.

## Status and limits

Experimental prototype, unreleased (all packages `0.0.0`; APIs may change). 1,100+ tests pass on Node 22 and 24. The flow above was run against real services (five free databases, Scopus, Crossref, ORCID, arXiv, Elsevier open access) and, with a real model, the lazy tools, the verifier, the scout, the skill and the refusal to write without a person; the records of those runs are in [`odd/tasks/`](odd/tasks) (`live-run.md`, `first-model-runs.md`).

Not yet shown to work: IEEE Xplore, Web of Science and SpringerNature open access (implemented from documentation, no key to test with); a Pi subagent runtime loading the agents; a person answering the confirmation dialogs in Pi; a human reuse test of a record (#58) and human review of the writing (#60). Relevance is decided by a person: there is no source classifier yet. The design stance, the milestones M0–M6 and what each did and did not show are in [`docs/background.md`](docs/background.md); the detailed design is [ARCHITECTURE.md](ARCHITECTURE.md) and the decisions are in [`docs/decisions/`](docs/decisions/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributor Covenant](CODE_OF_CONDUCT.md). This README describes what has been built and tested; when a feature is finished and verified, it is updated here in the same change.

## License and citation

[MIT](LICENSE). Third-party components retain their own licenses; see [ARCHITECTURE.md](ARCHITECTURE.md) for the reuse discussion. To reference this work, use [CITATION.cff](CITATION.cff).
