import assert from "node:assert/strict";
import { test } from "node:test";
import { locateSection, splitEntries } from "./split.mjs";

const B = (text, page = 1) => ({ kind: "paragraph", text, page });

test("last exact heading wins; page furniture is dropped", () => {
  const blocks = [B("References Methods Fidelity"), B("Body text"), B("References", 2), B("[1] A", 2), B("10", 2), B("[2] B", 3), B("11", 3)];
  const s = locateSection(blocks);
  assert.equal(s.how, "heading");
  assert.deepEqual(s.blocks.map((b) => b.text), ["[1] A", "[2] B"]);
  assert.equal(s.body.length, 2);
});

test("numeric bracket entries merged in one block are split by the 1,2,3 chain", () => {
  const r = splitEntries([B("[1] Volk D 2020 J. Phys. vol 1618 [2] Kallesøe B 2011 Wind Energy 14 209 [3] Stäblein A 2017 [4] Hach O 2018 [5] Rob")]);
  assert.equal(r.style, "numeric-bracket");
  assert.deepEqual(r.entries.map((e) => e.label), [1, 2, 3, 4, 5]);
  assert.match(r.entries[1].text, /^Kalle/);
});

test("numeric dot entries with review line numbers in between", () => {
  const r = splitEntries([B("270 1. Smith, J. (2020). Wind. WES 1, 2-3. 272 2. Lee, K. (2021). Loads. Energies, 17(8), 3450. 275 3. Jonkman, J. (2021). Scaling. WES 6, 1165. 4. Tech report IEA")]);
  assert.equal(r.style, "numeric-dot");
  assert.deepEqual(r.entries.map((e) => e.label), [1, 2, 3, 4]);
});

test("a chain not starting at 1 is not numeric", () => {
  const r = splitEntries([B("4. Zhuang, X. (2024). Impact. Energies. 5. Jonkman, J. (2021). Scaling. WES 6. 6. Tech 7. Other")]);
  assert.equal(r.style, "author-year");
});

test("author-year: hanging lines are merged, glued entries are split", () => {
  const r = splitEntries([
    B("Smith, J., Lee, K., 2019. A long title about wind turbines and their loads. Journal of Wind 12, 1-10."),
    B("doi:10.1/xyz"),
    B("Garcia, M., 2015. Another long title about aeroelastic stability of flexible rotors. Wind Energy 3, 5-9. Brown, T., 2017. A third title long enough to count as an entry here. Journal X 1, 2-3."),
  ]);
  assert.equal(r.style, "author-year");
  assert.equal(r.entries.length, 3);
  assert.match(r.entries[0].text, /doi:10\.1\/xyz$/);
});

test("no section, no entries", () => {
  assert.equal(locateSection([B("just text")]).how, "none");
});
