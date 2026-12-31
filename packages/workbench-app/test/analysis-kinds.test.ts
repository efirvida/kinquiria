import assert from "node:assert/strict";
import { test } from "node:test";
import { withKindOf } from "../src/renderer/views/analysis/kinds.ts";

test("a script or a notebook that gets another name goes on being one", () => {
  const cases = [
    ["a/fit.py", "fit-sn", "fit-sn.py"],
    ["a/fit.py", "fit-sn.py", "fit-sn.py"],
    ["a/fit.py", "fit.v2", "fit.v2.py"],
    ["a/fit.py", "fit.ipynb", "fit.py"],
    ["a/Study.ipynb", "study.py", "study.ipynb"],
    ["a/Study.ipynb", "", ""],
  ];
  for (const [path, typed, name] of cases) assert.equal(withKindOf(path ?? "", typed ?? ""), name);
});
