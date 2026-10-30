import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { approveVersion, proposeSameConcept, proposeVersion, type ProposeInput, type ThemeSnapshot } from "../../../packages/harness/dist/index.js";
import { normalizeKeyword } from "../../../packages/library/dist/keywords.js";
import type { LibraryApp } from "./library-app.ts";

/** Seed only the Keywords parity app with a deterministic, API-imported dominant group. */
export async function seedKeywordParity(app: LibraryApp): Promise<void> {
  const bibtex = Array.from({ length: 32 }, (_, index) => {
    const suffix = String(index + 1).padStart(2, "0");
    return `@article{keyword-parity-${suffix},\n  title={Keyword parity source ${suffix}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/keyword-parity.${suffix}},\n  keywords={cohesive zone model}\n}`;
  }).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "keyword-parity.bib"), bibtex);
  await app.call("library.importFile", { path: "keyword-parity.bib", libraryId: "thesis" });

  const extra = [["CZM", 9], ["Cohesive zone modelling", 6]] as const;
  const more = extra.flatMap(([label, count]) => Array.from({ length: count }, (_, index) => {
    const key = `keyword-parity-${label.toLowerCase().replace(/\W+/g, "-")}-${index + 1}`;
    return `@article{${key},\n  title={Keyword parity ${label} ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/${key}},\n  keywords={${label}}\n}`;
  })).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "keyword-parity-forms.bib"), more);
  await app.call("library.importFile", { path: "keyword-parity-forms.bib", libraryId: "thesis" });
  await app.call("vocabulary.concept.bind", { forms: ["cohesive zone model", "czm", "cohesive zone modelling"], preferredLabel: "cohesive zone model" });

  const result = await app.call("library.sources", {
    libraryId: "thesis",
    includeKeywords: true,
    limit: 500,
  }) as { rows: { keywords?: string[] }[] };
  const seeded = result.rows.filter((row) => row.keywords?.includes("cohesive zone model")).length;
  if (seeded < 32) throw new Error(`Expected 32 API-imported keyword sources, found ${seeded}`);
}

export const IEA_TURBINE = "iea 15 mw reference turbine";
export const IEA_WIND_TURBINE = "iea 15 mw reference wind turbine";

/** The owner's case: two spellings that are one keyword, plus unrelated groups, imported through the API. */
export async function seedIeaGroups(app: LibraryApp): Promise<void> {
  const entries: [string, string][] = [
    ["IEA 15 MW reference turbine", "iea-1"],
    ["IEA 15 MW Reference Turbine", "iea-2"],
    ["IEA 15 MW reference turbine", "iea-3"],
    ["IEA 15 MW reference wind turbine", "iea-4"],
    ["IEA 15 MW reference wind turbine", "iea-5"],
    ["floating platform", "iea-6"],
  ];
  const bibtex = entries.map(([keywords, key], index) =>
    `@article{${key},\n  title={IEA seed source ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/iea-seed.${index + 1}},\n  keywords={${keywords}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "iea-seed.bib"), bibtex);
  await app.call("library.importFile", { path: "iea-seed.bib", libraryId: "thesis" });
}

const TS = "2026-10-28T10:00:00.000Z";
const decisionModel = { origin: "agent", model: "Sonnet 5.5", proposedBy: "agent:decision-model", ts: TS } as const;
const procedure = { proposedBy: "procedure:keyword-groups", ts: TS } as const;

/**
 * The review queue of keyword-review.html: seven pairs of the mockup, three more behind "Show more", written
 * the way a decision model and the procedures write them (the harness API, one line per proposal).
 * Only the pairs exist: no procedure proposes inferred keywords or vocabulary imports yet.
 */
function reviewQueuePairs(): ProposeInput[] {
  const probes = (first: string, second: string, ...outcomes: ("same_concept" | "different" | "cannot_tell")[]) =>
    [first, second].slice(0, outcomes.length).map((shownFirst, at) => ({ shownFirst, outcome: outcomes[at]! }));
  return [
    { ...decisionModel, forms: ["spectrum loading", "variable amplitude loading"], labels: ["spectrum loading", "variable amplitude loading"], preferredLabel: "variable amplitude loading", sourceCounts: [11, 14], inBoth: 4, evidence: "Agent: both labels describe a load history whose amplitude varies; 4 sources use them interchangeably in the abstract." },
    { ...procedure, origin: "note-tag", forms: ["wöhler curve", "s n curve"], labels: ["Wöhler curve", "S–N curve"], preferredLabel: "S–N curve", sourceCounts: [6, 19], inBoth: 3, evidence: "listed as aliases of one topic" },
    { ...procedure, origin: "normal-form-variant", forms: ["glass fibre", "glass fiber"], labels: ["glass fibre", "glass fiber"], preferredLabel: "glass fibre", sourceCounts: [12, 4], inBoth: 0, evidence: "one word differs by a letter" },
    { ...decisionModel, forms: ["rainflow counting", "rainflow cycle counting"], labels: ["rainflow counting", "rainflow cycle counting"], preferredLabel: "rainflow counting", sourceCounts: [12, 3], inBoth: 2, evidence: "Both labels name the same counting method.", decision: { outcome: "same_concept", packet: "with abstract", probes: probes("rainflow counting", "rainflow cycle counting", "same_concept", "same_concept") } },
    { ...decisionModel, forms: ["debonding", "delamination"], labels: ["debonding", "delamination"], preferredLabel: "delamination", sourceCounts: [5, 22], inBoth: 1, evidence: "Read the titles of the sources that use either label.", decision: { outcome: "same_concept", packet: "titles only", probes: probes("debonding", "delamination", "same_concept", "different") },
      examples: [
        { ref: "thesis:S-0001", title: "Mode-mixity effects on fatigue delamination in bonded laminates", year: 2022 },
        { ref: "thesis:S-0002", title: "Interface debonding in glass-fibre adhesive joints under block loading", year: 2020 },
        { ref: "thesis:S-0003", title: "Delamination growth in scarf repairs of composite laminates", year: 2023 },
      ] },
    { ...decisionModel, forms: ["bond line", "adhesive layer"], labels: ["bond line", "adhesive layer"], preferredLabel: "adhesive layer", sourceCounts: [7, 3], inBoth: 0, evidence: "The titles do not say whether the two labels name one thing.", decision: { outcome: "cannot_tell", packet: "titles only", probes: probes("bond line", "adhesive layer", "cannot_tell", "cannot_tell") } },
    { ...procedure, origin: "similarity", forms: ["fem", "finite element"], labels: ["FEM", "finite elements"], preferredLabel: "finite elements", sourceCounts: [17, 6], inBoth: 5, evidence: "appear together in 5 sources" },
    { ...procedure, origin: "note-tag", forms: ["crack growth", "crack propagation"], labels: ["crack growth", "crack propagation"], preferredLabel: "crack growth", sourceCounts: [30, 21], inBoth: 8, evidence: "tagged together in one note" },
    { ...procedure, origin: "similarity", forms: ["bonded joint", "adhesive bonded joint"], labels: ["bonded joint", "adhesive bonded joint"], preferredLabel: "bonded joint", sourceCounts: [9, 4], inBoth: 0, evidence: "the same words without the first" },
    { ...decisionModel, forms: ["stiffness degradation", "stiffness loss"], labels: ["stiffness degradation", "stiffness loss"], preferredLabel: "stiffness degradation", sourceCounts: [8, 5], inBoth: 1, evidence: "Both labels describe a falling stiffness.", decision: { outcome: "same_concept", packet: "with abstract", probes: probes("stiffness degradation", "stiffness loss", "same_concept", "same_concept") } },
  ];
}

/** Seed the review queue; the dock opens on the unstable pair, as keyword-review.html does. */
export async function seedReviewQueueParity(app: LibraryApp): Promise<void> {
  await app.call("vocabulary.concept.bind", { forms: ["fem", "finite element method"], preferredLabel: "finite element method" });
  await app.call("vocabulary.concept.bind", { forms: ["finite element", "finite element analysis"], preferredLabel: "finite element analysis" });
  await app.call("vocabulary.concept.bind", { forms: ["delamination", "interlaminar failure"], preferredLabel: "delamination" });
  for (const pair of reviewQueuePairs()) await proposeSameConcept(app.fixture.projectDir, pair);
}

/** Keyword groups from which the deterministic procedures propose: an acronym, a spelling variant and an unrelated label. */
export async function seedProposalGroups(app: LibraryApp): Promise<void> {
  const entries: [string, string][] = [
    ["FEM", "p-1"], ["FEM", "p-2"], ["FEM, rainflow counting", "p-3"],
    ["finite element method", "p-4"], ["Finite element method, FEM", "p-5"],
    ["glass fibre", "p-6"], ["glass fiber", "p-7"],
  ];
  const bibtex = entries.map(([keywords, key], index) =>
    `@article{${key},\n  title={Proposal seed source ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/proposal-seed.${index + 1}},\n  keywords={${keywords}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "proposal-seed.bib"), bibtex);
  await app.call("library.importFile", { path: "proposal-seed.bib", libraryId: "thesis" });
}

const theme = (id: string, label: string, definition: string, extra: Partial<ThemeSnapshot> = {}): ThemeSnapshot => ({ id, label, definition, includes: [], excludes: [], ...extra });
const forms = (...labels: string[]) => labels.map(normalizeKeyword);

/** Thirty sources whose keywords the rules of the taxonomy below match in different ways. */
const TAXONOMY_SOURCES: readonly string[] = [
  ...Array.from({ length: 6 }, () => "S-N curve, adhesive joint"),
  ...Array.from({ length: 4 }, () => "Miner rule, damage accumulation"),
  ...Array.from({ length: 3 }, () => "variable amplitude loading, rainflow counting"),
  ...Array.from({ length: 3 }, () => "spectrum loading, constant amplitude"),
  ...Array.from({ length: 4 }, () => "cohesive zone model, delamination"),
  ...Array.from({ length: 3 }, () => "moisture, ageing"),
  ...Array.from({ length: 3 }, () => "test method, standards"),
  ...Array.from({ length: 2 }, () => "finite element method"),
];

/**
 * taxonomy.html: a three-version taxonomy of the project (written the way a person's approvals write it: harness API,
 * one line per event), sources imported through the API, assignments proposed by the rules and some confirmed by a
 * person under v2. Approving v3 leaves those confirmations made under an older version.
 */
export async function seedTaxonomyParity(app: LibraryApp): Promise<void> {
  const bibtex = TAXONOMY_SOURCES.map((keywords, index) =>
    `@article{tx-${index + 1},\n  title={Taxonomy parity source ${index + 1}},\n  author={Researcher, Example},\n  year={20${10 + (index % 14)}},\n  doi={10.5555/taxonomy-parity.${index + 1}},\n  keywords={${keywords}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "taxonomy-parity.bib"), bibtex);
  await app.call("library.importFile", { path: "taxonomy-parity.bib", libraryId: "thesis" });

  const person = "human:E. Firvida";
  const dir = app.fixture.projectDir;
  const fatigue = theme("fatigue", "Fatigue models", "Models that predict life or damage under repeated loading.");
  const sn = theme("fatigue.sn", "S–N and stress-life", "Stress-life curves and their use for bonded joints.", { parentId: "fatigue", includes: forms("S-N curve", "stress life") });
  const damage = theme("fatigue.damage", "Damage accumulation", "Rules that add up the damage of cycles of different size.", { parentId: "fatigue", includes: forms("Miner rule", "damage accumulation") });
  const czm = theme("fatigue.czm", "Cohesive zone models", "Cohesive zone laws for fatigue crack growth in the bond line.", { parentId: "fatigue", includes: forms("cohesive zone model") });
  const loading = theme("loading", "Loading and spectra", "How the load history is described and counted.");
  const va = (excludes: string[], includes: string[]) => theme("loading.variable-amplitude", "Variable-amplitude loading", "Fatigue under load histories whose amplitude, mean or order changes during the test or in service.", { parentId: "loading", includes: forms(...includes), excludes: forms(...excludes) });
  const environment = theme("environment", "Environment and ageing", "Moisture, temperature and ageing of the adhesive.", { includes: forms("moisture", "ageing") });
  const validation = theme("validation", "Validation and test methods", "Standards and test methods used to validate a model.", { includes: forms("test method", "standards") });

  const v1 = await proposeVersion(dir, { themes: [fatigue, sn, loading, va([], ["spectrum loading"]), environment, validation], proposedBy: person, ts: "2026-08-12T09:00:00.000Z", note: "Created" });
  await approveVersion(dir, { version: v1.version, approvedBy: person, ts: "2026-08-12T09:00:00.000Z" });
  const v2 = await proposeVersion(dir, { themes: [fatigue, sn, damage, loading, va(["constant amplitude"], ["spectrum loading", "variable amplitude loading", "rainflow counting"]), environment, validation], proposedBy: person, ts: "2026-09-18T09:00:00.000Z", note: "Includes load-sequence effects" });
  await approveVersion(dir, { version: v2.version, approvedBy: person, ts: "2026-09-18T09:00:00.000Z" });

  await app.call("taxonomy.assign.run", {});
  for (const [themeId, count] of [["fatigue.sn", 2], ["fatigue.damage", 2], ["loading.variable-amplitude", 2], ["environment", 2]] as const) {
    const { assignments } = await app.call("taxonomy.theme.assignments", { themeId }) as { assignments: { sourceRef: string }[] };
    for (const assignment of assignments.slice(0, count)) await app.call("taxonomy.assign.confirm", { sourceRef: assignment.sourceRef, themeId });
  }

  const v3 = await proposeVersion(dir, { themes: [fatigue, sn, damage, czm, loading, va(["constant amplitude", "thermal cycling"], ["spectrum loading", "variable amplitude loading", "rainflow counting"]), environment, validation], proposedBy: person, ts: "2026-10-20T09:00:00.000Z", note: "Excludes thermal cycling alone" });
  await approveVersion(dir, { version: v3.version, approvedBy: person, ts: "2026-10-20T09:00:00.000Z" });

  // Under v3 a run re-proposes what its rules still match, and a person confirms some of it: those are current.
  await app.call("taxonomy.assign.run", {});
  for (const themeId of ["fatigue.sn", "fatigue.czm", "environment", "validation"]) {
    const { assignments } = await app.call("taxonomy.theme.assignments", { themeId }) as { assignments: { sourceRef: string; state: string }[] };
    for (const assignment of assignments.filter((a) => a.state === "proposed").slice(0, 2)) await app.call("taxonomy.assign.confirm", { sourceRef: assignment.sourceRef, themeId });
  }
  // The theme of the dock holds one source of each state: one made under v2 (unstable), one proposed, one a person confirmed under v3.
  const { assignments: loadingAssignments } = await app.call("taxonomy.theme.assignments", { themeId: "loading.variable-amplitude" }) as { assignments: { sourceRef: string; state: string }[] };
  const stale = loadingAssignments.find((a) => a.state === "unstable");
  if (stale !== undefined) await app.call("taxonomy.assign.confirm", { sourceRef: stale.sourceRef, themeId: "loading.variable-amplitude" });
  const { rows } = await app.call("library.sources", { includeKeywords: true, limit: 500 }) as { rows: { qualifiedRef: string; keywords?: string[] }[] };
  const alone = rows.find((row) => row.keywords?.includes("finite element method"));
  if (alone !== undefined) await app.call("taxonomy.assign.confirm", { sourceRef: alone.qualifiedRef, themeId: "other" });
}
