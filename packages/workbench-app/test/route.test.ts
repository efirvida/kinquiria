import assert from "node:assert/strict";
import { test } from "node:test";
import { HREF, parseRoute } from "../src/renderer/route.ts";

test("Documents to review has its own hash route under the Library", () => {
  assert.equal(HREF.imports, "#/library/imports");
  assert.equal(parseRoute("#/library/imports"), "imports");
});

test("the existing import route is unchanged by the new documents route", () => {
  assert.equal(parseRoute("#/library/import"), "import");
  assert.equal(HREF.import, "#/library/import");
});

test("an unknown hash still shows the Library table", () => {
  assert.equal(parseRoute("#/library/no-such-view"), "library");
});
