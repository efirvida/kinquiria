import assert from "node:assert/strict";
import { test } from "node:test";
import { tabFrom } from "../src/renderer/ui/tab-from.ts";

const said = (...paths: string[]) => Object.fromEntries(tabFrom(paths));

test("a folder is said only of the files with the same name", () => {
  assert.deepEqual(said("main.tex", "data/fit.csv"), {});
  assert.deepEqual(said("main.tex", "data/charts/main.tex", "data/fit.csv"), {
    "data/charts/main.tex": "charts",
  });
});

test("as much of the path as tells one from the other", () => {
  assert.deepEqual(said("a/out/x.csv", "b/out/x.csv", "c/x.csv"), {
    "a/out/x.csv": "a/out",
    "b/out/x.csv": "b/out",
    "c/x.csv": "c",
  });
  assert.deepEqual(said("out/x.csv", "a/out/x.csv"), {
    "out/x.csv": "out",
    "a/out/x.csv": "a/out",
  });
});
