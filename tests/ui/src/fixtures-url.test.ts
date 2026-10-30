import assert from "node:assert/strict";
import { test } from "node:test";
import { canonical, dependencies } from "./fixtures.ts";

test("a URL has one spelling whether or not the runtime percent-encodes ^ in a path", () => {
  const spellings = [
    "https://esm.sh/@codemirror/streamparser@^6.0.0?target=es2022",
    "https://esm.sh/@codemirror/streamparser@%5E6.0.0?target=es2022",
  ];
  assert.equal(canonical(spellings[0]!), canonical(spellings[1]!));
});

test("a dependency written with ^ is found by the manifest spelling", () => {
  const found = dependencies(
    'import "https://esm.sh/@codemirror/streamparser@^6.0.0?target=es2022";',
    "https://esm.sh/x.js",
    "application/javascript",
  );
  assert.deepEqual(found, ["https://esm.sh/@codemirror/streamparser@%5E6.0.0?target=es2022"]);
});
