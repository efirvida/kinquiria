// M2 real BibTeX case: import the owner's referencias.bib through the PUBLIC
// ingestion path of @gentle-science/library and score expectations E1-E6.
// Usage: node experiments/m2-bib/run_case.mjs   (from the repo root, dist built)
// Reads private/referencias.bib (read-only); writes work files under
// private/work/ (gitignored) and results.json next to this script.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  admitImport,
  ingest,
  LibraryCatalog,
  loadLibraryState,
  normalizeIdentifier,
  parsePersonName,
} from "../../packages/library/dist/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const BIB = join(HERE, "private", "referencias.bib");
const WORK_ROOT = join(HERE, "private", "work");
const EXPECT = JSON.parse(readFileSync(join(HERE, "expectations.json"), "utf8"));
const STATS = JSON.parse(readFileSync(join(HERE, "independent-stats.json"), "utf8"));
const TS = "2026-01-01T00:00:00Z"; // fixed observation time: results must be deterministic
const ACTOR = { id: "m2-bib-case" };

const wallStart = performance.now();
const text = readFileSync(BIB, "utf8");
const sha = createHash("sha256").update(readFileSync(BIB)).digest("hex");


async function evaluate(label, keep) {
const WORK = join(WORK_ROOT, label);
rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });
// ---- the documented pipeline: ingest -> (normalize/resolve inside) admit -> catalog
async function runImport(importId, policy) {
  const parsed = ingest("bibtex", text, { inputName: "referencias.bib" });
  const admitted = { ...parsed, entries: parsed.entries.filter(keep) };
  const state = loadLibraryState(WORK);
  const problems = [...parsed.problems, ...parsed.entries.flatMap((e) => e.problems), ...state.problems];
  const result = await admitImport({
    ...admitted,
    root: WORK,
    importId,
    state,
    actor: ACTOR,
    ts: TS,
    ...(policy ? { policy } : {}),
  });
  return { parsed, result, problems };
}

function snapshotCounts() {
  const s = LibraryCatalog.open(WORK).state;
  const aliasRecords = s.imports.reduce((n, i) => n + (i.aliases?.length ?? 0), 0);
  const aliasKeys = new Set(s.imports.flatMap((i) => (i.aliases ?? []).map((a) => a.key)));
  return {
    imports: s.imports.length,
    sources: s.sources.length,
    versions: s.versions.length,
    authors: s.authors.length,
    authorships: s.authorships.length,
    keywords: s.keywordLabels.length,
    pending: s.pending.length,
    edges: s.edges.length,
    mentions: s.mentions.length,
    aliasRecords,
    distinctAliasKeys: aliasKeys.size,
  };
}
const diff = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, b[k] - a[k]]));

const t0 = performance.now();
const first = await runImport("IMP-0001");
const catalog = LibraryCatalog.open(WORK);
const importWallMs = performance.now() - t0;
const after1 = snapshotCounts();

const { parsed, result } = first;
const allEntries = parsed.entries; // everything the adapter read
const entries = allEntries.filter(keep); // what was submitted to admission
const posOfKey = new Map(allEntries.map((e) => [e.key, e.position]));
const outcomeAt = new Map(result.entries.map((o) => [o.position, o]));
const importRecord = catalog.state.imports.find((i) => i.id === "IMP-0001");
const resolutionAt = new Map((importRecord?.resolutions ?? []).map((r) => [r.position, r]));
const sourceById = new Map(catalog.state.sources.map((s) => [s.id, s]));
const pendingById = new Map(catalog.state.pending.map((p) => [p.id, p]));
const sorted = (xs) => [...xs].sort();

// ---- E1 accounted
const act = { "admitted-new": 0, reused: 0, pending: 0 };
for (const o of result.entries) act[o.action] += 1;
const reasons = {};
for (const o of result.entries) if (o.action === "pending") reasons[o.reason] = (reasons[o.reason] ?? 0) + 1;
const unaccounted = [];
const pendingWithoutReason = [];
for (const e of entries) {
  const o = outcomeAt.get(e.position);
  const r = resolutionAt.get(e.position);
  const targetOk = r && ((r.sourceId && sourceById.has(r.sourceId)) !== (r.pendingId && pendingById.has(r.pendingId)));
  if (!o || !targetOk) unaccounted.push(e.key ?? `#${e.position}`);
  if (o?.action === "pending" && (!o.reason || !pendingById.get(o.pendingId)?.reason)) pendingWithoutReason.push(e.key);
}
const admitted = act["admitted-new"] + act.reused;
const excluded = allEntries.filter((e) => !keep(e)).map((e) => ({ key: e.key, problems: e.problems }));
const rejected = result.accepted ? 0 : entries.length;
const rejectionReasons = result.accepted ? [] : result.problems;
const E1 = {
  outcome:
    result.accepted && excluded.length === 0 && admitted + act.pending === allEntries.length &&
    unaccounted.length === 0 && pendingWithoutReason.length === 0 ? "pass" : "fail",
  parsedEntries: allEntries.length,
  transactionAccepted: result.accepted,
  admitted,
  admittedNew: act["admitted-new"],
  reusedExisting: act.reused,
  pending: act.pending,
  rejected,
  rejectionReasons,
  excludedByCallerBeforeAdmission: excluded,
  accountedTotal: admitted + act.pending + rejected + excluded.length,
  pendingByReason: Object.fromEntries(Object.entries(reasons).sort()),
  unaccountedKeys: unaccounted,
  pendingWithoutReason,
  note:
    "rejection is per transaction, not per entry: one invalid record rejects every entry of the import, and the reason is a file path (library/sources/S-0001.json), not an input key",
};
if (!result.accepted) {
  const na = { outcome: "not_evaluable", reason: "transaction rejected: nothing was admitted" };
  return { E1, E2: na, E3: na, E4: na, E5: na, after1, accepted: false, problems: result.problems, importWallMs, observations: null, perEntry: {} };
}

// ---- E2 DOI unique among admitted canonical sources
const doiOwners = new Map();
const keyOfSource = new Map();
for (const e of entries) {
  const r = resolutionAt.get(e.position);
  if (r?.sourceId && !keyOfSource.has(r.sourceId)) keyOfSource.set(r.sourceId, e.key);
}
for (const s of catalog.state.sources) {
  for (const a of s.externalIds) {
    if (a.scheme !== "doi") continue;
    const v = normalizeIdentifier("doi", a.value)?.value ?? a.value.trim().toLowerCase();
    doiOwners.set(v, [...(doiOwners.get(v) ?? []), s.id]);
  }
}
const dupDois = [...doiOwners].filter(([, ids]) => ids.length > 1);
const doiEntriesPending = entries.filter(
  (e) => e.fields.doi !== undefined && outcomeAt.get(e.position)?.action === "pending",
).map((e) => e.key);
const E2 = {
  outcome: dupDois.length === 0 ? "pass" : "fail",
  admittedSources: catalog.state.sources.length,
  distinctAdmittedDois: doiOwners.size,
  inputDistinctDois: STATS.distinctDois,
  duplicateDois: dupDois.map(([doi, ids]) => ({ doi, sourceIds: ids, keys: ids.map((i) => keyOfSource.get(i)) })),
  entriesWithDoiNotAdmitted: doiEntriesPending,
};

// ---- E3 no silent merge of same-title pairs
const identityEvents = catalog.state.identityEvents.length;
const pairs = Object.entries(STATS.sharedNormalizedTitleWithoutSharedDoi).map(([titleKey, ks]) => {
  const [a, b] = ks;
  const oa = outcomeAt.get(posOfKey.get(a));
  const ob = outcomeAt.get(posOfKey.get(b));
  const ra = resolutionAt.get(posOfKey.get(a));
  const rb = resolutionAt.get(posOfKey.get(b));
  const sameSource = !!(ra?.sourceId && ra.sourceId === rb?.sourceId);
  const cand = (pend, other) => (pend?.pendingId ? pendingById.get(pend.pendingId)?.candidateIds ?? [] : []).includes(other?.sourceId);
  const fa = allEntries[posOfKey.get(a)].fields;
  const fb = allEntries[posOfKey.get(b)].fields;
  return {
    titleKey,
    a: { key: a, doi: fa.doi ?? null, action: oa?.action, reason: oa?.reason ?? null },
    b: { key: b, doi: fb.doi ?? null, action: ob?.action, reason: ob?.reason ?? null },
    merged: sameSource,
    sharedIdentifiers: sameSource
      ? ["isbn", "url", "arxiv", "doi"].filter((k) => fa[k] !== undefined && fa[k] === fb[k]).map((k) => `${k}:${fa[k]}`)
      : [],
    linkedAsCandidate: cand(rb, ra) || cand(ra, rb),
  };
});
const merged = pairs.filter((p) => p.merged).map((p) => [p.a.key, p.b.key]);
const E3 = {
  outcome: merged.length === 0 ? "pass" : "fail",
  pairs: pairs.length,
  mergedPairs: merged,
  identityDecisionsRecorded: identityEvents,
  pairsLinkedAsPendingCandidate: pairs.filter((p) => p.linkedAsCandidate).length,
  pairsBothAdmittedSeparately: pairs.filter((p) => p.a.action === "admitted-new" && p.b.action === "admitted-new").length,
  pairsDetail: pairs,
  note:
    "pass here means no auto-merge; a pair that is pending/separate without a recorded link to its partner is not 'held as a candidate' (see linkedAsCandidate)",
};

// ---- E4 idempotence: (a) fresh attempt with a new importId, (b) protocol replay of IMP-0001
const second = await runImport("IMP-0002");
const after2 = snapshotCounts();
const reAttempt = diff(after1, after2);
const secondActions = { "admitted-new": 0, reused: 0, pending: 0 };
const secondReasons = {};
for (const o of second.result.entries) {
  secondActions[o.action] += 1;
  if (o.action === "pending") secondReasons[o.reason] = (secondReasons[o.reason] ?? 0) + 1;
}
const pendingOf = (importId) => LibraryCatalog.open(WORK).state.pending.filter((p) => p.importId === importId);
const withCandidates = (ps) => ps.filter((p) => p.candidateIds.length > 0).length;
const firstPendingByKey = new Map(pendingOf("IMP-0001").map((p) => [entries.find((e) => e.position === p.position)?.key, p]));
const pendingChanged = pendingOf("IMP-0002")
  .map((p) => ({ key: entries.find((e) => e.position === p.position)?.key, now: p }))
  .filter(({ key, now }) => {
    const before = firstPendingByKey.get(key);
    return before === undefined || before.reason !== now.reason || before.candidateIds.join() !== now.candidateIds.join();
  })
  .map(({ key, now }) => ({
    key,
    first: { reason: firstPendingByKey.get(key)?.reason, candidates: firstPendingByKey.get(key)?.candidateIds },
    second: { reason: now.reason, candidates: now.candidateIds },
  }));
const replay = await runImport("IMP-0001");
const after3 = snapshotCounts();
const replayDelta = diff(after2, after3);
const E4 = {
  outcome:
    reAttempt.sources === 0 && reAttempt.authorships === 0 && reAttempt.edges === 0 &&
    reAttempt.aliasRecords === 0 && reAttempt.pending === 0 && reAttempt.authors === 0 ? "pass" : "fail",
  freshAttemptNewImportId: {
    accepted: second.result.accepted,
    replay: second.result.replay,
    actions: secondActions,
    pendingByReason: Object.fromEntries(Object.entries(secondReasons).sort()),
    pendingWithCandidates: { firstImport: withCandidates(pendingOf("IMP-0001")), secondImport: withCandidates(pendingOf("IMP-0002")) },
    pendingWhoseReasonOrCandidatesChanged: { count: pendingChanged.length, examples: pendingChanged.slice(0, 5) },
    delta: reAttempt,
  },
  protocolReplaySameImportId: {
    accepted: replay.result.accepted,
    replay: replay.result.replay,
    delta: replayDelta,
  },
  note:
    "aliases are import-scoped by design, so a fresh attempt adds aliasRecords by construction; distinctAliasKeys is the delta that shows whether any citekey is new",
};

// ---- E5 citekeys remain resolvable as import-scoped aliases to exactly one record each
const finalCatalog = LibraryCatalog.open(WORK);
const aliases = finalCatalog.aliases("IMP-0001");
const aliasByKey = new Map();
for (const a of aliases) aliasByKey.set(a.key, [...(aliasByKey.get(a.key) ?? []), a]);
const keysInput = allEntries.map((e) => e.key);
const e5bad = [];
for (const k of keysInput) {
  const as = aliasByKey.get(k) ?? [];
  const res = as.length === 1 ? resolutionAt.get(as[0].position) : undefined;
  const targets = res ? [res.sourceId, res.pendingId].filter(Boolean) : [];
  const exists = targets.length === 1 && (sourceById.has(targets[0]) || pendingById.has(targets[0]));
  if (as.length !== 1 || !exists) e5bad.push({ key: k, aliasRecords: as.length, targets });
}
const resolvesToSource = aliases.filter((a) => resolutionAt.get(a.position)?.sourceId).length;
// does the key lead to the same record for different entries? count targets shared by >1 key
const targetOwners = new Map();
for (const a of aliases) {
  const r = resolutionAt.get(a.position);
  const t = r?.sourceId ?? r?.pendingId;
  targetOwners.set(t, [...(targetOwners.get(t) ?? []), a.key]);
}
const E5 = {
  outcome: e5bad.length === 0 && aliases.length === allEntries.length ? "pass" : "fail",
  aliasesRecorded: aliases.length,
  distinctInputKeys: new Set(keysInput).size,
  resolvingToCanonicalSource: resolvesToSource,
  resolvingToPendingRecord: aliases.length - resolvesToSource,
  keysNotExactlyOne: e5bad,
  recordsSharedByMultipleKeys: [...targetOwners].filter(([, ks]) => ks.length > 1).map(([t, ks]) => ({ target: t, keys: ks })),
  note:
    "resolution is positional: alias {position,key,rawHash} + import.resolutions[position] -> sourceId|pendingId. There is no keyed lookup API (aliases(importId) returns the list only)",
};

// ---- unscored observations
const entriesWithProblems = allEntries.filter((e) => e.problems.length > 0);
const problemExamples = entriesWithProblems.slice(0, 5).map((e) => ({ key: e.key, problems: e.problems }));
const typeCounts = {};
for (const e of allEntries) typeCounts[e.fields.entryType] = (typeCounts[e.fields.entryType] ?? 0) + 1;
const typesMatch = JSON.stringify(Object.entries(typeCounts).sort()) === JSON.stringify(Object.entries(STATS.types).sort());

const hasLatex = (s) => /\\|[{}$]/.test(s ?? "");
const titleLatex = allEntries.filter((e) => hasLatex(e.fields.title));
const authorLatex = allEntries.filter((e) => (e.fields.authors ?? []).some(hasLatex));
const storedTitleOf = (e) => {
  const r = resolutionAt.get(e.position);
  return r?.sourceId ? sourceById.get(r.sourceId)?.title : undefined;
};
const authorNameLookup = new Map();
for (const au of finalCatalog.state.authors) authorNameLookup.set(au.id, au);
const storedAuthorsOf = (e) => {
  const r = resolutionAt.get(e.position);
  if (!r?.versionId) return undefined;
  return finalCatalog.state.authorships
    .filter((h) => h.sourceVersionId === r.versionId)
    .sort((x, y) => x.position - y.position)
    .map((h) => authorNameLookup.get(h.authorId)?.displayName);
};
const latexTitleExamples = titleLatex.filter((e) => storedTitleOf(e) !== undefined).slice(0, 4).map((e) => ({
  key: e.key, declared: e.fields.title, stored: storedTitleOf(e),
}));
const latexAuthorExamples = authorLatex.filter((e) => storedAuthorsOf(e)).slice(0, 4).map((e) => {
  const i = e.fields.authors.findIndex(hasLatex);
  return { key: e.key, declared: e.fields.authors[i], stored: storedAuthorsOf(e)[i] };
});
const rawAccents = {};
for (const e of allEntries) for (const m of (e.fields.title + " " + (e.fields.authors ?? []).join(" ")).matchAll(/\\[`'^"~=.a-zA-Z]+\{?[a-zA-Z]?\}?/g)) rawAccents[m[0]] = (rawAccents[m[0]] ?? 0) + 1;
const nonAscii = allEntries.filter((e) => /[^\x00-\x7f]/.test(e.fields.title + (e.fields.authors ?? []).join(""))).length;

// author-name parsing oddities
const authorOdd = { others: [], bracedOrCorporate: [], multiComma: [], singleToken: [], noCommaGivenFamily: 0, commaFamilyGiven: 0, lowercaseParticle: [], emptyAuthorField: [], initialsOnly: [] };
let totalAuthors = 0;
for (const e of allEntries) {
  if (e.fields.authors === undefined) authorOdd.emptyAuthorField.push(e.key);
  for (const a of e.fields.authors ?? []) {
    totalAuthors += 1;
    const p = parsePersonName(a);
    if (a.trim().toLowerCase() === "others") authorOdd.others.push(e.key);
    if (/^\{.*\}$/.test(a.trim()) || (a.includes("{") && !a.includes("\\"))) authorOdd.bracedOrCorporate.push({ key: e.key, declared: a, family: p.family ?? null, given: p.given ?? null });
    if ((a.match(/,/g) ?? []).length > 1) authorOdd.multiComma.push({ key: e.key, declared: a, family: p.family ?? null, given: p.given ?? null });
    if (p.given === undefined && a.trim().toLowerCase() !== "others") authorOdd.singleToken.push({ key: e.key, declared: a });
    if (a.includes(",")) authorOdd.commaFamilyGiven += 1; else authorOdd.noCommaGivenFamily += 1;
    if (/(^|\s)(van|von|de|der|del|da|di|la|le)\s/.test(a) && !a.includes(",")) authorOdd.lowercaseParticle.push({ key: e.key, declared: a, family: p.family ?? null, given: p.given ?? null });
  }
}
const capList = (xs, n = 5) => ({ count: xs.length, examples: xs.slice(0, n) });

// entry type / work kind mapping
const workKinds = {};
for (const s of catalog.state.sources) workKinds[s.workKind ?? "<none>"] = (workKinds[s.workKind ?? "<none>"] ?? 0) + 1;
const versionKinds = {};
for (const v of catalog.state.versions) versionKinds[v.versionKind] = (versionKinds[v.versionKind] ?? 0) + 1;
const typeToKind = {};
for (const e of allEntries) {
  const r = resolutionAt.get(e.position);
  if (!r?.versionId) continue;
  const v = finalCatalog.state.versions.find((x) => x.id === r.versionId);
  const k = `${e.fields.entryType} -> work:${sourceById.get(r.sourceId)?.workKind} / version:${v?.versionKind}`;
  typeToKind[k] = (typeToKind[k] ?? 0) + 1;
}
const sampleSource = catalog.state.sources[0] ?? {};
const sampleVersion = catalog.state.versions[0] ?? {};
const declaredFieldUse = {};
for (const e of allEntries) for (const f of Object.keys(e.fields)) declaredFieldUse[f] = (declaredFieldUse[f] ?? 0) + 1;

const observations = {
  parse: {
    adapterProblems: parsed.problems,
    entriesWithProblems: entriesWithProblems.length,
    examples: problemExamples,
    entryTypesMatchIndependent: typesMatch,
    entryTypes: Object.fromEntries(Object.entries(typeCounts).sort()),
    keysUnique: new Set(keysInput).size === keysInput.length,
    importProblemsSeenByCaller: first.problems.length,
  },
  latex: {
    entriesWithLatexOrBracesInTitle: titleLatex.length,
    entriesWithLatexOrBracesInAuthor: authorLatex.length,
    entriesWithNonAsciiInTitleOrAuthor: nonAscii,
    commandCounts: Object.fromEntries(Object.entries(rawAccents).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 15)),
    titleExamples: latexTitleExamples,
    authorExamples: latexAuthorExamples,
    note: "adapter and admission keep declared text literally; no LaTeX decoding is applied anywhere (titleKey/personNameKey fold only Unicode diacritics, not LaTeX commands)",
  },
  authorNames: {
    totalDeclaredAuthors: totalAuthors,
    commaFamilyGiven: authorOdd.commaFamilyGiven,
    givenFamilyNoComma: authorOdd.noCommaGivenFamily,
    entriesWithoutAuthorField: capList(authorOdd.emptyAuthorField),
    literalOthersAsAuthor: capList(authorOdd.others),
    bracedOrCorporate: capList(authorOdd.bracedOrCorporate),
    moreThanOneComma: capList(authorOdd.multiComma),
    singleTokenNoGiven: capList(authorOdd.singleToken),
    lowercaseParticleNoComma: capList(authorOdd.lowercaseParticle),
  },
  typeMapping: {
    workKindCounts: workKinds,
    versionKindCounts: versionKinds,
    entryTypeToKinds: Object.fromEntries(Object.entries(typeToKind).sort()),
    sourceRecordFields: Object.keys(sampleSource).sort(),
    versionRecordFields: Object.keys(sampleVersion).sort(),
    declaredFieldUseInInput: Object.fromEntries(Object.entries(declaredFieldUse).sort()),
    note: "entryType, container, volume, pages, publisher and abstract are ingested but have no field on Source/Version records (see sourceRecordFields / versionRecordFields)",
  },
  catalogProblems: finalCatalog.problems,
};

const perEntry = Object.fromEntries(allEntries.map((e) => {
  const o = outcomeAt.get(e.position);
  return [e.key, o === undefined ? "not-submitted" : o.action === "pending" ? `pending:${o.reason}` : `${o.action}:${o.sourceId}`];
}));
return { E1, E2, E3, E4, E5, observations, after1, accepted: true, problems: result.problems, importWallMs, perEntry };
}

// ---- scenario A: the documented path, every entry the adapter read
// ---- scenario B: the same, minus entries the adapter itself flagged (README: "problems -> refuse")
const A = await evaluate("A-all-entries", () => true);
const B = await evaluate("B-without-adapter-flagged", (e) => e.problems.length === 0);

// ---- E6 cost
const E6 = {
  outcome: "pass",
  note: "no budget was frozen; wall time and peak RSS are recorded in observed.cost only (not deterministic)",
};
const ru = process.resourceUsage();
const observedCost = {
  scenarioAImportWallMs: Math.round(A.importWallMs),
  scenarioBImportWallMs: Math.round(B.importWallMs),
  totalWallMs: Math.round(performance.now() - wallStart),
  peakRssMB: Math.round((ru.maxRSS / 1024) * 10) / 10,
  node: process.version,
};

const E5final = B.E5;
const criteria = {
  E1_accounted: { outcome: A.E1.outcome, basis: "scenario A (documented path, all parsed entries)", scenarioA: A.E1, scenarioBWithoutFlaggedEntries: B.E1 },
  E2_doi_unique: { outcome: A.E2.outcome === "not_evaluable" ? B.E2.outcome : A.E2.outcome, basis: "scenario B (A admitted nothing)", scenarioA: A.E2, scenarioB: B.E2 },
  E3_no_silent_merge: { outcome: B.E3.outcome, basis: "scenario B (A admitted nothing)", scenarioA: A.E3, scenarioB: B.E3 },
  E4_idempotent: { outcome: B.E4.outcome, basis: "scenario B (A admitted nothing)", scenarioA: A.E4, scenarioB: B.E4 },
  E5_keys_kept: { outcome: E5final.outcome, basis: "scenario B, keys of all parsed entries", scenarioA: A.E5, scenarioB: B.E5 },
  E6_cost: E6,
};
const results = {
  input: {
    sha256: sha,
    matchesFrozenSha: sha === EXPECT.input.sha256,
    entriesParsedByAdapter: A.E1.parsedEntries,
    entriesInFrozenExpectations: STATS.entries,
    entryCountNote:
      "the adapter reads 283 entries; the independent stats count 282 because their regex is line-anchored and `}@book{Pope_2000,` starts mid-line (line 3142)",
  },
  policy: "default (no admitWithoutIdentifier)",
  summary: Object.fromEntries(Object.entries(criteria).map(([k, v]) => [k, v.outcome])),
  criteria,
  countsAfterFirstImport: { scenarioA: A.after1, scenarioB: B.after1 },
  unscored: B.observations,
  perEntryScenarioB: B.perEntry,
  observed: { cost: observedCost },
};
writeFileSync(join(HERE, "results.json"), `${JSON.stringify(results, null, 2)}\n`);

console.log(`sha256 matches frozen: ${results.input.matchesFrozenSha}; parsed ${A.E1.parsedEntries} entries (frozen ${STATS.entries})`);
console.log(`A: accepted=${A.accepted} problems=${JSON.stringify(A.problems)}`);
console.log("B after first import:", JSON.stringify(B.after1));
for (const [k, v] of Object.entries(results.summary)) console.log(`${k}: ${v}`);
console.log(`cost: A ${observedCost.scenarioAImportWallMs} ms, B ${observedCost.scenarioBImportWallMs} ms, peak RSS ${observedCost.peakRssMB} MB`);
