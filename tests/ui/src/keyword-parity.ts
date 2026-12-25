import { importBibliography } from "./bibliography-seed.ts";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inferKeywordsInLibrary, proposeSameConcept, proposeThemesInLibrary, saveTheme, type ProposeInput, type ThemeSnapshot } from "../../../packages/harness/dist/index.js";
import { normalizeKeyword } from "../../../packages/library/dist/keywords.js";
import type { LibraryApp } from "./library-app.ts";

/** Seed only the Keywords parity app with a deterministic, API-imported dominant group. */
export async function seedKeywordParity(app: LibraryApp): Promise<void> {
  // The counts are the printed fixture of keywords.html: every label is its own set of sources.
  const labels = [
    ["cohesive zone model", 23],
    ["CZM", 9],
    ["cohesive zone modelling", 6],
    ["finite element method", 31],
    ["FEM", 17],
    ["variable amplitude loading", 14],
  ] as const;
  const bibtex = labels.flatMap(([label, count]) => Array.from({ length: count }, (_, index) => {
    const key = `keyword-parity-${label.toLowerCase().replace(/\W+/g, "-")}-${index + 1}`;
    return `@article{${key},\n  title={Keyword parity ${label} ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/${key}},\n  keywords={${label}}\n}`;
  })).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "keyword-parity.bib"), bibtex);
  await importBibliography(app, "keyword-parity.bib", "thesis");
  const czm = await app.call("vocabulary.concept.bind", { forms: ["cohesive zone model", "czm", "cohesive zone modelling"], preferredLabel: "cohesive zone model" }) as { conceptId: string };
  const fem = await app.call("vocabulary.concept.bind", { forms: ["finite element method", "fem"], preferredLabel: "FEM" }) as { conceptId: string };
  // keywords.html: the project selected FEM and the cohesive zone model, and a note cites variable amplitude loading.
  await app.call("keywords.selection.add", { items: [{ libraryId: "thesis", kind: "term", id: fem.conceptId }, { libraryId: "thesis", kind: "term", id: czm.conceptId }] });
  // The Vocabulary links of the side panel count what waits (a proposal) and the themes of the taxonomy.
  await proposeSameConcept(libraryDir(app), { ...procedure, origin: "similarity", forms: ["cohesive zone model", "cohesive zone modelling"], labels: ["cohesive zone model", "cohesive zone modelling"], preferredLabel: "cohesive zone model", sourceCounts: [23, 6], inBoth: 0, evidence: "Keyword parity proposal." });
  await saveTheme(libraryDir(app), { theme: theme("fatigue", "Fatigue models", "Models of fatigue.", { includes: [normalizeKeyword("variable amplitude loading")] }), approvedBy: "human:E. Firvida", ts: TS, note: "Created" });
  await writeFile(join(app.fixture.projectDir, "spectrum-loading-hypotheses.md"), "# Spectrum loading\n\nSee [[kw:thesis/variable amplitude loading]].\n");

  const result = await app.call("library.sources", {
    libraryId: "thesis",
    includeKeywords: true,
    limit: 500,
  }) as { rows: { keywords?: string[] }[] };
  const seeded = result.rows.filter((row) => row.keywords?.includes("finite element method")).length;
  if (seeded < 31) throw new Error(`Expected 31 API-imported keyword sources, found ${seeded}`);
}

/** A library keeps its vocabulary in its own folder (ADR-0038); the harness API writes there, not in the project. */
export const libraryDir = (app: LibraryApp, id = "thesis") => join(app.fixture.projectDir, "libs", id);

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
  await importBibliography(app, "iea-seed.bib", "thesis");
}

const TS = "2026-10-28T10:00:00.000Z";
const decisionModel = { origin: "agent", model: "Sonnet 5.5", proposedBy: "agent:decision-model", ts: TS } as const;
const procedure = { proposedBy: "procedure:keyword-groups", ts: TS } as const;

/**
 * The review queue of keyword-review.html: seven pairs of the mockup, three more behind "Show more", written
 * the way a decision model and the procedures write them (the harness API, one line per proposal).
 * The last two are what importing a vocabulary leaves: subjects that a keyword of the library is another name of.
 */
function reviewQueuePairs(): ProposeInput[] {
  const probes = (first: string, second: string, ...outcomes: ("same_concept" | "different" | "cannot_tell")[]) =>
    [first, second].slice(0, outcomes.length).map((shownFirst, at) => ({ shownFirst, outcome: outcomes[at]! }));
  return [
    { ...decisionModel, forms: ["spectrum loading", "variable amplitude loading"], labels: ["spectrum loading", "variable amplitude loading"], preferredLabel: "variable amplitude loading", sourceCounts: [11, 14], inBoth: 4, evidence: "Agent: both labels describe a load history whose amplitude varies; 4 sources use them interchangeably in the abstract." },
    { proposedBy: "procedure:vocabulary OpenAlex", ts: TS, origin: "vocabulary", vocabulary: { name: "OpenAlex" }, forms: ["wöhler curve", "s n curve"], labels: ["Wöhler curve", "S–N curve"], preferredLabel: "S–N curve", sourceCounts: [6, 19], inBoth: 3, evidence: "OpenAlex lists them as names of one subject" },
    { ...procedure, origin: "normal-form-variant", forms: ["glass fibre", "glass fiber"], labels: ["glass fibre", "glass fiber"], preferredLabel: "glass fibre", sourceCounts: [12, 4], inBoth: 0, evidence: "one word differs by a letter" },
    { ...decisionModel, forms: ["rainflow counting", "rainflow cycle counting"], labels: ["rainflow counting", "rainflow cycle counting"], preferredLabel: "rainflow counting", sourceCounts: [12, 3], inBoth: 2, evidence: "Both labels name the same counting method.", decision: { outcome: "same_concept", packet: "with abstract", probes: probes("rainflow counting", "rainflow cycle counting", "same_concept", "same_concept") } },
    { ...decisionModel, forms: ["debonding", "delamination"], labels: ["debonding", "delamination"], preferredLabel: "delamination", sourceCounts: [5, 22], inBoth: 1, evidence: "Read the titles of the sources that use either label.", decision: { outcome: "same_concept", packet: "titles only", probes: probes("debonding", "delamination", "same_concept", "different") },
      examples: [
        { ref: "thesis:S-0001", title: "Mode-mixity effects on fatigue delamination in bonded laminates", year: 2022 },
        { ref: "thesis:S-0002", title: "Interface debonding in glass-fibre adhesive joints under block loading", year: 2020 },
        { ref: "thesis:S-0003", title: "Delamination growth in scarf repairs of composite laminates", year: 2023 },
      ] },
    { ...decisionModel, forms: ["bond line", "adhesive layer"], labels: ["bond line", "adhesive layer"], preferredLabel: "adhesive layer", sourceCounts: [7, 3], inBoth: 0, evidence: "The titles do not say whether the two labels name one thing.", decision: { outcome: "cannot_tell", packet: "titles only", probes: probes("bond line", "adhesive layer", "cannot_tell", "cannot_tell") } },
    { ...decisionModel, forms: ["fem", "finite element"], labels: ["FEM", "finite elements"], preferredLabel: "finite elements", sourceCounts: [17, 6], inBoth: 5, evidence: "appear together in 5 sources" },
    { ...procedure, origin: "note-tag", forms: ["crack growth", "crack propagation"], labels: ["crack growth", "crack propagation"], preferredLabel: "crack growth", sourceCounts: [30, 21], inBoth: 8, evidence: "tagged together in one note" },
    { ...procedure, origin: "similarity", forms: ["bonded joint", "adhesive bonded joint"], labels: ["bonded joint", "adhesive bonded joint"], preferredLabel: "bonded joint", sourceCounts: [9, 4], inBoth: 0, evidence: "the same words without the first" },
    { ...decisionModel, forms: ["stiffness degradation", "stiffness loss"], labels: ["stiffness degradation", "stiffness loss"], preferredLabel: "stiffness degradation", sourceCounts: [8, 5], inBoth: 1, evidence: "Both labels describe a falling stiffness.", decision: { outcome: "same_concept", packet: "with abstract", probes: probes("stiffness degradation", "stiffness loss", "same_concept", "same_concept") } },
    { proposedBy: "procedure:vocabulary MSC2020", ts: TS, origin: "vocabulary", vocabulary: { name: "MSC2020", code: "74R20", adds: "anelastic fracture and damage" }, forms: ["anelastic fracture and damage", "anelastic damage"], labels: ["Anelastic fracture and damage", "anelastic damage"], preferredLabel: "Anelastic fracture and damage", sourceCounts: [0, 5], evidence: "MSC2020 lists them as names of one subject" },
    { proposedBy: "procedure:vocabulary OpenAlex", ts: TS, origin: "vocabulary", vocabulary: { name: "OpenAlex", adds: "fatigue and fracture mechanics" }, forms: ["fatigue and fracture mechanics", "fatigue life"], labels: ["Fatigue and fracture mechanics", "fatigue life"], preferredLabel: "Fatigue and fracture mechanics", sourceCounts: [0, 38], evidence: "OpenAlex lists them as names of one subject" },
  ];
}

/** Seed the review queue; the dock opens on the unstable pair, as keyword-review.html does. */
export async function seedReviewQueueParity(app: LibraryApp): Promise<void> {
  // A preferred term binds keywords its library has (ADR-0038): the sources that print them come first.
  const printed = ["spectrum loading", "variable amplitude loading", "fem", "finite element method", "finite element", "finite element analysis", "delamination", "interlaminar failure", "fatigue life", "fatigue life prediction", "anelastic damage",
    // The pairs that the spelling suggests stay only while the library prints their words.
    "glass fibre", "glass fiber", "bonded joint", "adhesive bonded joint"];
  const bibtex = printed.map((label, index) =>
    `@article{queue-seed-${index},\n  title={Review queue seed ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/queue-seed.${index + 1}},\n  keywords={${label}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "queue-seed.bib"), bibtex);
  await importBibliography(app, "queue-seed.bib", "thesis");
  await app.call("vocabulary.concept.bind", { forms: ["fem", "finite element method"], preferredLabel: "finite element method" });
  await app.call("vocabulary.concept.bind", { forms: ["finite element", "finite element analysis"], preferredLabel: "finite element analysis" });
  await app.call("vocabulary.concept.bind", { forms: ["delamination", "interlaminar failure"], preferredLabel: "delamination" });
  await app.call("vocabulary.concept.bind", { forms: ["fatigue life", "fatigue life prediction"], preferredLabel: "fatigue life prediction" });
  for (const pair of reviewQueuePairs()) await proposeSameConcept(libraryDir(app), pair);
  await seedPeople(app);
}

/** One author printed with two names in three works, and one coauthor in common, whom the person joined before. */
export async function seedPeople(app: LibraryApp): Promise<void> {
  const signed = ["Okonkwo, C.", "Okonkwo, C.", "Okonkwo, Chidi"];
  const bibtex = signed.map((author, index) =>
    `@article{people-seed-${index},\n  title={People seed ${index + 1}},\n  author={${author} and Haverkamp, Lena},\n  year={2024},\n  doi={10.5555/people-seed.${index + 1}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "people-seed.bib"), bibtex);
  await importBibliography(app, "people-seed.bib", "thesis");
  const { proposals } = (await app.call("library.people.list", {})) as { proposals: { libraryId: string; authorIds: string[]; names: { name: string }[] }[] };
  for (const { libraryId, authorIds, names } of proposals)
    if (names.some(({ name }) => name === "Lena Haverkamp"))
      await app.call("library.people.decide", { libraryId, authorIds, decision: "same-person" });
}

/** keyword-review.html draws two inferred keywords waiting: a model's grounded keyword for each of two sources without keywords. */
export async function seedInferredParity(app: LibraryApp): Promise<void> {
  const entry = (key: string, title: string, author: string, year: number, abstract: string) =>
    `@article{${key},\n  title={${title}},\n  author={${author}},\n  year={${year}},\n  doi={10.5555/${key}},\n  abstract={${abstract}}\n}`;
  await writeFile(join(app.fixture.projectDir, "inferred-seed.bib"), [
    entry("inf-1", "Stiffness degradation of adhesive joints", "Okonkwo, A.", 2019, "We propose a stiffness-degradation model in which the joint compliance grows with every cycle."),
    entry("inf-2", "Block loading of bonded joints", "Haverkamp, B.", 2018, "The order of the load blocks changes the life of the joint."),
  ].join("\n\n"));
  await importBibliography(app, "inferred-seed.bib", "thesis");
  const { rows } = (await app.call("library.sources", { limit: 50 })) as { rows: { title: string; qualifiedRef: string }[] };
  const ref = (title: string) => rows.find((row) => row.title === title)?.qualifiedRef ?? "";
  await inferKeywordsInLibrary({ workspace: app.fixture.projectDir, libraryRoot: libraryDir(app), items: [
    { ref: ref("Stiffness degradation of adhesive joints"), keywords: [{ label: "stiffness degradation", field: "abstract", quote: "We propose a stiffness-degradation model in which the joint compliance grows" }] },
    { ref: ref("Block loading of bonded joints"), keywords: [{ label: "load sequence effects", field: "abstract", quote: "The order of the load blocks changes the life of the joint" }] },
  ] }, { model: "claude-haiku-5-5" });
  await seedThemeProposalsParity(app);
}

/**
 * keyword-review.html draws two theme proposals waiting (the agent's answer to "Ask the agent to propose themes"): the
 * evidence is a quote of a source, so the sources the mockup cites are imported first, with the text the quotes come from.
 */
export async function seedThemeProposalsParity(app: LibraryApp): Promise<void> {
  const cited: [key: string, author: string, year: number, title: string, abstract: string, keywords: string][] = [
    ["okonkwo-2019", "Okonkwo, A.", 2019, "A finite element study of scarf repairs in wind blades", "A finite element model of the scarf joint predicts the peel stress at the taper tip before any test.", "finite element method"],
    ["sato-2021", "Sato, K.", 2021, "Mesh sensitivity of cohesive elements in explicit dynamics", "We compare finite element meshes of increasing density for cohesive elements in explicit dynamics.", "fem"],
    ["ibrahim-2022", "Ibrahim, M.", 2022, "Surrogate-assisted calibration of damage laws in laminates", "A surrogate model replaces repeated FEM runs during the calibration of the damage law.", "fem"],
    ["nakamura-2020", "Nakamura, T.", 2020, "Cohesive laws for adhesive layers under spectrum loading", "The law is implemented in a finite-element code and checked against double cantilever beam tests.", "finite element method; cohesive zone model"],
    ["ledesma-2022", "Ledesma, R.", 2022, "Fatigue of welded details in offshore foundations", "Fatigue damage at the monopile foundation weld is dominated by the wave spectrum in shallow water.", "monopile foundation"],
    ["hartmann-2023", "Hartmann, J.", 2023, "Monopile foundation fatigue under combined wind and wave loading", "Combined loading of a monopile in shallow water.", "monopile foundation"],
  ];
  const bibtex = cited.map(([key, author, year, title, abstract, keywords]) =>
    `@article{${key},\n  title={${title}},\n  author={${author}},\n  year={${year}},\n  doi={10.5555/${key}},\n  abstract={${abstract}},\n  keywords={${keywords}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "theme-proposals-seed.bib"), bibtex);
  await importBibliography(app, "theme-proposals-seed.bib", "thesis");
  const { rows } = (await app.call("library.sources", { limit: 100 })) as { rows: { title: string; qualifiedRef: string }[] };
  const ref = (title: string) => rows.find((row) => row.title === title)?.qualifiedRef ?? "";
  const evidence = (key: string, field: "abstract" | "title") => {
    const row = cited.find(([k]) => k === key)!;
    return { ref: ref(row[3]), field, quote: field === "title" ? row[3] : row[4].replace(/\.$/, "") };
  };
  // The parent the second proposal sits under.
  await saveTheme(libraryDir(app), { theme: theme("offshore-wind-turbines", "Offshore wind turbines", "Turbines on fixed or floating foundations at sea."), approvedBy: "human:E. Firvida", ts: TS, note: "Created" });
  const outcome = await proposeThemesInLibrary({ workspace: app.fixture.projectDir, libraryRoot: libraryDir(app), proposals: [
    { name: "Finite element modelling", parentThemeId: null, definition: "Finite element models of bonded joints and blades: meshing, element formulations and the calibration of the model against a test.", includes: ["finite element method", "fem"], excludes: ["cohesive zone model"], rationale: "Keywords name the same method, but no theme collects them. Cohesive zone models already has its own theme, so it is left out.", evidence: ["okonkwo-2019", "sato-2021", "ibrahim-2022", "nakamura-2020"].map((key) => evidence(key, "abstract")) },
    { name: "Fixed-foundation fatigue", parentThemeId: "offshore-wind-turbines", definition: "Fatigue of turbines on fixed foundations, such as monopiles, under wave and wind loading.", includes: ["monopile foundation"], excludes: [], rationale: "Offshore wind turbines has no child for fixed foundations, and sources use monopile foundation in the abstract.", evidence: [evidence("ledesma-2022", "abstract"), evidence("hartmann-2023", "title")] },
  ] }, { model: "claude-haiku-5-5" });
  if (outcome.recorded.length !== 2) throw new Error(`theme proposals refused: ${JSON.stringify(outcome.rejected)}`);
}

/** One pair waiting in the review queue, for a screen whose side panel shows the Review queue chip (taxonomy.html). */
export async function seedQueuePair(app: LibraryApp): Promise<void> {
  await proposeSameConcept(libraryDir(app), reviewQueuePairs()[0]!);
}

/** What every Library mockup's side panel draws beside Review queue and Taxonomy: a proposal waits and a taxonomy has themes. */
export async function seedPanelCounts(app: LibraryApp): Promise<void> {
  await seedQueuePair(app);
  const person = "human:E. Firvida";
  const ts = "2026-10-30T09:00:00.000Z";
  for (const created of [theme("fatigue", "Fatigue", "Fatigue and loading.", { includes: forms("fatigue life prediction") }), theme("joints", "Joints", "Bonded joints.", { includes: forms("adhesive joint") })])
    await saveTheme(libraryDir(app), { theme: created, approvedBy: person, ts, note: "Created" });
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
  await importBibliography(app, "proposal-seed.bib", "thesis");
}

const theme = (id: string, label: string, definition: string, extra: Partial<ThemeSnapshot> = {}): ThemeSnapshot => ({ id, label, definition, includes: [], excludes: [], ...extra });
const forms = (...labels: string[]) => labels.map(normalizeKeyword);

/** Thirty-five sources whose keywords the rules of the taxonomy below match in different ways. */
const TAXONOMY_SOURCES: readonly string[] = [
  ...Array.from({ length: 6 }, () => "S-N curve, adhesive joint"),
  ...Array.from({ length: 4 }, () => "Miner rule, damage accumulation"),
  ...Array.from({ length: 8 }, () => "variable amplitude loading, rainflow counting"),
  ...Array.from({ length: 3 }, () => "spectrum loading, constant amplitude"),
  ...Array.from({ length: 4 }, () => "cohesive zone model, delamination"),
  ...Array.from({ length: 3 }, () => "moisture, ageing"),
  ...Array.from({ length: 3 }, () => "test method, standards"),
  ...Array.from({ length: 2 }, () => "finite element method"),
];

/**
 * taxonomy.html: a taxonomy of the project with a history of changes (written the way a person's edits write it: harness
 * API, one line per change), sources imported through the API, assignments proposed by the rules and some confirmed by
 * a person.
 */
export async function seedTaxonomyParity(app: LibraryApp): Promise<void> {
  const bibtex = TAXONOMY_SOURCES.map((keywords, index) =>
    `@article{tx-${index + 1},\n  title={Taxonomy parity source ${index + 1}},\n  author={Researcher, Example},\n  year={20${10 + (index % 14)}},\n  doi={10.5555/taxonomy-parity.${index + 1}},\n  keywords={${keywords}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "taxonomy-parity.bib"), bibtex);
  await importBibliography(app, "taxonomy-parity.bib", "thesis");

  const person = "human:E. Firvida";
  const dir = libraryDir(app);
  const fatigue = theme("fatigue", "Fatigue models", "Models that predict life or damage under repeated loading.");
  const sn = theme("fatigue.sn", "S–N and stress-life", "Stress-life curves and their use for bonded joints.", { parentId: "fatigue", includes: forms("S-N curve", "stress life") });
  const damage = theme("fatigue.damage", "Damage accumulation", "Rules that add up the damage of cycles of different size.", { parentId: "fatigue", includes: forms("Miner rule", "damage accumulation") });
  const czm = theme("fatigue.czm", "Cohesive zone models", "Cohesive zone laws for fatigue crack growth in the bond line.", { parentId: "fatigue", includes: forms("cohesive zone model") });
  const loading = theme("loading", "Loading and spectra", "How the load history is described and counted.");
  const va = (excludes: string[], includes: string[], definition = "Fatigue under load histories whose amplitude, mean or order changes during the test or in service.") =>
    theme("loading.variable-amplitude", "Variable-amplitude loading", definition, { parentId: "loading", includes: forms(...includes), excludes: forms(...excludes) });
  const environment = theme("environment", "Environment and ageing", "Moisture, temperature and ageing of the adhesive.", { includes: forms("moisture", "ageing") });
  const validation = theme("validation", "Validation and test methods", "Standards and test methods used to validate a model.", { includes: forms("test method", "standards") });

  // The history of taxonomy.html: seven changes to Variable-amplitude loading, in the order they were made.
  const longDefinition = "Fatigue under load histories whose amplitude, mean or order changes during the test or in service: block, spectrum and random loading, including the effect of load sequence on damage.";
  const loadingIncludes = ["spectrum loading", "variable amplitude loading", "rainflow counting", "load sequence effects"];
  const changes: [string, ThemeSnapshot, string][] = [
    ["2026-08-12", fatigue, "Created"],
    ["2026-08-12", sn, "Created"],
    ["2026-08-12", loading, "Created"],
    ["2026-08-12", va([], ["spectrum loading"], longDefinition), "Created, split from the loading parent"],
    ["2026-08-12", environment, "Created"],
    ["2026-08-12", validation, "Created"],
    ["2026-08-20", va(["constant amplitude"], ["spectrum loading"], longDefinition), "Excludes constant amplitude"],
    ["2026-09-04", va(["constant amplitude"], ["spectrum loading", "variable amplitude loading"], longDefinition), "Parent set to Loading and spectra"],
    ["2026-09-11", va(["constant amplitude"], ["spectrum loading", "variable amplitude loading", "rainflow counting"], longDefinition), "Includes block loading"],
    ["2026-09-18", damage, "Created"],
    ["2026-09-18", va(["constant amplitude"], loadingIncludes, longDefinition), "Includes load-sequence effects"],
    ["2026-10-02", va(["constant amplitude"], loadingIncludes), "Definition shortened"],
    ["2026-10-20", czm, "Created"],
    ["2026-10-20", va(["constant amplitude", "thermal cycling"], loadingIncludes), "Excludes thermal cycling alone"],
  ];
  for (const [day, created, note] of changes) await saveTheme(dir, { theme: created, approvedBy: person, ts: `${day}T09:00:00.000Z`, note });

  // A run proposes what the rules match, and a person confirms some of it.
  await app.call("taxonomy.assign.run", {});
  for (const themeId of ["fatigue.sn", "fatigue.damage", "loading.variable-amplitude", "fatigue.czm", "environment", "validation"]) {
    const { assignments } = await app.call("taxonomy.theme.assignments", { themeId }) as { assignments: { sourceRef: string; state: string }[] };
    for (const assignment of assignments.filter((a) => a.state === "proposed").slice(0, 2)) await app.call("taxonomy.assign.confirm", { sourceRef: assignment.sourceRef, themeId });
  }
  const { rows } = await app.call("library.sources", { includeKeywords: true, limit: 500 }) as { rows: { qualifiedRef: string; keywords?: string[] }[] };
  const alone = rows.find((row) => row.keywords?.includes("finite element method"));
  if (alone !== undefined) await app.call("taxonomy.assign.confirm", { sourceRef: alone.qualifiedRef, themeId: "other" });
}

/** Sources that carry several keywords, so the map has links; "CZM" and "cohesive zone modelling" are variants of one preferred term. */
const MAP_SOURCES: readonly string[] = [
  ...Array.from({ length: 4 }, () => "cohesive zone model, finite element method, adhesive joint"),
  ...Array.from({ length: 2 }, () => "CZM, finite element method, adhesive joint"),
  ...Array.from({ length: 2 }, () => "cohesive zone modelling, fatigue life prediction, adhesive joint"),
  ...Array.from({ length: 3 }, () => "fatigue life prediction, S–N curve"),
  ...Array.from({ length: 2 }, () => "S–N curve, variable amplitude loading"),
];

/** keyword-map.html: sources with several keywords, a preferred term, a four-theme taxonomy and (with `select`) the project's keyword selection. */
export async function seedKeywordMapParity(app: LibraryApp, options: { select: boolean; fixture?: boolean } = { select: false }): Promise<void> {
  if (options.fixture === true) return await seedVocabularyFixture(app, options.select);
  const bibtex = MAP_SOURCES.map((keywords, index) =>
    `@article{km-${index + 1},\n  title={Keyword map source ${index + 1}},\n  author={Researcher, Example},\n  year={20${10 + (index % 14)}},\n  doi={10.5555/keyword-map.${index + 1}},\n  keywords={${keywords}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "keyword-map.bib"), bibtex);
  await importBibliography(app, "keyword-map.bib", "thesis");
  const bound = (await app.call("vocabulary.concept.bind", { forms: ["cohesive zone model", "czm", "cohesive zone modelling"], preferredLabel: "cohesive zone model" })) as { conceptId: string };
  // The project selects the term and four keywords: the map opens on them (ADR-0038).
  if (options.select)
    await app.call("keywords.selection.add", {
      items: [
        { libraryId: "thesis", kind: "term", id: bound.conceptId },
        ...["finite element method", "adhesive joint", "fatigue life prediction", "S–N curve"].map((label) => ({ libraryId: "thesis", kind: "keyword", id: normalizeKeyword(label) })),
      ],
    });
  const person = "human:E. Firvida";
  const ts = "2026-10-30T09:00:00.000Z";
  for (const created of [
    theme("joints", "Joints", "Bonded joints and their materials.", { includes: forms("adhesive joint") }),
    theme("fatigue", "Fatigue", "Fatigue and loading.", { includes: forms("fatigue life prediction", "S–N curve", "variable amplitude loading") }),
    theme("modelling", "Modelling", "Numerical modelling.", { includes: forms("cohesive zone model", "finite element method") }),
    theme("testing", "Testing", "Testing and measurement.", { includes: forms("DCB test") }),
    theme("czm", "Cohesive zone models", "Cohesive laws for adhesive layers.", { parentId: "modelling", includes: forms("cohesive zone model") }),
  ])
    await saveTheme(libraryDir(app), { theme: created, approvedBy: person, ts, note: "Created" });
}

/** vocabulary-fixture.js: documents per origin (extracted, inferred) and the labels as printed, one source per keyword occurrence. */
const FIXTURE_KEYWORDS: readonly [form: string, extracted: number, inferred: number, printed: readonly string[]][] = [
  ["finite element method", 28, 3, ["finite element method", "Finite Element Method", "finite-element method"]],
  ["fem", 17, 0, ["FEM", "fem"]],
  ["metodo de elementos finitos", 4, 0, ["método de elementos finitos"]],
  ["cohesive zone model", 21, 2, ["cohesive zone model", "Cohesive Zone Model"]],
  ["czm", 9, 0, ["CZM"]],
  ["cohesive zone modelling", 5, 1, ["cohesive-zone modelling", "Cohesive zone modelling"]],
  ["s-n curve", 19, 0, ["S–N curve", "S-N curve"]],
  ["variable amplitude loading", 12, 2, ["variable amplitude loading", "Variable-amplitude loading"]],
  ["spectrum loading", 9, 2, ["spectrum loading", "Spectrum loading"]],
  ["stiffness degradation", 3, 5, ["stiffness degradation"]],
  ["bond line thickness", 7, 0, ["bond line thickness", "Bond-line thickness"]],
  ["wohler curve", 5, 1, ["Wohler curve"]],
  ["damage accumulation", 0, 4, []],
  ["rainflow counting", 9, 0, ["rainflow counting", "Rainflow counting"]],
  ["rainflow cycle counting", 5, 1, ["rainflow cycle counting"]],
  ["load sequence effects", 1, 2, ["load sequence effects", "Load-sequence effects"]],
  ["constant amplitude", 8, 1, ["constant amplitude", "Constant amplitude"]],
  ["thermal cycling", 4, 0, ["thermal cycling"]],
  ["wind turbine", 13, 1, ["wind turbine", "Wind turbine"]],
  ["iea 15mw wind turbine", 6, 0, ["IEA 15MW wind turbine"]],
  ["monopile foundation", 4, 0, ["monopile foundation", "Monopile foundations"]],
  ["floating platform", 3, 1, ["floating platform", "Floating platform"]],
  ["mooring line fatigue", 3, 0, ["mooring line fatigue"]],
  ["nrel phase vi", 4, 0, ["NREL Phase VI", "NREL Phase-VI"]],
];

/** [name, parent, includes (fixture normal forms), created on] of VocabularyFixture.themes, parents first. */
export const FIXTURE_THEMES: readonly [string, string | null, readonly string[], string][] = [
  ["Fatigue models", null, ["s-n curve", "wohler curve"], "2026-08-20"],
  ["S–N and stress-life", "Fatigue models", ["s-n curve", "constant amplitude"], "2026-08-20"],
  ["Damage accumulation", "Fatigue models", ["damage accumulation", "stiffness degradation"], "2026-08-20"],
  ["Cohesive zone models", "Fatigue models", ["cohesive zone model"], "2026-09-12"],
  ["Loading and spectra", null, ["spectrum loading"], "2026-09-18"],
  ["Variable-amplitude loading", "Loading and spectra", ["variable amplitude loading", "spectrum loading", "rainflow counting", "load sequence effects"], "2026-10-02"],
  ["Environment and ageing", null, ["bond line thickness"], "2026-09-22"],
  ["Validation and test methods", null, ["fem"], "2026-09-25"],
  ["Wind turbines", null, ["wind turbine", "iea 15mw wind turbine", "nrel phase vi"], "2026-10-19"],
  ["Offshore wind turbines", "Wind turbines", ["monopile foundation", "floating platform"], "2026-10-27"],
  ["Floating wind turbines", "Offshore wind turbines", ["mooring line fatigue"], "2026-10-28"],
];

/** [a, b, sources in common] of vocabulary-map.js LINKS (declared, at least 3) between the keywords its PROJECT holds. */
const MAP_LINKS: readonly [string, string, number][] = [
  ["cohesive zone model", "FEM", 14], ["cohesive zone model", "adhesive joint", 12], ["cohesive zone model", "fatigue life prediction", 11],
  ["cohesive zone model", "mixed-mode delamination", 9], ["cohesive zone model", "traction–separation law", 8], ["cohesive zone model", "crack growth rate", 6],
  ["cohesive zone model", "damage mechanics", 6], ["cohesive zone model", "single-lap joint", 5],
  ["adhesive joint", "fatigue life prediction", 13], ["adhesive joint", "single-lap joint", 12], ["adhesive joint", "FEM", 6],
  ["fatigue life prediction", "damage accumulation", 9], ["fatigue life prediction", "S–N curve", 9], ["fatigue life prediction", "single-lap joint", 5],
  ["FEM", "damage mechanics", 5], ["FEM", "traction–separation law", 4], ["FEM", "single-lap joint", 4],
  ["variable amplitude loading", "damage accumulation", 6], ["variable amplitude loading", "crack growth rate", 6],
  ["damage accumulation", "damage mechanics", 5], ["mixed-mode delamination", "traction–separation law", 4], ["damage mechanics", "traction–separation law", 4],
  ["monopile foundation", "wind turbine", 3], ["floating platform", "monopile foundation", 3], ["mooring line fatigue", "fatigue life prediction", 3],
  ["wind turbine", "IEA 15MW wind turbine", 4], ["IEA 15MW wind turbine", "NREL Phase VI", 3], ["wind turbine", "FEM", 3], ["wind turbine", "fatigue life prediction", 3],
];

/** The keywords vocabulary-map.js PROJECT holds, as the library writes them. */
const MAP_PROJECT: readonly string[] = [
  "variable amplitude loading", "damage accumulation", "fatigue life prediction", "adhesive joint", "traction–separation law", "mixed-mode delamination",
  "crack growth rate", "single-lap joint", "damage mechanics", "wind turbine", "IEA 15MW wind turbine", "NREL Phase VI", "monopile foundation", "floating platform", "mooring line fatigue",
];

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * The library of vocabulary-fixture.js: every keyword with its documents per origin and its labels as printed, the three
 * preferred terms, the eleven themes, and (with `select`) the project's selection (FEM, cohesive zone model, S–N curve).
 * Printed labels that the library's normal form keeps apart (Wöhler/Wohler, "15 MW"/"15MW") are printed one way, so each keyword stays one row.
 * Not reproduced: the manual keyword "scarf repair" (a manual keyword has no documents, the fixture gives it three), the
 * three theme proposals of the agent, and the themes' change history beyond their creation.
 */
export async function seedVocabularyFixture(app: LibraryApp, select: boolean): Promise<void> {
  // vocabulary-map.js draws its own co-occurrence graph (LINKS of at least 3 sources among the project's keywords):
  // one source carries exactly the two keywords of a link, once per source in common, so no other pair reaches 3.
  const printedOf = new Map<string, string>(FIXTURE_KEYWORDS.map(([form, , , printed]) => [form, printed[0] ?? form]));
  const used = new Map<string, number>();
  const entry = (key: string, title: string, extra: string) => `@article{${key},\n  title={${title}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/${key}},\n${extra}\n}`;
  const blocks: string[] = [];
  for (const [a, b, shared] of MAP_LINKS)
    for (let at = 0; at < shared; at += 1) {
      for (const name of [a, b]) used.set(name, (used.get(name) ?? 0) + 1);
      blocks.push(entry(`vl-${blocks.length + 1}`, `Vocabulary fixture linked source ${blocks.length + 1}`, `  keywords={${[a, b].join("; ")}}`));
    }
  // The rest of each keyword's documents carry it alone, printed as the fixture prints it.
  const alone = FIXTURE_KEYWORDS.flatMap(([form, extracted, , printed]) => {
    const taken = [...used].filter(([name]) => normalizeKeyword(name) === form).reduce((total, [, n]) => total + n, 0);
    return Array.from({ length: Math.max(0, extracted - taken) }, (_, at) => printed[at % printed.length] ?? printedOf.get(form) ?? form);
  });
  alone.forEach((label, at) => blocks.push(entry(`vf-${at + 1}`, `Vocabulary fixture source ${at + 1}`, `  keywords={${label}}`)));
  // A source without keywords whose abstract says one: the agent's inferred keyword (a grounded quote), accepted by a person.
  const inferred: { key: string; form: string; quote: string }[] = [];
  for (const [form, , count] of FIXTURE_KEYWORDS)
    for (let at = 0; at < count; at += 1) {
      const quote = `The study concerns ${form} in bonded joints`;
      const key = `vi-${inferred.length + 1}`;
      inferred.push({ key, form, quote });
      blocks.push(entry(key, `Vocabulary fixture inferred source ${inferred.length}`, `  abstract={${quote}.}`));
    }
  await writeFile(join(app.fixture.projectDir, "vocabulary-fixture.bib"), blocks.join("\n\n"));
  await importBibliography(app, "vocabulary-fixture.bib", "thesis");

  const { rows } = (await app.call("library.sources", { libraryId: "thesis", limit: 500 })) as { rows: { title: string; qualifiedRef: string }[] };
  const ref = (title: string) => rows.find((row) => row.title === title)?.qualifiedRef ?? "";
  if (inferred.length > 0) {
    const items = inferred.map((item, at) => ({ ref: ref(`Vocabulary fixture inferred source ${at + 1}`), keywords: [{ label: item.form, field: "abstract", quote: item.quote }] }));
    for (let from = 0; from < items.length; from += 20)
      await inferKeywordsInLibrary({ workspace: app.fixture.projectDir, libraryRoot: libraryDir(app), items: items.slice(from, from + 20) }, { model: "claude-haiku-5-5" });
    for (const form of new Set(inferred.map((item) => item.form))) await app.call("keywords.infer.decide", { normalForm: normalizeKeyword(form), decision: "accept" });
  }

  const bind = async (preferredLabel: string, forms: string[]) => (await app.call("vocabulary.concept.bind", { forms, preferredLabel })) as { conceptId: string };
  const fem = await bind("FEM", ["finite element method", "fem", "método de elementos finitos"]);
  const czm = await bind("cohesive zone model", ["cohesive zone model", "czm", "cohesive zone modelling"]);
  await bind("rainflow counting", ["rainflow counting", "rainflow cycle counting"]);
  // The pair the fixture says waits in the review queue.
  await proposeSameConcept(libraryDir(app), { ...procedure, origin: "similarity", forms: ["wohler curve", "s n curve"], labels: ["Wöhler curve", "S–N curve"], preferredLabel: "S–N curve", sourceCounts: [6, 19], inBoth: 0, evidence: "Vocabulary fixture proposal." });

  if (select)
    await app.call("keywords.selection.add", { items: [
      { libraryId: "thesis", kind: "term", id: fem.conceptId },
      { libraryId: "thesis", kind: "term", id: czm.conceptId },
      { libraryId: "thesis", kind: "keyword", id: normalizeKeyword("s-n curve") },
      ...MAP_PROJECT.map((label) => ({ libraryId: "thesis", kind: "keyword", id: normalizeKeyword(label) })),
    ] });

  const person = "human:E. Firvida";
  for (const [name, parent, includes, day] of FIXTURE_THEMES)
    await saveTheme(libraryDir(app), { theme: theme(slug(name), name, `${name}.`, { ...(parent === null ? {} : { parentId: slug(parent) }), includes: includes.map(normalizeKeyword) }), approvedBy: person, ts: `${day}T09:00:00.000Z`, note: "Created" });
  await writeFile(join(app.fixture.projectDir, "spectrum-loading-hypotheses.md"), "# Spectrum loading\n\nSee [[kw:thesis/variable amplitude loading]].\n");
}
