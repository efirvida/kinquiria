import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  approveTaxonomy,
  currentTaxonomy,
  proposeTaxonomy,
  RESERVED_THEME_IDS,
  taxonomyVersions,
  validateTaxonomyRecord,
} from "./index.js";

const TS = "2026-10-25T12:00:00.000Z";
const ACTOR = { id: "agent:harness" };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "taxonomy-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const theme = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: `Theme ${id}`,
  definition: `Work about ${id}.`,
  includes: [],
  excludes: [],
  ...extra,
});
const propose = (themes: unknown[], extra: Record<string, unknown> = {}) =>
  proposeTaxonomy({
    root,
    taxonomyId: "fem-topics",
    themes: themes as never,
    origin: { kind: "person" },
    actor: ACTOR,
    ts: TS,
    ...extra,
  });

describe("taxonomy", () => {
  it("a proposal is a pending version 1 that always carries the reserved routes", async () => {
    const out = await propose([theme("meshing"), theme("solvers")]);
    assert.equal(out.accepted, true, JSON.stringify(out.problems));
    const [v] = taxonomyVersions(root, "fem-topics");
    assert.equal(v?.version, 1);
    assert.equal(v?.status, "pending");
    for (const id of RESERVED_THEME_IDS)
      assert.ok(
        v?.record.themes.some((t) => t.id === id),
        id,
      );
    assert.equal(
      currentTaxonomy(root, "fem-topics"),
      undefined,
      "nothing is current until a person approves",
    );
  });

  it("reserved routes cannot be defined, redefined or removed by the proposer", async () => {
    const out = await propose([theme("none")]);
    assert.equal(out.accepted, false);
    assert.match(out.problems.join(";"), /reserved/);
  });

  it("rejects duplicate ids, unknown parents, cycles and too deep hierarchies", async () => {
    assert.match((await propose([theme("a"), theme("a")])).problems.join(";"), /duplicate/);
    assert.match((await propose([theme("a", { parentId: "zz" })])).problems.join(";"), /parent/);
    assert.match(
      (await propose([theme("a", { parentId: "b" }), theme("b", { parentId: "a" })])).problems.join(
        ";",
      ),
      /cycle/,
    );
    const chain = Array.from({ length: 8 }, (_, i) =>
      theme(`t${i}`, i ? { parentId: `t${i - 1}` } : {}),
    );
    assert.match((await propose(chain)).problems.join(";"), /depth/);
  });

  it("validation reports every problem, not only the first", async () => {
    const out = await propose([{ id: "Bad Id", label: "", definition: "" }]);
    assert.ok(out.problems.length >= 3, JSON.stringify(out.problems));
  });

  it("a person approves; the approved version becomes current", async () => {
    await propose([theme("meshing")]);
    const [v] = taxonomyVersions(root, "fem-topics");
    const approval = await approveTaxonomy({
      root,
      taxonomyVersionId: v?.record.id as string,
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(approval.accepted, true, JSON.stringify(approval.problems));
    assert.equal(currentTaxonomy(root, "fem-topics")?.version, 1);
    assert.equal(taxonomyVersions(root, "fem-topics")[0]?.status, "approved");
    assert.equal(taxonomyVersions(root, "fem-topics")[0]?.approvedBy, "human:ada");
  });

  it("an approval needs a name, and approving twice is a replay, not a second record", async () => {
    await propose([theme("meshing")]);
    const id = taxonomyVersions(root, "fem-topics")[0]?.record.id as string;
    assert.equal(
      (
        await approveTaxonomy({
          root,
          taxonomyVersionId: id,
          approvedBy: " ",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
    );
    await approveTaxonomy({
      root,
      taxonomyVersionId: id,
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    const again = await approveTaxonomy({
      root,
      taxonomyVersionId: id,
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(again.replay, true);
  });

  it("any change makes a new version; old versions stay readable and current stays approved", async () => {
    await propose([theme("meshing")]);
    const v1 = taxonomyVersions(root, "fem-topics")[0]?.record.id as string;
    await approveTaxonomy({
      root,
      taxonomyVersionId: v1,
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    await propose([theme("meshing", { definition: "Generating and adapting meshes." })]);
    const versions = taxonomyVersions(root, "fem-topics");
    assert.deepEqual(
      versions.map((v) => [v.version, v.status]),
      [
        [1, "approved"],
        [2, "pending"],
      ],
    );
    assert.equal(currentTaxonomy(root, "fem-topics")?.version, 1);
    assert.equal(
      versions[0]?.record.themes.find((t) => t.id === "meshing")?.definition,
      "Work about meshing.",
    );
  });

  it("proposing the same themes as the latest version is a replay, not a new version", async () => {
    await propose([theme("meshing")]);
    const again = await propose([theme("meshing")]);
    assert.equal(again.replay, true);
    assert.equal(taxonomyVersions(root, "fem-topics").length, 1);
  });

  it("an import from a controlled vocabulary records its origin and stays pending", async () => {
    await propose([theme("c-12", { label: "Numerical analysis" })], {
      origin: { kind: "vocabulary", vocabulary: "openalex-topics", vocabularyVersion: "2026-10" },
    });
    const [v] = taxonomyVersions(root, "fem-topics");
    assert.equal(v?.status, "pending");
    assert.equal(v?.record.origin.kind, "vocabulary");
    assert.equal(v?.record.origin.vocabulary, "openalex-topics");
  });

  it("records are readable files and every one validates", async () => {
    await propose([theme("meshing")]);
    const dir = join(root, "library/taxonomies");
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    assert.equal(files.length, 1);
    const record = JSON.parse(readFileSync(join(dir, files[0] as string), "utf8"));
    assert.deepEqual(validateTaxonomyRecord(record), []);
  });
});
