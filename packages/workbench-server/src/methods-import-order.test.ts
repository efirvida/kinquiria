import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

// `methods.ts` and `methods/project-preparation.ts` once imported each other, so the order a caller
// imported them in decided whether the server started or failed with a temporal-dead-zone error.
const run = (first: string, second: string) =>
  spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--input-type=module",
      "--eval",
      `await import(${JSON.stringify(new URL(first, import.meta.url).href)});
       const m = await import(${JSON.stringify(new URL(second, import.meta.url).href)});
       const methods = m.METHODS ?? m.SERVER_PROJECT_METHODS;
       if (!methods["project.prepare"]) throw new Error("project.prepare is missing");`,
    ],
    { encoding: "utf8", timeout: 20_000 },
  );

test("methods and the project preparation load in either order", () => {
  for (const [first, second] of [
    ["./methods/project-preparation.js", "./methods.js"],
    ["./methods.js", "./methods/project-preparation.js"],
    ["./methods/project.js", "./methods.js"],
  ] as const) {
    const child = run(first, second);
    assert.equal(child.status, 0, `${first} then ${second}: ${child.stderr}`);
  }
});

test("a prepared read is checked against the method table once methods.js has loaded", async () => {
  const { METHODS } = await import("./methods.js");
  const { preparationSnapshot } = await import("./methods/project-preparation.js");
  const { validate } = await import("./schema.js");
  const snapshot = (records: unknown[]) => ({ projectPath: "/p", stages: [], records });
  assert.ok(METHODS["library.libraries"]);
  assert.deepEqual(validate(preparationSnapshot, snapshot([])), []);
  const wrong = snapshot([{ method: "library.libraries", params: {}, result: 42 }]);
  assert.notDeepEqual(validate(preparationSnapshot, wrong), []);
});
