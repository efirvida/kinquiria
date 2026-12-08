import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { listConcepts } from "@kinquiria/harness";
import { importBibliography, withHarness } from "./test-support.js";

const TS = "2026-10-28T12:00:00.000Z";

test("the project's concept moves to its library once, and cleanup waits for a run", () =>
  withHarness(async ({ call, raw, fixture, events }) => {
    writeFileSync(
      join(fixture.projectDir, "migrate.bib"),
      "@article{m, title={Migration}, doi={10.5555/migrate}, keywords={fem; finite element method; fatigue}}",
    );
    await importBibliography(call, "migrate.bib", "thesis");
    mkdirSync(layoutPath(fixture.projectDir, "vocabulary"), { recursive: true });
    writeFileSync(
      layoutPath(fixture.projectDir, "vocabulary", "concepts.jsonl"),
      `${JSON.stringify({
        type: "concept.bound",
        conceptId: "C-0001",
        preferredLabel: "Finite element method",
        forms: ["fem", "finite element method"],
        approvedBy: "human:grace",
        ts: TS,
      })}\n`,
    );

    const plan = await call("vocabulary.migration.plan", {});
    assert.equal(plan.libraries.find((l) => l.library === "thesis")?.concepts, 1);
    assert.deepEqual(listConcepts(fixture.thesisRoot), []);

    const early = await raw("vocabulary.migration.cleanup", {});
    assert.equal("error" in early && early.error.code, "migration_incomplete");

    events.length = 0;
    const report = await call("vocabulary.migration.run", {});
    assert.equal(report.libraries.find((l) => l.library === "thesis")?.concepts, 1);
    assert.ok(events.some((e) => e.event === "vocabulary.changed"));
    assert.equal(listConcepts(fixture.thesisRoot)[0]?.createdBy, "human:grace");

    events.length = 0;
    const again = await call("vocabulary.migration.run", {});
    assert.deepEqual(again.libraries, []);
    assert.equal(again.alreadyMigrated, 1);
    assert.equal(
      events.some((e) => e.event === "vocabulary.changed"),
      false,
    );

    const done = await call("vocabulary.migration.cleanup", {});
    assert.equal(done.archived.length, 1);
    assert.equal(existsSync(layoutPath(fixture.projectDir, "vocabulary", "concepts.jsonl")), false);

    assert.deepEqual(plan.themeReferences, []);
  }));

test("cleanup lists unmigratable leftovers and archives them once acknowledged", () =>
  withHarness(async ({ call, raw, fixture }) => {
    writeFileSync(
      join(fixture.projectDir, "left.bib"),
      "@article{l, title={Left}, doi={10.5555/left}, keywords={aa; bb}}",
    );
    await importBibliography(call, "left.bib", "thesis");
    mkdirSync(layoutPath(fixture.projectDir, "vocabulary"), { recursive: true });
    writeFileSync(
      layoutPath(fixture.projectDir, "vocabulary", "concepts.jsonl"),
      `${JSON.stringify({ type: "concept.bound", conceptId: "C-0001", preferredLabel: "AB", forms: ["aa", "bb", "ghost"], approvedBy: "human:grace", ts: TS })}\n`,
    );
    await call("vocabulary.migration.run", {});
    const refused = await raw("vocabulary.migration.cleanup", {});
    assert.equal("error" in refused && refused.error.code, "migration_incomplete");
    assert.match("error" in refused ? refused.error.message : "", /ghost/);
    const done = await call("vocabulary.migration.cleanup", { acknowledgeLeftovers: true });
    assert.equal(done.leftovers, 1);
    assert.ok(done.archived.some((f) => f.endsWith("leftovers.txt")));
  }));

test("the plan names each record it leaves in the project by its label, through the RPC", () =>
  withHarness(async ({ call, fixture }) => {
    writeFileSync(
      join(fixture.projectDir, "label.bib"),
      "@article{lb, title={Label}, doi={10.5555/label}, keywords={fem; finite element method}}",
    );
    await importBibliography(call, "label.bib", "thesis");
    mkdirSync(layoutPath(fixture.projectDir, "vocabulary"), { recursive: true });
    writeFileSync(
      layoutPath(fixture.projectDir, "vocabulary", "concepts.jsonl"),
      `${JSON.stringify({
        type: "concept.bound",
        conceptId: "C-0001",
        preferredLabel: "Finite element method",
        forms: ["fem", "finite element method", "ghost"],
        approvedBy: "human:grace",
        ts: TS,
      })}\n`,
    );
    const plan = await call("vocabulary.migration.plan", {});
    assert.deepEqual(
      plan.skipped.map((issue) => [issue.id, issue.label]),
      [["C-0001", "Finite element method"]],
    );
  }));
