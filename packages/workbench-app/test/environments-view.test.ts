import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { size } from "../src/renderer/views/environments/format.ts";
import { suggestedName } from "../src/renderer/views/notebook/envname.ts";

describe("sizes", () => {
  it("are written as the mockup writes them", () => {
    assert.equal(size(3.4e9), "3.4 GB");
    assert.equal(size(62e6), "62 MB");
    assert.equal(size(412_000), "412 KB");
    assert.equal(size(300), "300 B");
    assert.equal(size(undefined), "—");
  });
});

describe("the name proposed for an environment", () => {
  it("is the project's, as lower-case letters, digits, - and _", () => {
    assert.equal(suggestedName("Blade fatigue study"), "blade-fatigue-study");
    assert.equal(suggestedName("p1"), "p1");
    assert.equal(suggestedName("Ünï cödé!"), "n-c-d");
  });
  it("is `default` when the project has no usable name", () => {
    assert.equal(suggestedName(undefined), "default");
    assert.equal(suggestedName("???"), "default");
    assert.equal(suggestedName("x".repeat(80)).length, 40);
  });
});
