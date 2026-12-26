import assert from "node:assert/strict";
import { test } from "node:test";
import { contentHash } from "./content-hash.js";

test("a text and its bytes in UTF-8 have the same hash, in the form that records keep", () => {
  assert.equal(
    contentHash(""),
    "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  assert.equal(contentHash("fatiga ñ"), contentHash(Buffer.from("fatiga ñ", "utf8")));
  assert.notEqual(contentHash("a"), contentHash("b"));
});
