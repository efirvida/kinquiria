import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { recordRun } from "@kinquiria/harness";
import { validateEvent, validateResult } from "./protocol.js";
import { withHarness } from "./test-support.js";

const prepared = async (raw: (method: string, params: unknown) => Promise<any>) => {
  const response = await raw("project.prepare", {});
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.deepEqual(validateResult("project.prepare", response.result), []);
  return response.result;
};
const entry = (snapshot: any, method: string, params: unknown = {}) => {
  const found = snapshot.records.find(
    (r: any) => r.method === method && JSON.stringify(r.params) === JSON.stringify(params),
  );
  assert.ok(found, `${method} ${JSON.stringify(params)} was prepared`);
  return found.result;
};

test("preparation loads real library pages/details, persisted runs, saved searches and keywords, with honest Comments progress", () =>
  withHarness(async ({ raw, call, fixture, events }) => {
    const run = recordRun(fixture.projectDir, {
      ts: "2026-10-25T00:00:00Z",
      origin: "person",
      queries: [],
    });
    await call("discover.saved.save", { name: "Saved", query: "fatigue", providers: ["openalex"] });
    await call("keywords.project.add", { labels: [{ label: "Fatigue" }] });
    const snapshot = await prepared(raw);
    assert.equal(snapshot.projectPath, fixture.projectDir);
    assert.deepEqual(
      snapshot.stages.map((s: any) => [s.stage, s.status]),
      [
        ["libraries", "loaded"],
        ["saved-search-results", "loaded"],
        ["comments", "unavailable"],
        ["keywords", "loaded"],
      ],
    );
    assert.equal(snapshot.stages[2].reason, "Comments and annotations have no server read API.");
    assert.equal(entry(snapshot, "library.sources", { limit: 100 }).total, 18);
    const detail = entry(snapshot, "library.source", { qualifiedRef: "thesis:S-0001" });
    assert.ok(detail.metadata.title);
    assert.equal(entry(snapshot, "discover.run", { runId: run.id }).run.id, run.id);
    assert.equal(entry(snapshot, "discover.saved.list").saved[0].name, "Saved");
    assert.equal(entry(snapshot, "keywords.project.list").keywords[0].label, "Fatigue");
    assert.ok(
      !snapshot.records.some((r: any) =>
        /search$|saved.run|files.read|notebook.run|fullText$/.test(r.method),
      ),
    );
    const progress = events.filter((e) => e.event === "project.preparing");
    assert.deepEqual(
      progress.map((e: any) => e.data.stage.status),
      ["loading", "loaded", "loading", "loaded", "unavailable", "loading", "loaded"],
    );
    for (const event of progress) assert.deepEqual(validateEvent(event), []);
    assert.deepEqual(
      await call("library.sources", { limit: 100 }),
      entry(snapshot, "library.sources", { limit: 100 }),
    );
    assert.deepEqual(
      validateResult("project.prepare", {
        ...snapshot,
        records: [{ method: "library.sources", params: {}, result: {} }],
      }).length > 0,
      true,
    );
    const rejected = await raw("project.prepare", { path: "/elsewhere" });
    assert.deepEqual(rejected.ok ? rejected : rejected.error, {
      code: "invalid_params",
      message: "params.path: unknown field",
    });
  }));

test("new snapshots reflect mutations and descriptor path saves preserve unknown metadata without research content", () =>
  withHarness(async ({ raw, call, fixture }) => {
    const file = join(fixture.projectDir, "project.yaml");
    writeFileSync(file, readFileSync(file, "utf8") + "custom_key: retained\n");
    mkdirSync(join(fixture.projectDir, "ledger"));
    await call("library.path.save", { resolution: ["thesis"] });
    let yaml = readFileSync(file, "utf8");
    assert.match(yaml, /custom_key: retained/);
    assert.match(yaml, /ledger:/);
    assert.doesNotMatch(yaml, /id: lab-shared/);
    await call("keywords.project.add", { labels: [{ label: "Unique research content" }] });
    const snapshot = await prepared(raw);
    assert.equal(entry(snapshot, "library.sources", { limit: 100 }).total, 12);
    assert.equal(
      entry(snapshot, "keywords.project.list").keywords[0].label,
      "Unique research content",
    );
    yaml = readFileSync(file, "utf8");
    assert.doesNotMatch(yaml, /Unique research content/);
    const broken = "schema: [broken\n";
    writeFileSync(file, broken);
    const rejectedSave = await raw("library.path.save", { resolution: ["thesis", "lab-shared"] });
    assert.deepEqual(rejectedSave, {
      id: rejectedSave.id,
      ok: false,
      error: { code: "internal", message: "internal error" },
    });
    assert.equal(readFileSync(file, "utf8"), broken);
    const failed = await raw("project.prepare", {});
    assert.equal(failed.ok, false);
    assert.equal(readFileSync(file, "utf8"), broken);
  }));
