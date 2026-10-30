import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  admitImport,
  approveTaxonomy,
  bindConcept,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  proposeTaxonomy,
} from "@kinquiria/library";
import { listConcepts } from "./vocabulary.js";
import { migrateLibraryVocabulary, planLibraryMigration } from "./vocabulary-migration.js";
import { readTaxonomy } from "./vocabulary-taxonomy.js";

const TS = "2026-10-28T12:00:00.000Z";
const by = "human:ada";

function tempDir(t: { after(fn: () => void): void }, prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A library with keywords, one bound concept (FEM = finite element method), one approved taxonomy. */
async function library(root: string, keywords: string) {
  mkdirSync(root, { recursive: true });
  const ingested = ingestBibtex(
    `@article{a, title = {Meshes}, doi = {10.1000/a}, year = 2015, keywords = {${keywords}}}`,
  );
  const out = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(out.accepted, true);
  const labels = loadCatalogState(root).state.keywordLabels;
  const id = (text: string) => labels.find((l) => l.label === text)?.id ?? "";
  return { id };
}
const files = (root: string) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .sort()
    .map((f) => [
      f,
      (() => {
        try {
          return readFileSync(join(root, f), "utf8");
        } catch {
          return "";
        }
      })(),
    ]);

async function fixture(t: { after(fn: () => void): void }) {
  const workspace = tempDir(t, "migrate-ws-");
  const root = join(tempDir(t, "migrate-lib-"), "thesis");
  const { id } = await library(root, "FEM; finite element method; fatigue; fracture");
  const bound = await bindConcept({
    root,
    preferredLabel: "Finite element method",
    labelIds: [id("FEM"), id("finite element method")],
    approvedBy: by,
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(bound.accepted, true, bound.problems.join("; "));
  const proposed = await proposeTaxonomy({
    root,
    taxonomyId: "topics",
    themes: [
      {
        id: "fatigue",
        label: "Fatigue",
        definition: "Cyclic damage.",
        includes: ["fatigue"],
        excludes: [],
      },
    ],
    origin: { kind: "person" },
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(proposed.accepted, true, proposed.problems.join("; "));
  const approved = await approveTaxonomy({
    root,
    taxonomyVersionId: proposed.id ?? "",
    approvedBy: "human:grace",
    actor: { id: "a" },
    ts: "2026-10-27T08:00:00.000Z",
  });
  assert.equal(approved.accepted, true, approved.problems.join("; "));
  return { workspace, root, id };
}

test("the plan lists what the project lacks and writes nothing", async (t) => {
  const { workspace, root } = await fixture(t);
  const before = files(root);
  const plan = planLibraryMigration(workspace, [root]);
  assert.equal(plan.concepts.length, 1);
  assert.deepEqual(plan.concepts[0]?.forms, ["fem", "finite element method"]);
  assert.equal(plan.taxonomyVersions.length, 1);
  assert.deepEqual(listConcepts(workspace), []);
  assert.deepEqual(files(root), before);
});

test("a run binds the normal forms into a project concept and imports the approved taxonomy, leaving the library as it was", async (t) => {
  const { workspace, root } = await fixture(t);
  const before = files(root);
  const report = await migrateLibraryVocabulary(workspace, [root], "human:migrator", TS);
  assert.equal(report.conceptsMigrated, 1);
  assert.deepEqual(report.conflicts, []);
  assert.equal(report.taxonomyImported, 1);
  const [concept] = listConcepts(workspace);
  assert.equal(concept?.preferredLabel, "Finite element method");
  assert.deepEqual(concept?.forms, ["fem", "finite element method"]);
  assert.equal(concept?.createdBy, "human:migrator");
  const state = readTaxonomy(workspace);
  assert.equal(state.current, 1);
  const version = state.versions[0];
  assert.equal(version?.approvedBy, "human:migrator");
  assert.match(version?.note ?? "", /approved there by human:grace on 2026-10-27T08:00:00.000Z/);
  assert.ok(version?.themes.some((theme) => theme.id === "fatigue"));
  assert.deepEqual(files(root), before);
});

test("running twice changes nothing", async (t) => {
  const { workspace, root } = await fixture(t);
  await migrateLibraryVocabulary(workspace, [root], "human:migrator", TS);
  const snapshot = files(workspace);
  const again = await migrateLibraryVocabulary(
    workspace,
    [root],
    "human:migrator",
    "2026-10-29T00:00:00.000Z",
  );
  assert.equal(again.conceptsMigrated, 0);
  assert.equal(again.taxonomyImported, 0);
  assert.equal(again.conceptsSkipped[0]?.reason, "already in the project vocabulary");
  assert.equal(again.taxonomySkipped[0]?.reason, "already imported into the project");
  assert.deepEqual(files(workspace), snapshot);
  const plan = planLibraryMigration(workspace, [root]);
  assert.deepEqual([plan.concepts, plan.taxonomyVersions], [[], []]);
});

test("a concept whose labels fold to one normal form is skipped and named", async (t) => {
  const workspace = tempDir(t, "migrate-ws-");
  const root = join(tempDir(t, "migrate-lib-"), "thesis");
  const { id } = await library(root, "Finite Element; FE; other");
  const bound = await bindConcept({
    root,
    preferredLabel: "FE",
    labelIds: [id("Finite Element"), id("FE")],
    approvedBy: by,
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(bound.accepted, true, bound.problems.join("; "));
  // The library's label records are history; here one is rewritten only to make two labels fold together.
  const path = join(root, "library/keywords", `${id("FE")}.json`);
  const record = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...record, label: "finite  element" }));
  const report = await migrateLibraryVocabulary(workspace, [root], by, TS);
  assert.equal(report.conceptsMigrated, 0);
  assert.match(report.conceptsSkipped[0]?.reason ?? "", /fewer than two/);
  assert.deepEqual(listConcepts(workspace), []);
});

test("forms that already sit in two project concepts are a conflict and are not merged", async (t) => {
  const { workspace, root } = await fixture(t);
  const { bindForms } = await import("./vocabulary.js");
  await bindForms(workspace, { preferredLabel: "A", forms: ["fem", "x1"], approvedBy: by, ts: TS });
  await bindForms(workspace, {
    preferredLabel: "B",
    forms: ["finite element method", "x2"],
    approvedBy: by,
    ts: TS,
  });
  const report = await migrateLibraryVocabulary(workspace, [root], by, TS);
  assert.equal(report.conceptsMigrated, 0);
  assert.equal(report.conflicts.length, 1);
  assert.equal(report.conflicts[0]?.projectConceptIds.length, 2);
  assert.equal(listConcepts(workspace).length, 2);
});

test("a project that already has a taxonomy keeps it and the library's is reported skipped", async (t) => {
  const { workspace, root } = await fixture(t);
  const { saveTheme } = await import("./vocabulary-taxonomy.js");
  await saveTheme(workspace, {
    theme: { id: "mine", label: "Mine", definition: "Mine.", includes: [], excludes: [] },
    approvedBy: by,
    ts: TS,
  });
  const report = await migrateLibraryVocabulary(workspace, [root], by, TS);
  assert.equal(report.taxonomyImported, 0);
  assert.equal(report.taxonomySkipped[0]?.reason, "the project already has a taxonomy");
  assert.equal(readTaxonomy(workspace).versions.length, 1);
});
