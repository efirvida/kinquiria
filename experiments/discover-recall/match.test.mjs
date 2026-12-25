import assert from "node:assert/strict";
import { test } from "node:test";
import { score } from "./match.mjs";
const studies = [
  { doi: "https://doi.org/10.1/A", title: "The first study of the effects" },
  { openalex: "https://openalex.org/W22" },
  { title: "Résumé of the third long study" },
  { doi: "10.1/never" },
  {},
];
test("a study is found by its DOI, its OpenAlex id or its title, and one without any is unresolvable", () => {
  const r = score(studies, [
    { provider: "a", records: [{ title: "Other work, not included at all" }, { doi: "10.1/a" }, { openalex: "W22" }] },
    { provider: "b", records: [{ doi: "10.1/a" }, { title: "Resume of the third long study." }] },
  ]);
  assert.deepEqual([r.included, r.unresolvable, r.known, r.found, r.distinctRecords], [5, 1, 4, 3, 4]);
  assert.deepEqual(r.onlyBy, { a: 1, b: 1 });
  assert.deepEqual(r.missed.map((s) => s.doi), ["10.1/never"]);
});
test("the rank is the best place of a study in any list", () => {
  const far = Array.from({ length: 30 }, (_, i) => ({ doi: `10.9/${i}` }));
  const r = score(studies, [{ provider: "a", records: [...far, { doi: "10.1/a" }] }]);
  assert.deepEqual(r.within, { 25: 0, 100: 1, 500: 1 });
});
test("a short title never matches: too many works share it", () => {
  assert.equal(score([{ title: "Bees" }], [{ provider: "a", records: [{ title: "Bees" }] }]).found, 0);
});
