import assert from "node:assert/strict";
import { test } from "node:test";
import { HREF, parseRoute } from "../src/renderer/route.ts";

test("Keywords is a routed Vocabulary destination without changing existing routes", () => {
  assert.equal(HREF.keywords, "#/library/keywords");
  assert.equal(parseRoute("#/library/keywords"), "keywords");
  for (const [route, hash] of Object.entries(HREF)) assert.equal(parseRoute(hash), route);
  assert.equal(parseRoute("#unknown"), "library");
});

test("Review queue has a stable route without changing existing routes", () => {
  assert.equal(HREF["review-queue"], "#/library/review-queue");
  assert.equal(parseRoute("#/library/review-queue"), "review-queue");
  for (const [route, hash] of Object.entries(HREF)) assert.equal(parseRoute(hash), route);
});

test("Taxonomy has a stable route without changing existing routes", () => {
  assert.equal(HREF.taxonomy, "#/library/taxonomy");
  assert.equal(parseRoute("#/library/taxonomy"), "taxonomy");
  for (const [route, hash] of Object.entries(HREF)) assert.equal(parseRoute(hash), route);
});
