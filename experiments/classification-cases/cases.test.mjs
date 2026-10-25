import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { coverage, freeze, splitCases, validateCaseFile, verifyFrozen } from "./cases.mjs";

const example = () => JSON.parse(readFileSync(new URL("./example.cases.json", import.meta.url), "utf8"));

test("the example file is valid and says it is fake", () => {
  const file = example();
  assert.deepEqual(validateCaseFile(file), []);
  assert.match(file.note, /fake/i);
});

test("validation collects every problem: unknown family, answer outside the candidates, missing reference author", () => {
  const file = example();
  file.cases[0].family = "colour";
  file.cases[1].reference.answer = "not-a-candidate";
  delete file.cases[1].reference.author;
  const problems = validateCaseFile(file).map((p) => p.path);
  assert.ok(problems.includes("cases[0].family"));
  assert.ok(problems.includes("cases[1].reference.answer"));
  assert.ok(problems.includes("cases[1].reference.author"));
});

test("a family's candidates must include its abstention routes", () => {
  const file = example();
  file.families.theme.candidates = file.families.theme.candidates.filter((c) => c !== "unclear");
  assert.ok(validateCaseFile(file).some((p) => p.path === "families.theme.candidates"));
});

test("the split is deterministic and never puts one work on both sides", () => {
  const file = example();
  const many = { ...file, cases: Array.from({ length: 40 }, (_, i) => ({ ...file.cases[i % 2], id: `c${i}`, sourceId: `S-${String(i % 13).padStart(4, "0")}` })) };
  const a = splitCases(many, { heldOutPercent: 30 });
  const b = splitCases(many, { heldOutPercent: 30 });
  assert.deepEqual(a, b);
  const side = new Map();
  for (const [name, ids] of Object.entries(a)) for (const id of ids) {
    const source = many.cases.find((c) => c.id === id).sourceId;
    assert.ok(!side.has(source) || side.get(source) === name, `${source} on both sides`);
    side.set(source, name);
  }
  assert.ok(a.heldOut.length > 0 && a.development.length > 0);
});

test("coverage reports missing outcomes, absent-theme cases and title/abstract pairs", () => {
  const report = coverage(example());
  assert.ok(Array.isArray(report.families.theme.missingOutcomes));
  assert.equal(typeof report.absentThemeCases, "number");
  assert.equal(typeof report.titleAbstractPairs, "number");
  assert.equal(typeof report.secondReferenceCount, "number");
});

test("freezing writes a hash; a changed file no longer verifies and refreezing the same version is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "cases-"));
  try {
    const path = join(dir, "set.cases.json");
    writeFileSync(path, JSON.stringify(example(), null, 2));
    const hash = freeze(path);
    assert.match(hash, /^sha256:[0-9a-f]{64}$/);
    assert.equal(verifyFrozen(path), true);
    const changed = example();
    changed.cases[0].disagreement = "edited";
    writeFileSync(path, JSON.stringify(changed, null, 2));
    assert.equal(verifyFrozen(path), false);
    assert.throws(() => freeze(path), /already frozen/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
