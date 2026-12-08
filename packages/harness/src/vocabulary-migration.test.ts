import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { listKeywordAssertions } from "./keyword-assertions.js";
import { listConcepts } from "./vocabulary.js";
import {
  cleanupProjectVocabulary,
  planVocabularyMigration,
  runVocabularyMigration,
  type VocabularyMigrationLibrary,
} from "./vocabulary-migration.js";
import { listVocabularyProposals } from "./vocabulary-proposals.js";
import { readTaxonomy, taxonomyHistory } from "./vocabulary-taxonomy.js";

const TS = "2026-10-28T12:00:00.000Z";
const LATER = "2026-10-30T09:00:00.000Z";
const by = "human:ada";

function dirs(t: { after(fn: () => void): void }) {
  const base = mkdtempSync(join(tmpdir(), "migrate-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const project = join(base, "project");
  mkdirSync(project);
  return { base, project };
}
const lib = (
  base: string,
  id: string,
  forms: string[],
  readOnly = false,
): VocabularyMigrationLibrary => {
  const root = join(base, id);
  mkdirSync(root, { recursive: true });
  return { id, root, readOnly, forms: new Set(forms) };
};
const lines = (path: string, rows: unknown[]) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
};
const bound = (id: string, label: string, forms: string[], ts = TS, who = by) => ({
  type: "concept.bound",
  conceptId: id,
  preferredLabel: label,
  forms,
  approvedBy: who,
  ts,
});
const concepts = (project: string, rows: unknown[]) =>
  lines(layoutPath(project, "vocabulary", "concepts.jsonl"), rows);
const run = (project: string, libraries: VocabularyMigrationLibrary[]) =>
  runVocabularyMigration(project, libraries, { approvedBy: by, ts: LATER });

test("a preferred term goes to the library whose keywords its forms are, with who and when kept", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  const b = lib(base, "b", ["other"]);
  concepts(project, [
    bound("C-0001", "Finite element method", ["fem", "finite element method"], TS, "human:grace"),
  ]);
  const plan = planVocabularyMigration(project, [a, b]);
  assert.equal(plan.libraries.find((l) => l.library === "a")?.concepts, 1);
  assert.equal(existsSync(join(a.root, "vocabulary/concepts.jsonl")), false, "plan writes nothing");
  const report = await run(project, [a, b]);
  assert.equal(report.libraries.find((l) => l.library === "a")?.concepts, 1);
  const [concept] = listConcepts(a.root);
  assert.equal(concept?.preferredLabel, "Finite element method");
  assert.equal(concept?.createdBy, "human:grace");
  assert.equal(concept?.createdTs, TS);
  assert.deepEqual(listConcepts(b.root), []);
  assert.ok(
    existsSync(layoutPath(project, "vocabulary", "concepts.jsonl")),
    "the project file stays",
  );
});

test("a preferred term whose forms span libraries is split, one concept per library", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  const b = lib(base, "b", ["fea", "finite element analysis"]);
  concepts(project, [
    bound("C-0001", "Finite elements", [
      "fea",
      "fem",
      "finite element analysis",
      "finite element method",
    ]),
  ]);
  const plan = planVocabularyMigration(project, [a, b]);
  assert.equal(plan.splits.length, 1);
  assert.deepEqual(
    plan.splits[0]?.parts.map((p) => [p.library, p.forms]),
    [
      ["a", ["fem", "finite element method"]],
      ["b", ["fea", "finite element analysis"]],
    ],
  );
  await run(project, [a, b]);
  assert.deepEqual(listConcepts(a.root)[0]?.forms, ["fem", "finite element method"]);
  assert.deepEqual(listConcepts(b.root)[0]?.forms, ["fea", "finite element analysis"]);
  assert.equal(listConcepts(b.root)[0]?.id, "C-0001");
});

test("a colliding id gets the library's next id; forms in no library are reported, not migrated", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["x1", "x2", "y1", "y2"]);
  lines(join(a.root, "vocabulary/concepts.jsonl"), [bound("C-0001", "Existing", ["y1", "y2"])]);
  concepts(project, [bound("C-0001", "Mine", ["x1", "x2", "ghost"])]);
  const report = await run(project, [a]);
  assert.deepEqual(
    listConcepts(a.root)
      .map((c) => c.id)
      .sort(),
    ["C-0001", "C-0002"],
  );
  assert.deepEqual(listConcepts(a.root).find((c) => c.id === "C-0002")?.forms, ["x1", "x2"]);
  assert.match(report.skipped.map((s) => s.reason).join("|"), /ghost/);
});

test("the taxonomy goes to the destination library; one already there is a conflict and is skipped", async (t) => {
  const { base, project } = dirs(t);
  const ro = lib(base, "ro", ["z"], true);
  const a = lib(base, "a", ["q"]);
  const b = lib(base, "b", ["q"]);
  const theme = { id: "t", label: "T", definition: "d", includes: [], excludes: [] };
  const rows = [
    { type: "taxonomy.version.proposed", version: 1, themes: [theme], proposedBy: by, ts: TS },
    { type: "taxonomy.version.approved", version: 1, approvedBy: "human:grace", ts: TS },
    { type: "taxonomy.confirmed", ref: "a:S1", themeId: "t", version: 1, approvedBy: by, ts: TS },
  ];
  lines(layoutPath(project, "vocabulary", "taxonomy.jsonl"), rows);
  await run(project, [ro, a, b]);
  const state = readTaxonomy(a.root);
  assert.deepEqual(
    state.themes.filter((th) => !th.reserved).map((th) => th.id),
    ["t"],
  );
  assert.equal(state.assignments[0]?.ref, "a:S1");
  assert.equal(existsSync(join(ro.root, "vocabulary/taxonomy.jsonl")), false);
  assert.equal(existsSync(join(b.root, "vocabulary/taxonomy.jsonl")), false);

  const other = dirs(t);
  const c = lib(other.base, "c", ["q"]);
  lines(join(c.root, "vocabulary/taxonomy.jsonl"), rows.slice(0, 2));
  const before = readFileSync(join(c.root, "vocabulary/taxonomy.jsonl"), "utf8");
  lines(layoutPath(other.project, "vocabulary", "taxonomy.jsonl"), rows);
  const report = await run(other.project, [c]);
  assert.equal(readFileSync(join(c.root, "vocabulary/taxonomy.jsonl"), "utf8"), before);
  assert.equal(report.conflicts.filter((x) => x.kind === "taxonomy").length, 1);
});

test("proposals follow their forms and assertions follow their refs", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  const b = lib(base, "b", ["other"]);
  lines(layoutPath(project, "vocabulary", "proposals.jsonl"), [
    {
      type: "proposal.proposed",
      proposalId: "P-0001",
      forms: ["fem", "finite element method"],
      preferredLabel: "FEM",
      origin: "acronym",
      evidence: "e",
      proposedBy: "procedure:x",
      ts: TS,
    },
    { type: "proposal.rejected", proposalId: "P-0001", approvedBy: "human:grace", ts: TS },
  ]);
  lines(join(project, "keywords/assertions.jsonl"), [
    {
      id: "KA-0001",
      origin: "manual",
      label: "Mine",
      form: "mine",
      refs: ["a:S1", "b:S2"],
      by: "human:grace",
      ts: TS,
    },
  ]);
  await run(project, [a, b]);
  const [proposal] = listVocabularyProposals(a.root);
  assert.equal(proposal?.state, "rejected");
  assert.equal(proposal?.decidedBy, "human:grace");
  assert.deepEqual(listKeywordAssertions(a.root)[0]?.refs, ["a:S1"]);
  assert.deepEqual(listKeywordAssertions(b.root)[0]?.refs, ["b:S2"]);
  assert.equal(listKeywordAssertions(a.root)[0]?.by, "human:grace");
});

test("a read-only library is never written; what needs it is reported", async (t) => {
  const { base, project } = dirs(t);
  const ro = lib(base, "ro", ["fem", "finite element method"], true);
  concepts(project, [bound("C-0001", "FEM", ["fem", "finite element method"])]);
  const report = await run(project, [ro]);
  assert.equal(existsSync(join(ro.root, "vocabulary")), false);
  assert.match(report.skipped.map((s) => s.reason).join("|"), /read-only/);
});

test("a second run changes nothing", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  concepts(project, [bound("C-0001", "FEM", ["fem", "finite element method"])]);
  lines(join(project, "keywords/assertions.jsonl"), [
    { id: "KA-0001", origin: "manual", label: "Mine", form: "mine", refs: [], by: by, ts: TS },
  ]);
  await run(project, [a]);
  const snapshot = ["concepts", "assertions", "migrations"].map((n) =>
    readFileSync(join(a.root, `vocabulary/${n}.jsonl`), "utf8"),
  );
  const again = await run(project, [a]);
  assert.deepEqual(
    ["concepts", "assertions", "migrations"].map((n) =>
      readFileSync(join(a.root, `vocabulary/${n}.jsonl`), "utf8"),
    ),
    snapshot,
  );
  assert.equal(
    again.libraries.reduce((n, l) => n + l.concepts + l.assertions, 0),
    0,
  );
  assert.equal(again.alreadyMigrated, 2);
});

test("cleanup refuses while records are unmigrated, then archives the project files", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  concepts(project, [bound("C-0001", "FEM", ["fem", "finite element method", "ghost"])]);
  await assert.rejects(
    () => cleanupProjectVocabulary(project, [a], { ts: LATER }),
    /run the migration/i,
  );
  await run(project, [a]);
  await assert.rejects(
    () => cleanupProjectVocabulary(project, [a], { ts: LATER }),
    /not migrated/i,
  );
  assert.ok(existsSync(layoutPath(project, "vocabulary", "concepts.jsonl")));

  const clean = dirs(t);
  const b = lib(clean.base, "b", ["fem", "finite element method"]);
  concepts(clean.project, [bound("C-0001", "FEM", ["fem", "finite element method"])]);
  await assert.rejects(
    () => cleanupProjectVocabulary(clean.project, [b], { ts: LATER }),
    /run the migration/i,
  );
  await run(clean.project, [b]);
  const done = await cleanupProjectVocabulary(clean.project, [b], { ts: LATER });
  assert.equal(existsSync(layoutPath(clean.project, "vocabulary", "concepts.jsonl")), false);
  assert.equal(done.archived.length, 1);
  assert.ok(existsSync(join(clean.project, done.archived[0] as string)));
});

const themed = (includes: string[], excludes: string[] = []) => [
  {
    type: "taxonomy.version.proposed",
    version: 1,
    themes: [{ id: "t", label: "T", definition: "d", includes, excludes }],
    proposedBy: by,
    ts: TS,
  },
  { type: "taxonomy.version.approved", version: 1, approvedBy: by, ts: TS },
];
const themeOf = (root: string) => readTaxonomy(root).themes.find((t) => t.id === "t");

test("a theme's concept id is rewritten to the id the concept got in the library", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["x1", "x2", "y1", "y2"]);
  lines(join(a.root, "vocabulary/concepts.jsonl"), [bound("C-0001", "Existing", ["y1", "y2"])]);
  concepts(project, [bound("C-0001", "Mine", ["x1", "x2"])]);
  lines(
    layoutPath(project, "vocabulary", "taxonomy.jsonl"),
    themed(["C-0001", "plain"], ["C-0001"]),
  );
  const plan = planVocabularyMigration(project, [a]);
  assert.deepEqual(
    plan.themeReferences.map((r) => [r.theme, r.id, r.action, r.to]),
    [
      ["t", "C-0001", "rewritten", ["C-0002"]],
      ["t", "C-0001", "rewritten", ["C-0002"]],
    ],
  );
  const report = await run(project, [a]);
  assert.equal(report.themeReferences.length, 2);
  assert.deepEqual(themeOf(a.root)?.includes, ["C-0002", "plain"]);
  assert.deepEqual(themeOf(a.root)?.excludes, ["C-0002"]);
});

test("a theme written as change lines is rewritten before and after, and reported once", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["x1", "x2", "y1", "y2"]);
  lines(join(a.root, "vocabulary/concepts.jsonl"), [bound("C-0001", "Existing", ["y1", "y2"])]);
  concepts(project, [bound("C-0001", "Mine", ["x1", "x2"])]);
  const theme = (includes: string[]) => ({
    id: "t",
    label: "T",
    definition: "d",
    includes,
    excludes: [],
  });
  lines(layoutPath(project, "vocabulary", "taxonomy.jsonl"), [
    {
      type: "taxonomy.theme.saved",
      themeId: "t",
      op: "created",
      after: theme(["plain"]),
      by,
      ts: TS,
    },
    {
      type: "taxonomy.theme.saved",
      themeId: "t",
      op: "edited",
      before: theme(["plain"]),
      after: theme(["plain", "C-0001"]),
      by,
      ts: TS,
    },
  ]);
  const report = await run(project, [a]);
  assert.deepEqual(themeOf(a.root)?.includes, ["plain", "C-0002"]);
  assert.deepEqual(
    report.themeReferences.map((r) => [r.theme, r.id, r.action, r.to]),
    [["t", "C-0001", "rewritten", ["C-0002"]]],
  );
  assert.equal(
    taxonomyHistory(readTaxonomy(a.root), "t")[0]?.after?.includes.join(),
    "plain,C-0002",
  );
});

test("a split concept is referenced by its part in the destination library", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["a1", "a2", "c1", "c2"]);
  const b = lib(base, "b", ["b1", "b2"]);
  lines(join(a.root, "vocabulary/concepts.jsonl"), [bound("C-0001", "Existing", ["c1", "c2"])]);
  concepts(project, [bound("C-0001", "Split", ["a1", "a2", "b1", "b2"])]);
  lines(layoutPath(project, "vocabulary", "taxonomy.jsonl"), themed(["C-0001"]));
  const report = await run(project, [a, b]);
  assert.deepEqual(themeOf(a.root)?.includes, ["C-0002"]);
  assert.equal(report.themeReferences[0]?.action, "rewritten");
});

test("a concept that went to another library is replaced by its forms that the destination has", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["f1"]);
  const b = lib(base, "b", ["f1", "f2"]);
  concepts(project, [bound("C-0001", "Elsewhere", ["f1", "f2"])]);
  lines(layoutPath(project, "vocabulary", "taxonomy.jsonl"), themed(["C-0001"]));
  const report = await run(project, [a, b]);
  assert.deepEqual(listConcepts(b.root)[0]?.forms, ["f1", "f2"]);
  assert.deepEqual(themeOf(a.root)?.includes, ["f1"]);
  assert.deepEqual(
    report.themeReferences.map((r) => [r.kind, r.theme, r.id, r.action, r.to]),
    [["theme-reference", "t", "C-0001", "replaced", ["f1"]]],
  );
});

test("a reference nothing in the destination can carry is dropped and reported", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["other"]);
  const b = lib(base, "b", ["f1", "f2"]);
  concepts(project, [bound("C-0001", "Elsewhere", ["f1", "f2"])]);
  lines(layoutPath(project, "vocabulary", "taxonomy.jsonl"), themed(["C-0001", "plain"]));
  const report = await run(project, [a, b]);
  assert.deepEqual(themeOf(a.root)?.includes, ["plain"]);
  assert.deepEqual(
    report.themeReferences.map((r) => [r.id, r.action, r.to]),
    [["C-0001", "dropped", []]],
  );
});

test("cleanup with leftovers only unmigratable: refused with the list, allowed when acknowledged, with a report", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  concepts(project, [bound("C-0001", "FEM", ["fem", "finite element method", "ghost"])]);
  await run(project, [a]);
  await assert.rejects(
    () => cleanupProjectVocabulary(project, [a], { ts: LATER }),
    (error: Error) => /ghost/.test(error.message) && /not migrated/.test(error.message),
  );
  assert.ok(existsSync(layoutPath(project, "vocabulary", "concepts.jsonl")));
  const done = await cleanupProjectVocabulary(project, [a], {
    ts: LATER,
    acknowledgeLeftovers: true,
  });
  assert.equal(existsSync(layoutPath(project, "vocabulary", "concepts.jsonl")), false);
  const report = done.archived.find((f) => f.endsWith("leftovers.txt"));
  assert.ok(report !== undefined);
  assert.match(readFileSync(join(project, report), "utf8"), /ghost/);
  assert.ok(done.archived.some((f) => f.endsWith("concepts.jsonl")));
});

test("acknowledging leftovers never skips records that can still move", async (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  concepts(project, [bound("C-0001", "FEM", ["fem", "finite element method"])]);
  await assert.rejects(
    () => cleanupProjectVocabulary(project, [a], { ts: LATER, acknowledgeLeftovers: true }),
    /run the migration/i,
  );
});

test("every split and issue names its record: a concept by its preferred label, a keyword by its form, the taxonomy by its name", (t) => {
  const { base, project } = dirs(t);
  const a = lib(base, "a", ["fem", "finite element method"]);
  const b = lib(base, "b", ["fea", "finite element analysis"]);
  concepts(project, [
    bound("C-0001", "Finite elements", [
      "fea",
      "fem",
      "finite element analysis",
      "finite element method",
    ]),
    bound("C-0002", "Ghost term", ["ghost"]),
  ]);
  lines(join(a.root, "vocabulary/assertions.jsonl"), [
    { id: "KA-0009", origin: "manual", label: "Held", form: "held", refs: [], by, ts: TS },
  ]);
  lines(join(a.root, "vocabulary/taxonomy.jsonl"), [
    { type: "taxonomy.version.proposed", version: 1, themes: [], proposedBy: by, ts: TS },
  ]);
  lines(layoutPath(project, "vocabulary", "taxonomy.jsonl"), [
    { type: "taxonomy.version.proposed", version: 1, themes: [], proposedBy: by, ts: TS },
  ]);
  lines(join(project, "keywords/assertions.jsonl"), [
    { id: "KA-0001", origin: "manual", label: "Held", form: "held", refs: ["a:S1"], by, ts: TS },
    {
      id: "KA-0002",
      origin: "manual",
      label: "Shared",
      form: "shared",
      refs: ["a:S1", "b:S2"],
      by,
      ts: TS,
    },
  ]);
  const plan = planVocabularyMigration(project, [a, b]);
  const named = (entries: readonly object[]) =>
    entries.map((entry) => [(entry as { id: string }).id, (entry as { label?: unknown }).label]);
  assert.deepEqual(named(plan.splits), [
    ["C-0001", "Finite elements"],
    ["KA-0002", "shared"],
  ]);
  assert.deepEqual(named(plan.conflicts), [
    ["KA-0001", "held"],
    ["taxonomy", "taxonomy"],
  ]);
  assert.deepEqual(named(plan.skipped), [["C-0002", "Ghost term"]]);
});
