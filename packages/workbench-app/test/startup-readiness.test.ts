import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createProjectLifecycle } from "../src/main/project-lifecycle.ts";
import {
  type Readiness,
  readinessSteps,
  readinessSummary,
} from "../src/renderer/views/startup/readiness.ts";

const nothing: Readiness = {
  provider: { connected: [] },
  pixi: { found: false },
  sandbox: { available: false },
  tex: { found: false },
  model: { name: "multilingual-e5-small", installed: false },
};
const everything: Readiness = {
  provider: { connected: [{ name: "Anthropic", keptIn: "file" }] },
  pixi: { found: true, path: "/home/a/.pixi/bin/pixi", version: "0.52.0" },
  sandbox: { available: true },
  tex: { found: true, tool: "latexmk", version: "Latexmk 4.86", distribution: "TeX Live" },
  model: { name: "multilingual-e5-small", installed: true },
};

test("an empty computer is five lines, none done, and says so in words", () => {
  const steps = readinessSteps(nothing);
  assert.deepEqual(
    steps.map((s) => [s.id, s.done]),
    [
      ["provider", false],
      ["pixi", false],
      ["sandbox", false],
      ["tex", false],
      ["model", false],
    ],
  );
  assert.equal(steps[1]?.title, "Notebook environments: pixi not found");
  assert.equal(steps[3]?.title, "Documents: no LaTeX or Tectonic found");
  assert.equal(steps[4]?.title, "Search model: not installed");
  assert.equal(
    readinessSummary(steps),
    "0 of 3 required steps done. You can open a project at any time.",
  );
});

test("what was found is said: the provider with its key's place, the versions, the model's name", () => {
  const steps = readinessSteps(everything);
  assert.ok(steps.every((s) => s.done));
  assert.equal(steps[0]?.meta, "Anthropic · key kept in an owner-only file");
  assert.equal(steps[1]?.title, "Notebook environments: pixi found");
  assert.equal(steps[1]?.tag, "0.52.0");
  assert.equal(steps[2]?.title, "Sandbox: bubblewrap found");
  assert.equal(steps[3]?.title, "Documents: latexmk found");
  assert.equal(steps[3]?.meta, "TeX Live · Latexmk 4.86");
  assert.equal(steps[4]?.title, "Search model: multilingual-e5-small installed");
  assert.equal(
    readinessSummary(steps),
    "3 of 3 required steps done. You can open a project at any time.",
  );
});

test("a fetch is offered only where something is missing, and every line but the sandbox names its setting", () => {
  assert.deepEqual(
    readinessSteps(nothing)
      .filter((s) => s.action !== undefined)
      .map((s) => s.id),
    ["pixi", "tex", "model"],
  );
  assert.deepEqual(
    readinessSteps(everything).filter((s) => s.action !== undefined),
    [],
  );
  assert.deepEqual(
    readinessSteps(everything)
      .filter((s) => s.setting === undefined)
      .map((s) => s.id),
    ["sandbox"],
  );
});

test("TeX found only as the managed Tectonic says so", () => {
  const steps = readinessSteps({
    ...nothing,
    tex: { found: true, tool: "tectonic", version: "Tectonic 0.15.0", managed: true },
  });
  assert.equal(steps[3]?.title, "Documents: tectonic found");
  assert.equal(steps[3]?.meta, "Tectonic 0.15.0 · managed by the application");
});

test("the host answers startup.readiness with no project open, and is unknown when nothing reads it", async () => {
  const root = mkdtempSync(join(tmpdir(), "kq-readiness-"));
  try {
    const options = {
      history: join(root, "projects.json"),
      registry: join(root, "libraries.json"),
      start: async () => {
        throw new Error("no project is opened by a look");
      },
    };
    const reading = createProjectLifecycle({ ...options, readiness: async () => everything });
    const answered = await reading.handle({ id: "1", method: "startup.readiness", params: {} });
    assert.deepEqual(answered, { id: "1", ok: true, result: everything });
    await reading.close();
    const silent = createProjectLifecycle(options);
    const refused = await silent.handle({ id: "2", method: "startup.readiness", params: {} });
    assert.equal(refused.ok, false);
    await silent.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
