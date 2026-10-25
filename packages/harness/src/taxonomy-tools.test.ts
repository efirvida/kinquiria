import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { approveTaxonomyVersion, proposeTaxonomyVersion, readTaxonomies } from "./index.js";

let workspace: string;
const where = () => ({ workspace, libraryRoot: "research" });
const asked: string[] = [];
const person = (answer: boolean) => ({
  hasUI: true,
  confirm: async (title: string, message: string) => {
    asked.push(`${title}\n${message}`);
    return answer;
  },
});
const themes = [
  {
    id: "meshing",
    label: "Meshing",
    definition: "Generating and adapting meshes.",
    includes: [],
    excludes: [],
  },
];

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "taxonomy-tools-"));
  mkdirSync(join(workspace, "research/library"), { recursive: true });
  asked.length = 0;
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

describe("taxonomy tools", () => {
  it("the agent can propose without a person; the version stays pending", async () => {
    const out = await proposeTaxonomyVersion({
      ...where(),
      taxonomyId: "fem",
      themes,
      origin: { kind: "agent" },
    });
    assert.equal(out.status, "proposed", JSON.stringify(out.problems));
    const read = readTaxonomies({ ...where(), taxonomyId: "fem" });
    assert.equal(read.versions[0]?.status, "pending");
    assert.equal(read.current, undefined);
  });

  it("approving needs a person, shows the themes, and records the approval", async () => {
    const proposed = await proposeTaxonomyVersion({
      ...where(),
      taxonomyId: "fem",
      themes,
      origin: { kind: "agent" },
    });
    await assert.rejects(
      approveTaxonomyVersion(
        { ...where(), taxonomyVersionId: proposed.id as string },
        { ui: { hasUI: false, confirm: async () => true } },
      ),
      /needs a person/,
    );
    const declined = await approveTaxonomyVersion(
      { ...where(), taxonomyVersionId: proposed.id as string },
      { ui: person(false) },
    );
    assert.equal(declined.status, "declined");
    const approved = await approveTaxonomyVersion(
      { ...where(), taxonomyVersionId: proposed.id as string },
      { ui: person(true) },
    );
    assert.equal(approved.status, "approved");
    assert.match(asked.at(-1) ?? "", /Meshing[\s\S]*unclear/);
    assert.equal(readTaxonomies({ ...where(), taxonomyId: "fem" }).current?.version, 1);
  });

  it("refuses a library path outside the workspace", async () => {
    await assert.rejects(
      proposeTaxonomyVersion({
        workspace,
        libraryRoot: "../x",
        taxonomyId: "fem",
        themes,
        origin: { kind: "agent" },
      }),
      /workspace/,
    );
  });
});
