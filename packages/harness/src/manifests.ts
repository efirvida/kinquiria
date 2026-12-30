import type { CapabilityManifest } from "@kinquiria/core";

export const COMPUTE_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "compute_execute",
    manifest: {
      capability: "compute.execute",
      namespace: "compute",
      version: "0.0.0",
      description:
        "Run a bounded local command inside a sandbox with a person-approved grant; retain a Run and its provenance.",
      kind: "primitive",
      consumes: ["asset"],
      produces: ["run"],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "optional",
      cost: { model: "none", wallSeconds: 600 },
      fallbackWhenUnavailable:
        "Refuses when the sandbox or interactive person is unavailable; never run unsandboxed.",
      limitations:
        "Linux only. Captures local runtime metadata, not a locked scientific environment. Execution reproduction remains a separate check. Existing regular files up to 64 MiB only; logs capped at 1 MiB; no remote backend or notebooks.",
    },
  },
];

/** A capability and the Pi tool that implements it. */
export interface CapabilityEntry {
  readonly manifest: CapabilityManifest;
  readonly tool: string;
}

/** Manifests of the tools registered by `extensions/evidence.js`. */
export const EVIDENCE_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "evidence_extract_claims",
    manifest: {
      capability: "evidence.extract_claims",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "Extract candidate claims from selected pages of a local PDF into drafts, with mechanical page and quote checks.",
      kind: "primitive",
      produces: ["claim"],
      consumes: ["source", "asset"],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "required",
      cost: { model: "balanced", wallSeconds: 25 },
      fallbackWhenUnavailable:
        "No configured Pi model: the call fails and nothing is saved. Do not substitute another provider.",
      limitations:
        "Drafts only: nothing is promoted and semantic support is not assessed. At most 10 pages, 20 candidates and 25 s per call; the PDF must be a local regular file inside the workspace.",
    },
  },
  {
    tool: "evidence_verify_locator",
    manifest: {
      capability: "evidence.verify_locator",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "Mechanically check that a locator's quote exists on the stated PDF page of a local file.",
      kind: "primitive",
      produces: [],
      consumes: ["claim", "asset"],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 5 },
      limitations:
        "Does not say whether the passage supports the claim. A quote found nowhere is inconclusive, not evidence of absence. The supplied source revision is context, not a certificate that it is current.",
    },
  },
];

const ledgerRead = {
  kind: "primitive",
  consumes: [],
  produces: [],
  emitsDerivation: "none",
  determinism: "deterministic",
  network: "none",
  cost: { model: "none", wallSeconds: 1 },
} as const;

/** Manifests of the read-only tools registered by `extensions/ledger.js`. */
export const LEDGER_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "ledger_lineage",
    manifest: {
      ...ledgerRead,
      capability: "evidence.lineage",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "From a claim id, walk to its derivations and evidence links with their locators and pages.",
      consumes: ["claim"],
      limitations:
        "Reads the ledger only. Links whose file drifted from the admitted revision are not served. At most 200 nodes are returned; the rest are counted.",
    },
  },
  {
    tool: "ledger_impact",
    manifest: {
      ...ledgerRead,
      capability: "evidence.impact",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "From a source id, list the claims, artifacts and questions that need reassessment if it changes or is withdrawn.",
      consumes: ["source"],
      limitations: "Names what to reassess, not what is false. Reads the ledger only.",
    },
  },
  {
    tool: "ledger_stale",
    manifest: {
      ...ledgerRead,
      capability: "prov.staleness",
      namespace: "prov",
      version: "0.0.0",
      description:
        "List claims, artifacts and questions that transitively depend on a retracted source, each with the source it traces to.",
      limitations:
        "Needs reassessment, not false. Covers retraction events recorded in this ledger only.",
    },
  },
  {
    tool: "ledger_findings",
    manifest: {
      ...ledgerRead,
      capability: "prov.findings",
      namespace: "prov",
      version: "0.0.0",
      description:
        "List review findings (failing checks) on one subject as open, addressed or confirmed, derived from revision-bound checks.",
      limitations:
        "A lifecycle, not a verdict. Confirmed needs a later pass by a reviewer separate from the failing reviewer and the revision's author; unknown revision order never confirms.",
    },
  },
  {
    tool: "ledger_drift",
    manifest: {
      ...ledgerRead,
      capability: "prov.drift",
      namespace: "prov",
      version: "0.0.0",
      description:
        "Report drift between ledger files and the recorded state, and preserved conflicts. Resolves nothing.",
      limitations:
        "A finding, not an error. Does not repair; recovery is an explicit separate action.",
    },
  },
];

export const KEYWORD_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "keywords_propose",
    manifest: {
      capability: "lit.project_keywords",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose labels for the project's keyword base; add them only after a person confirms.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Requires an interactive person. Agent-attributed, additive and idempotent by compatibility, case and whitespace only. Does not canonicalise or bind concepts.",
    },
  },
  {
    tool: "keywords_propose_variants",
    manifest: {
      capability: "lit.propose_keyword_variants",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose that two or more keyword labels of the library are one concept, with the sentence and the sources that show it. Pending until a person decides.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Only proposes: a person's acceptance binds. Every label must be a keyword the library prints. The recorded model is the session's own. Proposing a known set returns the existing proposal.",
    },
  },
  {
    tool: "problems_propose",
    manifest: {
      capability: "lit.propose_problems",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose an open problem that a source states, or what other sources do about one, each with its exact words. Pending until a person keeps it.",
      kind: "primitive",
      consumes: ["source"],
      produces: [],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "none",
      cost: { model: "cheap", wallSeconds: 70 },
      limitations:
        "Only proposes: a person keeps or discards. A quote that is not on its page is refused, and a source without a PDF cannot be quoted. What is said to resolve or to dispute is read again by a second model call that sees the page and not who proposed it: one reader of one page, measured only on pages written for it, that decides nothing. The other relations are not read again.",
    },
  },
  {
    tool: "problems_same",
    manifest: {
      capability: "lit.propose_same_problem",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose that two open problems of the project are one said twice, and why. Pending until a person merges them.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Only proposes: a person merges them or not, and can separate them later. Both must be problems the person kept, of the same library. Nobody checks the reason.",
    },
  },
  {
    tool: "systematic_read",
    manifest: {
      capability: "lit.read_for_review",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Read the works of a systematic review, each by an independent judge that sees the protocol and that work alone: screening by title and abstract, or the full text with the values the protocol asks for. Proposals only.",
      kind: "primitive",
      consumes: ["source"],
      produces: [],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "none",
      cost: { model: "cheap", wallSeconds: 600 },
      limitations:
        "Only proposes: a person accepts, rejects or settles. Its accuracy is not measured. A text longer than 160,000 characters is cut. A work with no PDF in a library cannot be read in full.",
    },
  },
  {
    tool: "taxonomy_propose_themes",
    manifest: {
      capability: "lit.propose_themes",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose new themes for the library's taxonomy: a name, an optional parent, a definition, the library keywords it includes and quotes of sources that show it. Pending until a person saves the theme.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Only proposes: a person saves every theme. Every include must be a keyword the library prints, every quote must be in the cited field of the cited source, and a name that a theme or a proposal has is refused. At most 8 proposals per call; an empty list is an abstention. The recorded model is the session's own.",
    },
  },
  {
    tool: "note_suggest_tags",
    manifest: {
      capability: "lit.suggest_note_tags",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Suggest tags for a note of the project. Pending until a person accepts each one; the note is not written.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Only suggests, for the words of the note as they are now: when they change, the suggestion is dropped. At most 5 tags per call; a tag the note has or a person rejected for it is refused.",
    },
  },
  {
    tool: "keywords_infer_from_metadata",
    manifest: {
      capability: "lit.infer_keywords",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose keywords a source does not declare, each citing the metadata field and the words that support it. Pending until a person decides.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Only proposes: a person's acceptance writes the keyword, marked inferred. The source is never edited. A quote that is not in the cited field is refused. The recorded model is the session's own.",
    },
  },
  {
    tool: "keywords_propose_groupings",
    manifest: {
      capability: "lit.propose_keyword_groupings",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose preferred terms for a library: groups of keyword labels judged in two orders. Pending until a person decides.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Only proposes: a person's acceptance binds. Answers that change with the order are queued labelled unstable, abstentions cannot-tell. Every label must be a keyword the library prints.",
    },
  },
];

const libraryRead = {
  kind: "primitive",
  consumes: [],
  produces: [],
  emitsDerivation: "none",
  determinism: "deterministic",
  network: "none",
  cost: { model: "none", wallSeconds: 1 },
} as const;

/** Manifests of library queries and additive folder import registered by `extensions/library.js`. */
export const LIBRARY_CAPABILITIES: readonly CapabilityEntry[] = [
  ...(["list_libraries", "search_across", "create", "register", "rename"] as const).map((name) => ({
    tool: `library_${name}`,
    manifest: {
      ...libraryRead,
      capability: `lit.${name}`,
      namespace: "lit",
      version: "0.0.0",
      description: {
        list_libraries: "List known named libraries with roots, status and source counts.",
        search_across:
          "Search project resolution-path libraries with qualified references and visible missing/degraded coverage.",
        create: "Create a named library with an immutable slug id and a display name.",
        register: "Register a named library at its filesystem root without moving files.",
        rename: "Rename a library display name after a person confirms; its id stays unchanged.",
      }[name],
      limitations:
        name === "list_libraries" || name === "search_across"
          ? "Read-only, workspace confined, no symlinks. Cross-library deduplication is a view, never a merge. Search uses one persisted index per library, by words and, when the embedding model is installed, by meaning; without it matching is by words and misses other languages unless the caller supplies a translation in queries. Weak hits are leads. Scores are corpus-local, not calibrated across libraries. Policies are declarative only, not access control. No UI."
          : "WRITE, workspace confined, no symlinks, attributed to agent:harness. Creation and registration are additive and need no confirmation; rename needs an interactive person. Metadata operations do not alter source records, grant access or copy sources. No UI.",
    },
  })),
  {
    tool: "library_sources",
    manifest: {
      ...libraryRead,
      capability: "lit.sources",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Query the project's sources with a MongoDB-style filter: list, count, sort and group by title, authors, year, venue, DOI, keywords, PDF and text stored (ADR-0027).",
      limitations:
        "Read-only. Metadata only: it does not search inside texts (library_retrieve does). Only as complete as the records; a missing year or DOI is missing, not zero. At most 200 rows a page.",
    },
  },
  {
    tool: "library_import_folder",
    manifest: {
      ...libraryRead,
      capability: "lit.import_folder",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Import a folder of PDFs through CSL ingestion, conservative admission and full-text attachment.",
      produces: ["source", "asset"],
      emitsDerivation: "required",
      determinism: "stochastic",
      network: "optional",
      cost: { model: "none", wallSeconds: 300 },
      limitations:
        "WRITE, additive, attributed to agent:harness; same no-confirmation policy as library_import_run. Paths are workspace confined and symlinks refused. Shared Crossref budget 0 to 300; offline degrades to header or filename. Known hashes skipped, ambiguous identities pending, never silently merged. Filename fallback explicitly admits without an identifier and retains an unidentified note and relative path in the import. Local GROBID or Poppler extraction; scans need OCR. No UI, cancellation or resume controls. Live services and real PDFs unverified.",
    },
  },
  ...(["network", "network_export"] as const).map((name) => ({
    tool: `library_${name}`,
    manifest: {
      ...libraryRead,
      capability: `lit.${name}`,
      namespace: "lit",
      version: "0.0.0",
      description:
        name === "network"
          ? "Build bibliometric networks with counting methods, thresholds and coverage denominators."
          : "Export bibliometric networks as VOSviewer JSON or map/network text with a metadata description.",
      limitations:
        "Derived read-only records, no identity inference, network, layout or clustering. Missing stored references are not evidence of zero citations; provider completeness is unknown. Citation links are undirected. Text metadata is a companion description.",
    },
  })),
  {
    tool: "library_keyword_candidates",
    manifest: {
      ...libraryRead,
      capability: "lit.keyword_candidates",
      namespace: "lit",
      version: "0.0.0",
      description: "Propose keyword candidates from source titles and declared keyword labels.",
      limitations:
        "Candidates are proposals for a person, never labels or concepts. Abstracts are not stored in the library; this derived view writes nothing.",
    },
  },
  {
    tool: "library_bibliometrics",
    manifest: {
      ...libraryRead,
      capability: "lit.bibliometrics",
      namespace: "lit",
      version: "0.0.0",
      description: "Return derived bibliometric tables over the library's records.",
      limitations:
        "Tables are counts with denominators, not statistics about the field, and are only as complete as the records. No identity inference or writes.",
    },
  },
  {
    tool: "library_reference_tree",
    manifest: {
      ...libraryRead,
      capability: "lit.expand",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Walk the stored references (or citations) of a source outward, bounded by depth and node count, and name what could still be expanded.",
      consumes: ["source"],
      limitations:
        "Follows resolved citation edges already in the library; unresolved mentions are not in it, so a tree is not a complete bibliography. It does not search providers.",
    },
  },
  {
    tool: "library_keyword_groups",
    manifest: {
      ...libraryRead,
      capability: "lit.keywords",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Group the library's keyword labels that differ only in case, hyphenation, spacing or plural.",
      limitations:
        "Normal forms only: an acronym such as FEM is not joined to its expansion without an approved concept binding. English-oriented plural rule; a derived view that stores nothing.",
    },
  },
  {
    tool: "library_author_proposals",
    manifest: {
      ...libraryRead,
      capability: "lit.authors",
      namespace: "lit",
      version: "0.0.0",
      description:
        "List author records that may be the same person, with the evidence: a shared ORCID, or a matching name plus a shared coauthor.",
      limitations:
        "Proposals only; nothing is merged. The same name alone proposes nothing and conflicting ORCIDs rule a merge out. Name keys suit Western naming and can be wrong elsewhere.",
    },
  },
  {
    tool: "library_retrieve",
    manifest: {
      ...libraryRead,
      capability: "lit.corpus_search",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Find passages in the texts stored in a library, by words and, when the embedding model is installed, by meaning; each hit has its source, the stored text asset and a character range.",
      consumes: ["source", "asset"],
      limitations:
        "Without the embedding model matching is by words: it misses paraphrase and other languages unless the caller supplies a translation in queries. A hit shows where text exists, not that it supports a claim; weak hits are leads. Sources with no stored text are degraded and listed. Abstract-only text is shallow. A hit whose extractor is pdf-ocr-json was read from the pictures of a scan: its numbers and formulas can be wrong, and are checked on the page before they are used.",
    },
  },
  {
    tool: "library_read",
    manifest: {
      ...libraryRead,
      capability: "lit.read",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Read the stored text of one source in order, by pages or by section, with whole paragraphs.",
      consumes: ["source", "asset"],
      limitations:
        "Only what was extracted from the file: tables and equations of a PDF can be garbled. A source without full text gives its abstract, or nothing.",
    },
  },
  {
    tool: "library_candidates",
    manifest: {
      ...libraryRead,
      capability: "lit.candidates",
      namespace: "lit",
      version: "0.0.0",
      description:
        "List the references of the library's sources that are not sources and carry a DOI: the candidates for further reading.",
      consumes: ["source"],
      limitations:
        "Only references already admitted as pending (see doc.references_extract). Reaching a candidate does not make it relevant. References without an identifier are counted, not listed.",
    },
  },
];

/** Agent literature-search flow, registered by `extensions/discover.js` (ADR-0013 decision 9). */
export const DISCOVER_CAPABILITIES: readonly CapabilityEntry[] = (
  ["run", "get", "judge", "propose", "screen", "import", "expand", "status"] as const
).map((name) => ({
  tool: `discover_${name}`,
  manifest: {
    ...libraryRead,
    capability: `lit.discover_${name}`,
    namespace: "lit",
    version: "0.0.0",
    description: {
      run: "Run typed literature queries with a shared request budget and persist a visible agent search run.",
      get: "Read a bounded screening packet with abstracts and separate person judgments and agent proposals.",
      judge:
        "Propose relevance judgments with a reason and declared screening packet; never judge as a person.",
      propose:
        "Propose to the person works found online that would fill what their library does not say.",
      screen:
        "Judge each work of a run with its own independent, blind model call, and record the verdicts as agent proposals.",
      import:
        "Ask a person to import selected stored discovery works through ordinary library admission.",
      expand:
        "Expand DOI-bearing library seeds through OpenAlex references and citations under a shared budget.",
      status: "Read recent discovery runs and effective relevance counts by person or agent.",
    }[name],
    determinism:
      name === "run" || name === "expand" || name === "screen" ? "stochastic" : "deterministic",
    network: name === "run" || name === "expand" || name === "screen" ? "required" : "none",
    cost: {
      model: name === "screen" ? "cheap" : "none",
      wallSeconds: name === "expand" ? 600 : name === "screen" ? 900 : name === "run" ? 150 : 5,
    },
    limitations: [
      "Workspace confined. Judgments are proposals; reaching a candidate is not relevance. Empty results are not evidence of absence. Nothing is imported without a person.",
      {
        run: "1–5 queries, one 1–50 provider request budget; per-query provider caps and 100 summary rows. Partial coverage remains visible; no abstracts returned. OpenAlex DOI existence is checked against the DOI registry; a matching Crossref hit proves registration without a request. Other providers are not checked by default. Only confirmed missing DOIs are hidden; unverified works remain listed. Up to 300 DOI checks outside the provider budget, valid cache 90 days, missing cache 3 days. Registration is not landing-page availability or paper relevance. Optional sessionId must match /^s\\d+$/ and is only an untrusted display label, never authorization.",
        get: "At most 25 works per packet; abstracts truncated at 1500 characters, no raw entries.",
        judge:
          "At most 50 agent proposals, each with a required reason of at most 300 characters. Person judgments take precedence and are never overwritten.",
        propose:
          "At most 10 works, each with a reason of at most 300 characters and what was read of it. Works already in a library are given back, not proposed. A person adds them; this tool adds nothing.",
        screen:
          "One model call per work, each alone: the judge sees the question and that one work, never another work or a verdict. The packet is recorded from what was really sent. No limit unless one is given; concurrency 1–8. Person judgments are never replaced; a verdict is a proposal.",
        import:
          "At most 50 selected keys. Interactive confirmation lists titles; effective not_relevant is skipped unless explicitly overridden. Additive admission leaves ambiguous identities pending.",
        expand:
          "At most 200 DOI seeds, depth 1–3, one 1–500 request budget, top 50 frontier per round. Counts describe stored links, not relevance or completeness. Budget and offline interruptions are persisted. No library admission.",
        status: "Read-only, latest 25 runs and effective counts over recorded judgments only.",
      }[name],
    ].join(" "),
  },
}));

/** Manifests of the tools registered by `extensions/discovery.js`. */
export const DISCOVERY_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "orcid_lookup",
    manifest: {
      ...libraryRead,
      capability: "doc.orcid_record",
      namespace: "doc",
      version: "0.0.0",
      description: "Read a known ORCID iD's public record without an API key.",
      network: "required",
      cost: { model: "none", wallSeconds: 20 },
      limitations:
        "The record is the person's own assertion, not verified facts. The tool never searches by name and never writes to a library. Needs no key; requestBudget caps requests at 1 to 2.",
    },
  },
  {
    tool: "library_how_cited",
    manifest: {
      ...libraryRead,
      capability: "lit.how_cited",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Read the sentences in which other works cite a library source, and what the provider says each citation is for.",
      consumes: ["source"],
      determinism: "stochastic",
      network: "required",
      auth: ["SEMANTIC_SCHOLAR_API_KEY"],
      cost: { model: "none", wallSeconds: 60 },
      fallbackWhenUnavailable:
        "The key is optional: without it the provider is often busy. Record the citations as not read; that is not an absence of citations.",
      limitations:
        "Semantic Scholar only, by DOI, at most 5000 citations. Many citations have no sentence and fewer have a label. A label (compares results, uses its method, background) never means support or contradiction: a person reads the sentence and decides. Nothing here is evidence for a claim. A read of the tool is not kept.",
    },
  },
  {
    tool: "discovery_search",
    manifest: {
      capability: "lit.search",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Search OpenAlex, Crossref, arXiv, Semantic Scholar, PubMed, IEEE Xplore, Scopus and Web of Science with one boolean query and a request budget.",
      kind: "primitive",
      consumes: ["question"],
      produces: [],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "required",
      auth: [
        "IEEE_XPLORE_API_KEY",
        "NCBI_API_KEY",
        "SCOPUS_API_KEY",
        "SEMANTIC_SCHOLAR_API_KEY",
        "WOS_API_KEY",
      ],
      cost: { model: "none", wallSeconds: 30, money: "low" },
      fallbackWhenUnavailable:
        "A provider without its key, or that fails, is recorded in coverage and the others still run. Record the search as not executed for it; earlier evidence is not invalidated.",
      limitations:
        "Results are a sample of what providers index, not exhaustive; empty is not absence. Request shapes follow provider documentation and were not verified against live services. Keyed providers need their key (see lit.credentials). Discovery is not support: nothing here creates an evidence link, and nothing is admitted to a library.",
    },
  },
  {
    tool: "discovery_credentials",
    manifest: {
      capability: "lit.credentials",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Show which provider API keys are set, or have the person set or clear one. Values are never shown to the model.",
      kind: "primitive",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 1 },
      fallbackWhenUnavailable:
        "Without an interactive session a key cannot be set here; set the environment variable named in the error.",
      limitations:
        "The value is typed into a terminal dialog that does not mask it. Stored in an owner-only file outside any workspace; the environment takes precedence.",
    },
  },
  {
    tool: "discovery_acquire_fulltext",
    manifest: {
      capability: "doc.fetch",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Fetch the open-access full text of a library source (PDF or JATS) by its DOI or arXiv id, attach it as a new version, and extract its text.",
      kind: "primitive",
      consumes: ["source"],
      produces: ["asset"],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "required",
      cost: { model: "none", wallSeconds: 60 },
      fallbackWhenUnavailable:
        "If no open location answers, the source keeps its metadata only and the attempts are reported. Record the full text as not acquired; do not look for it elsewhere.",
      limitations:
        "Open-access locations only; no paywall is passed. Needs a DOI or arXiv id. Unpaywall needs KINQUIRIA_MAILTO. A scanned PDF has no text layer and is attached with text not_extracted. Shapes of Unpaywall and Europe PMC responses were not verified against live services.",
    },
  },
  {
    tool: "library_plan_acquisition",
    manifest: {
      ...libraryRead,
      capability: "doc.fetch_plan",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Plan a bounded full-text acquisition pass after discovery and import, without network or writes.",
      consumes: ["source"],
      limitations:
        "Eligibility is not relevance. Skips stored content and recent failures; prioritizes PDF/open-access evidence, then arXiv. DOI-only sources require includeUnknown. Returns a capped queue and counts, not content.",
    },
  },
  {
    tool: "library_run_acquisition",
    manifest: {
      ...libraryRead,
      capability: "doc.fetch_batch",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Acquire and record a bounded batch of open full texts with one shared request budget.",
      consumes: ["source"],
      produces: ["asset"],
      determinism: "stochastic",
      network: "required",
      cost: { model: "none", wallSeconds: 60 },
      limitations:
        "Open locations only; no paywall is passed. An article without a PDF address or open-access evidence is tried only with includeUnknown; arXiv itself supplies an open location. Results are summaries, never content. Requires requestBudget (1 to 300) and maxSources (1 to 100). Budget interruptions resume immediately; negative lookups observe retryAfterDays. Credentials and contact configuration are the same as doc.fetch.",
    },
  },
  {
    tool: "library_enrich_references",
    manifest: {
      capability: "doc.references_extract",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Connect a library source to the works it cites, from the references its publisher deposited at Crossref; those not yet in the library stay pending as candidates.",
      kind: "primitive",
      consumes: ["source"],
      produces: [],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "required",
      cost: { model: "none", wallSeconds: 10 },
      fallbackWhenUnavailable:
        "If Crossref does not answer or knows no references, the source keeps no outgoing citations; record that references were not obtained.",
      limitations:
        "Needs a DOI. Crossref deposits can be partial or missing: an empty list is not evidence that the work cites nothing. A reference never creates a source; pending references are candidates, and reaching one does not make it relevant. Response shape not verified against the live service.",
    },
  },
  {
    tool: "library_extract_pdf_references",
    manifest: {
      ...libraryRead,
      capability: "doc.references_extract_pdf",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Extract references from a library source's newest stored PDF and admit citation edges or pending candidates.",
      consumes: ["source", "asset"],
      limitations:
        "Needs a GROBID service running on this computer; the PDF never leaves the machine. Reaching a reference does not make it relevant. No extracted references is a fact about the PDF extraction, not evidence of no citations. Idempotent; a reference never creates a source.",
    },
  },
  {
    tool: "library_extract_structure",
    manifest: {
      ...libraryRead,
      capability: "doc.structure_extract_pdf",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Extract the structure of a source's newest stored PDF (sections, paragraphs, figures, tables, formulas, each with its PDF pages) through a local GROBID, and attach it as a version derived from the PDF.",
      consumes: ["source", "asset"],
      limitations:
        "Needs a local GROBID service; the PDF never leaves the machine. Layout errors are GROBID's: a misread table or a merged figure caption stays as GROBID produced it. Pages come from GROBID's coordinates, not from re-checking the PDF. Consolidation, off by default, sends the parsed header and references to Crossref.",
    },
  },
  {
    tool: "library_accept_candidate",
    manifest: {
      capability: "lit.accept",
      namespace: "lit",
      version: "0.0.0",
      description:
        "After a person confirms, look a candidate's DOI up at Crossref and admit it to the library as a source.",
      kind: "primitive",
      consumes: [],
      produces: ["source"],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "required",
      cost: { model: "none", wallSeconds: 5 },
      fallbackWhenUnavailable:
        "Without a person or without Crossref the candidate stays pending; do not admit it another way.",
      limitations:
        "A person must confirm. Being cited does not make a work relevant. Crossref metadata is a database's assertion, not a verified record; a DOI Crossref does not know is not admitted. Response shape not verified against the live service.",
    },
  },
];

const writeBase = {
  kind: "primitive",
  produces: [],
  emitsDerivation: "required",
  determinism: "deterministic",
  network: "none",
  cost: { model: "none", wallSeconds: 2 },
} as const;

/** Manifests of the tools registered by `extensions/proposals.js` (ADR-0013 decision 4). */
export const PROPOSAL_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "environment_suggest_packages",
    manifest: {
      ...writeBase,
      emitsDerivation: "none",
      capability: "compute.suggest_packages",
      namespace: "compute",
      version: "0.0.0",
      description:
        "Suggest packages of conda-forge that a notebook needs and its environment does not have. A person sees what would change and decides.",
      consumes: [],
      fallbackWhenUnavailable:
        "Tell the person which package is missing; never install one in another way.",
      limitations:
        "Only suggests: nothing is installed until a person accepts. Only packages of conda-forge. Packages a person rejected for an environment are not suggested for it again.",
    },
  },
  {
    tool: "propose_change",
    manifest: {
      ...writeBase,
      capability: "manuscript.propose_change",
      namespace: "manuscript",
      version: "0.0.0",
      description:
        "Record a proposed change to a workspace note or manuscript, bound to the revisions it read. Changes no file.",
      consumes: [],
      fallbackWhenUnavailable:
        "Describe the change to the person instead; never edit the file directly.",
      limitations:
        "A text replacement anchored by a quote with context, or a new file. Maps and ledger entities are not proposal targets yet.",
    },
  },
  {
    tool: "proposal_list",
    manifest: {
      ...writeBase,
      emitsDerivation: "none",
      capability: "manuscript.proposals",
      namespace: "manuscript",
      version: "0.0.0",
      description: "List proposals with their status and whether a pending one's inputs changed.",
      consumes: [],
      limitations:
        "Reads the proposal records only; it does not judge whether a proposal is right.",
    },
  },
  {
    tool: "proposal_decide",
    manifest: {
      ...writeBase,
      capability: "manuscript.decide_proposal",
      namespace: "manuscript",
      version: "0.0.0",
      description:
        "A person accepts or rejects a proposal; accept applies it only while every recorded revision still matches, otherwise it is recorded as stale.",
      consumes: [],
      fallbackWhenUnavailable: "Without an interactive person the proposal stays pending.",
      limitations:
        "A person must confirm. A stale proposal is never applied; ask the agent to propose again against the new revision.",
    },
  },
];

const taxonomyBase = { ...writeBase, consumes: [] } as const;

/** Manifests of the tools registered by `extensions/taxonomy.js` (#174). */
export const TAXONOMY_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "library_taxonomy",
    manifest: {
      ...taxonomyBase,
      emitsDerivation: "none",
      capability: "lit.taxonomy",
      namespace: "lit",
      version: "0.0.0",
      description:
        "List theme taxonomy versions with their status, and the current approved version.",
      limitations: "Reads taxonomy records only; it classifies nothing.",
    },
  },
  {
    tool: "library_propose_taxonomy",
    manifest: {
      ...taxonomyBase,
      capability: "lit.propose_taxonomy",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Propose a new version of a theme taxonomy; the reserved routes none, other and unclear are always added. Pending until a person approves.",
      limitations:
        "A proposal changes nothing that counts until approved. Definitions are the proposer's; nothing checks that themes are well chosen.",
    },
  },
  {
    tool: "library_approve_taxonomy",
    manifest: {
      ...taxonomyBase,
      capability: "lit.approve_taxonomy",
      namespace: "lit",
      version: "0.0.0",
      description: "A person approves one taxonomy version, which becomes the current one.",
      fallbackWhenUnavailable: "Without an interactive person the version stays pending.",
      limitations: "A person must confirm. Earlier versions stay readable; nothing is deleted.",
    },
  },
];

const curationBase = { ...writeBase, consumes: [] } as const;

/** Manifests of the tools registered by `extensions/curation.js` (#156, #157). */
export const CURATION_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "library_propose_equivalence",
    manifest: {
      ...curationBase,
      capability: "lit.propose_equivalence",
      namespace: "lit",
      version: "0.0.0",
      description: "Queue a proposed keyword equivalence with its origin; binds nothing.",
      limitations:
        "A proposal is not an equivalence until a person accepts it. Already-bound labels are refused.",
    },
  },
  {
    tool: "library_equivalence_queue",
    manifest: {
      ...curationBase,
      emitsDerivation: "none",
      capability: "lit.equivalence_queue",
      namespace: "lit",
      version: "0.0.0",
      description: "List proposed keyword equivalences and their status.",
      limitations: "Reads the queue only.",
    },
  },
  {
    tool: "library_decide_equivalence",
    manifest: {
      ...curationBase,
      capability: "lit.decide_equivalence",
      namespace: "lit",
      version: "0.0.0",
      description: "A person accepts a queued equivalence (binding a concept) or rejects it.",
      limitations: "A person must confirm. Decided once per proposal.",
    },
  },
  {
    tool: "library_unbind_concept",
    manifest: {
      ...curationBase,
      capability: "lit.unbind_concept",
      namespace: "lit",
      version: "0.0.0",
      description: "A person undoes a concept binding, wholly or for some labels.",
      limitations: "A person must confirm. The original binding stays in the history.",
    },
  },
  {
    tool: "library_decide_authors",
    manifest: {
      ...curationBase,
      capability: "lit.decide_authors",
      namespace: "lit",
      version: "0.0.0",
      description: "A person records whether two author records are the same person.",
      limitations:
        "A person must confirm. The latest decision per pair is in force; a shared name alone is never evidence.",
    },
  },
  {
    tool: "library_add_orcid_aliases",
    manifest: {
      ...curationBase,
      network: "required",
      capability: "lit.orcid_aliases",
      namespace: "lit",
      version: "0.0.0",
      description: "Add an author's ORCID name variants as documented aliases.",
      limitations:
        "Only for an author whose record already holds that ORCID; the names are the person's own assertions.",
    },
  },
  {
    tool: "library_resolve_affiliation",
    manifest: {
      ...curationBase,
      network: "required",
      capability: "lit.resolve_affiliation",
      namespace: "lit",
      version: "0.0.0",
      description: "Record ROR candidates for a free-text affiliation as a proposal.",
      limitations: "Changes no table. ROR's chosen flag is a hint, not a decision.",
    },
  },
  {
    tool: "library_decide_affiliation",
    manifest: {
      ...curationBase,
      capability: "lit.decide_affiliation",
      namespace: "lit",
      version: "0.0.0",
      description: "A person maps a free-text affiliation to a ROR organisation, or to none.",
      limitations:
        "A person must confirm. Institution and country tables use the latest decision per affiliation text.",
    },
  },
];

const workspaceBase = {
  kind: "primitive",
  produces: [],
  consumes: [],
  emitsDerivation: "none",
  determinism: "deterministic",
  network: "none",
  cost: { model: "none", wallSeconds: 2 },
} as const;

/** Manifests of the tools registered by `extensions/workspace.js` (ADR-0014, #183). */
export const WORKSPACE_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "workspace_search",
    manifest: {
      ...workspaceBase,
      capability: "doc.workspace_search",
      namespace: "doc",
      version: "0.0.0",
      description: "Search notes, proposals, claims and references; one line per hit, no content.",
      limitations:
        "Lexical word matching, rebuilt from the files on each call. It finds words, not meaning; a hit is not evidence.",
    },
  },
  {
    tool: "workspace_read",
    manifest: {
      ...workspaceBase,
      capability: "doc.workspace_read",
      namespace: "doc",
      version: "0.0.0",
      description: "Read one workspace item under a token cap, with a pointer to the rest.",
      limitations:
        "Returns text as stored; a note is not knowledge until promoted through the ledger.",
    },
  },
  {
    tool: "workspace_neighbors",
    manifest: {
      ...workspaceBase,
      capability: "doc.workspace_neighbors",
      namespace: "doc",
      version: "0.0.0",
      description: "One step of links and backlinks from a workspace item.",
      limitations:
        "Only explicit links ([[wikilinks]] and proposal targets); no inferred relations.",
    },
  },
  {
    tool: "project_describe",
    manifest: {
      ...workspaceBase,
      capability: "doc.project_describe",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Read the project descriptor: where the libraries, ledger, manuscript, notes and data are, and the conventions.",
      limitations:
        "Paths, names and descriptions only, from project.yaml (or derived from the folder when it has none). It says where things are, not what they contain.",
    },
  },
];

/** Manifests of the tools registered by `extensions/write.js`. */
export const WRITE_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "ledger_promote_draft",
    manifest: {
      ...writeBase,
      capability: "evidence.link",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "Promote a staged draft claim and its evidence link into the ledger, on the draft's own passing mechanical locator check, after a person confirms.",
      consumes: ["claim", "evidence-link"],
      produces: ["claim", "evidence-link", "check"],
      fallbackWhenUnavailable:
        "Without an interactive person the draft stays a draft; do not promote another way.",
      limitations:
        "A person must confirm each promotion. Records the claim, link and a locator-validity check only: whether the source supports the claim is a separate check and is not run here.",
    },
  },
  {
    tool: "ledger_retract_source",
    manifest: {
      ...writeBase,
      capability: "prov.retract",
      namespace: "prov",
      version: "0.0.0",
      description:
        "Record that a source was withdrawn, after a person confirms. Claims, artifacts and questions that depend on it become stale.",
      consumes: ["source"],
      limitations:
        "A person must confirm. Changes no entity file; dependents need reassessment, they are not declared false.",
    },
  },
  {
    tool: "library_import_run",
    manifest: {
      ...writeBase,
      capability: "lit.resolve",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Admit the results of a saved search into a bibliographic library through normalize, resolve and admit, after a person confirms; possible duplicates stay pending.",
      consumes: ["question"],
      produces: ["source"],
      emitsDerivation: "none",
      limitations:
        "A person must confirm (the dialog shows the entry count and the saved run); without an interactive session it refuses. Imports every entry of the run, with no relevance filter. Additive and idempotent, attributed to agent:harness. Resolution is conservative: an entry without an identifier, or one that may duplicate a source, is pending for a person, not merged. Reads a run saved by lit.search; it does not search.",
    },
  },
  {
    tool: "library_bind_concept",
    manifest: {
      ...writeBase,
      capability: "lit.concepts",
      namespace: "lit",
      version: "0.0.0",
      description:
        "Record that several keyword labels are one concept, after a person confirms; the way an acronym and its expansion are joined.",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      limitations:
        "A person must confirm. Explicit and attributed; a label belongs to at most one concept. Undoing a binding is not implemented.",
    },
  },
];

/** Manifests of the tools registered by `extensions/record.js`. */
export const RECORD_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "ledger_handoff",
    manifest: {
      kind: "primitive",
      capability: "prov.query",
      namespace: "prov",
      version: "0.0.0",
      description:
        "Get the resumable state of a research record: integrity first, then claims with their links and checks, sources, never-run check dimensions and runs.",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 2 },
      limitations:
        "Derived from recorded links and checks, not a verdict. Truncated past 30000 characters. Rebuilds the ledger's disposable index.",
    },
  },
  {
    tool: "writing_build",
    manifest: {
      kind: "primitive",
      capability: "manuscript.check",
      namespace: "manuscript",
      version: "0.0.0",
      description:
        "Build a manuscript from a template and the ledger; every figure, table and value must resolve to a recorded artifact or the build fails closed.",
      consumes: ["artifact", "source"],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 5 },
      fallbackWhenUnavailable:
        "An unresolved placeholder stays visible and is reported; do not fill it in by hand.",
      limitations:
        "Checks that what the text points at exists with the recorded hash; it does not check that the text says something true. Does not convert to PDF or docx.",
    },
  },
  {
    tool: "scout_check_refs",
    manifest: {
      kind: "primitive",
      capability: "doc.check_refs",
      namespace: "doc",
      version: "0.0.0",
      description:
        "Check the path:line references of a scout report against the files: confirmed only if the cited lines contain the finding's symbol.",
      consumes: [],
      produces: [],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 1 },
      limitations:
        "Confirms that the cited lines contain a literal, not that the note about them is right. A finding without a symbol is unchecked. Files over 2 MiB are refused.",
    },
  },
];
