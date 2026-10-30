import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  approveTaxonomy,
  bindConcept,
  loadCatalogState,
  proposeTaxonomy,
} from "@kinquiria/library";
import { withHarness } from "./test-support.js";

const TS = "2026-10-28T12:00:00.000Z";
const tree = (root: string) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .sort()
    .map((f) => {
      try {
        return [f, readFileSync(join(root, f), "utf8")];
      } catch {
        return [f, ""];
      }
    });

test("the plan and the run move a library's concept and approved taxonomy into the project, once", () =>
  withHarness(async ({ call, fixture, events }) => {
    const root = fixture.thesisRoot;
    writeFileSync(
      join(fixture.projectDir, "migrate.bib"),
      "@article{m, title={Migration}, doi={10.5555/migrate}, keywords={fem; finite element method; fatigue}}",
    );
    await call("library.importFile", { path: "migrate.bib", libraryId: "thesis" });
    const labels = loadCatalogState(root).state.keywordLabels;
    const id = (text: string) => labels.find((l) => l.label === text)?.id ?? "";
    const actor = { id: "test" };
    const bound = await bindConcept({
      root,
      preferredLabel: "Finite element method",
      labelIds: [id("fem"), id("finite element method")],
      approvedBy: "human:test",
      actor,
      ts: TS,
    });
    assert.ok(bound.accepted, bound.problems.join("; "));
    const proposed = await proposeTaxonomy({
      root,
      taxonomyId: "topics",
      themes: [
        {
          id: "fatigue",
          label: "Fatigue",
          definition: "Cyclic damage.",
          includes: [],
          excludes: [],
        },
      ],
      origin: { kind: "person" },
      actor,
      ts: TS,
    });
    await approveTaxonomy({
      root,
      taxonomyVersionId: proposed.id ?? "",
      approvedBy: "human:grace",
      actor,
      ts: TS,
    });

    const before = tree(root);
    const plan = await call("vocabulary.migration.plan", {});
    assert.ok(plan.concepts.some((c) => c.preferredLabel === "Finite element method"));
    assert.equal(plan.taxonomyVersions.length, 1);
    assert.equal((await call("vocabulary.concepts.list", {})).concepts.length, 0);

    events.length = 0;
    const report = await call("vocabulary.migration.run", {});
    assert.ok(report.conceptsMigrated >= 1);
    assert.equal(report.taxonomyImported, 1);
    assert.ok(events.some((e) => e.event === "vocabulary.changed"));
    const concepts = (await call("vocabulary.concepts.list", {})).concepts;
    assert.deepEqual(concepts.find((c) => c.preferredLabel === "Finite element method")?.forms, [
      "fem",
      "finite element method",
    ]);
    const got = await call("taxonomy.get", {});
    assert.equal(got.current, 1);
    assert.ok(got.themes.some((t) => t.id === "fatigue"));
    assert.deepEqual(tree(root), before);

    events.length = 0;
    const again = await call("vocabulary.migration.run", {});
    assert.equal(again.conceptsMigrated, 0);
    assert.equal(again.taxonomyImported, 0);
    assert.equal(
      events.some((e) => e.event === "vocabulary.changed"),
      false,
    );
  }));
