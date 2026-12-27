import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
// @ts-expect-error a plain ES module without declarations
import { launchPlan } from "../scripts/launch-plan.mjs";

test("pnpm ui without a project opens on Welcome and asks the app to load nothing", () => {
  const plan = launchPlan([]);
  assert.equal(plan.kind, "welcome");
  assert.equal(plan.project, undefined);
});

test("a project folder given on the command line is the only way to open one at launch", () => {
  assert.deepEqual(launchPlan(["/work/thesis"]), {
    kind: "project",
    project: resolve("/work/thesis"),
    registry: undefined,
  });
  assert.equal(launchPlan(["--no-build"]).kind, "welcome");
});

test("a registry option alone does not open a project", () => {
  const plan = launchPlan(["--registry", "/tmp/libraries.json"]);
  assert.equal(plan.kind, "welcome");
  assert.equal(plan.registry, "/tmp/libraries.json");
});

test("a project is named by its folder, never by the descriptor inside it", () => {
  assert.equal(launchPlan(["/work/thesis"]).project, resolve("/work/thesis"));
  assert.equal(
    launchPlan(["/work/thesis/.kinquiria/project.yaml"]).project,
    resolve("/work/thesis/.kinquiria/project.yaml"),
  );
});
