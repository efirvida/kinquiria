/** Open problems (ADR-0017): what enters the record, what waits for a person, and what is never stored. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { type CheckOutcome, type CheckRecord, PDF_FRAGMENT_SPEC } from "@kinquiria/core";
import type { CheckableLink } from "./claim-writes.js";
import { ClaimBook } from "./claims.js";
import { FileLedger, sha256Hex } from "./engine.js";
import {
  addProblemLinks,
  discardProposal,
  discardSame,
  keepProposal,
  type LinkToRead,
  mergeProblems,
  type NewProblemLink,
  nextProblemId,
  type ProblemRelation,
  problemIds,
  proposeProblem,
  proposeSameProblem,
  readProblems,
  reviseProblem,
  splitProblem,
  withdrawProblem,
  writeProblem,
} from "./problems.js";
import { admitReference } from "./reference-fixture.js";

let root: string;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "problems-"));
  await admitReference(root, "Okonkwo 2019");
  await admitReference(root, "Duarte 2023", undefined, "S-0002");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const by = { actor: "ana", now: new Date("2026-12-25T10:00:00Z") };
const agent = { ...by, actor: "agent:scout" };
const words = { text: "How thickness changes the life", scope: "Single-lap joints" };
const says = (relation: ProblemRelation, id: string, page = 1): NewProblemLink => ({
  relation,
  target: { kind: "source", id },
  locator: {
    assetId: `sha256:${"a".repeat(64)}`,
    selectors: [
      { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: `page=${page}` },
      { type: "TextQuoteSelector", exact: `words of page ${page}` },
    ],
  },
});
let checks = 0;
const look =
  (outcome: CheckOutcome = "pass") =>
  async ({ subject, inputs }: CheckableLink): Promise<CheckRecord> => ({
    id: `K-${++checks}`,
    dimension: "locator-validity",
    subject,
    inputs,
    procedure: { id: "test", version: "1" },
    performedBy: { id: "test", exposure: "mechanical" },
    outcome,
    reason: "the words are not on that page",
    limitations: [],
  });
const drift = async () => (await new FileLedger(root).check()).drift;
const only = async () => {
  const [problem, ...others] = await readProblems(root);
  assert.equal(others.length, 0);
  assert.ok(problem);
  return problem;
};

it("a person's problem enters the record with the passage that states it, and no status", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  const problem = await only();
  assert.deepEqual(
    {
      ...problem,
      links: problem.links.map(({ relation, found, proposed }) => [relation, found, proposed]),
    },
    {
      id: "P-001",
      ...words,
      proposed: false,
      links: [["poses", "pass", false]],
      merged: [],
      same: [],
    },
  );
  const stored = JSON.parse(readFileSync(join(root, "problems/P-001.json"), "utf8"));
  assert.deepEqual(Object.keys(stored).sort(), ["id", "kind", "schemaVersion", "scope", "text"]);
  assert.deepEqual(await drift(), []);
  // A problem is no claim: the list of claims does not have it.
  assert.deepEqual((await (await ClaimBook.open(root))?.claims())?.rows, []);
});

it("refuses a problem without its scope, without a work that states it, or with words that were not found", async () => {
  const write = (own: typeof words, links: NewProblemLink[], outcome: CheckOutcome = "pass") =>
    writeProblem(root, "P-001", own, links, look(outcome), by);
  await assert.rejects(write({ ...words, scope: " " }, [says("poses", "S-0001")]), /applies to/);
  await assert.rejects(write(words, [says("resolves", "S-0001")]), /says it is not known/);
  await assert.rejects(write(words, [says("poses", "S-0001")], "fail"), /not on that page/);
  await assert.rejects(write(words, [says("poses", "S-0009")]), /no reference S-0009/);
  await assert.rejects(
    write(words, [says("poses", "S-0001"), says("poses", "S-0001")]),
    /already in P-001/,
  );
  assert.deepEqual(await readProblems(root), []);
});

it("later works are added beside each other, and the same passage only once", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  await addProblemLinks(
    root,
    "P-001",
    [says("resolves", "S-0002", 3), says("disputes", "S-0001", 4)],
    look(),
    by,
  );
  assert.deepEqual((await only()).links.map(({ relation }) => relation).sort(), [
    "disputes",
    "poses",
    "resolves",
  ]);
  await assert.rejects(
    addProblemLinks(root, "P-001", [says("resolves", "S-0002", 3)], look(), by),
    /already in P-001/,
  );
  await assert.rejects(addProblemLinks(root, "P-009", [], look(), by), /No problem P-009/);
});

it("what the agent proposes waits outside the record until a person keeps it", async () => {
  await proposeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), agent);
  assert.equal((await only()).proposed, true);
  assert.equal(existsSync(join(root, "problems/P-001.json")), false);
  await reviseProblem(root, "P-001", { ...words, scope: "Scarf joints" }, by);
  await keepProposal(root, "P-001", undefined, by);
  const kept = await only();
  assert.equal(kept.proposed, false);
  assert.equal(kept.scope, "Scarf joints");
  assert.deepEqual(readdirSync(join(root, "problems/proposed")), []);
  assert.deepEqual(await drift(), []);
});

it("a waiting proposal is no damage of the record, and a quotation that is not there is never proposed", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  const other = { ...words, scope: "Scarf joints" };
  await proposeProblem(root, "P-002", other, [says("poses", "S-0002")], look(), agent);
  assert.deepEqual(await drift(), []);
  await assert.rejects(
    proposeProblem(
      root,
      "P-003",
      { ...words, scope: "Butt joints" },
      [says("poses", "S-0002")],
      look("fail"),
      agent,
    ),
    /not found in its source/,
  );
  assert.deepEqual([...(await problemIds(root))].sort(), ["P-001", "P-002"]);
});

it("the same problem is not proposed twice, whether the first one is kept or waits", async () => {
  const again = (scope: string) =>
    proposeProblem(
      root,
      "P-003",
      { text: ` ${words.text.toUpperCase()}`, scope },
      [says("poses", "S-0002")],
      look(),
      agent,
    );
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  await proposeProblem(
    root,
    "P-002",
    { ...words, scope: "Scarf joints" },
    [says("poses", "S-0002")],
    look(),
    agent,
  );
  await assert.rejects(again(words.scope), /already in the project as P-001/);
  await assert.rejects(again("scarf  joints"), /already in the project as P-002/);
  await again("Butt joints");
});

it("links the agent proposes for a kept problem are kept or discarded one at a time", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  const more = [says("resolves", "S-0002", 2), says("addresses", "S-0002", 5)];
  await proposeProblem(root, "P-001", undefined, more, look(), agent);
  const proposed = (await only()).links.filter((one) => one.proposed);
  assert.equal(proposed.length, 2);
  await keepProposal(root, "P-001", proposed[0]?.id, by);
  await discardProposal(root, "P-001", proposed[1]?.id);
  assert.deepEqual(
    (await only()).links.map(({ relation, proposed }) => [relation, proposed]).sort(),
    [
      ["poses", false],
      ["resolves", false],
    ],
  );
  await assert.rejects(discardProposal(root, "P-001"), /Nothing is proposed/);
});

it("a proposal whose reference changed since has to be found again", async () => {
  await proposeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), agent);
  const file = join(root, "library/sources/S-0001.json");
  await admitReference(root, "Okonkwo 2020", sha256Hex(readFileSync(file, "utf8")));
  await assert.rejects(keepProposal(root, "P-001", undefined, by), /changed after its passage/);
});

it("a problem that is removed leaves the list, stays in the record, and gives its number to nobody", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  await withdrawProblem(root, "P-001", by);
  assert.deepEqual(await readProblems(root), []);
  assert.equal(
    JSON.parse(readFileSync(join(root, "problems/P-001.json"), "utf8")).withdrawn.by,
    "ana",
  );
  assert.equal(nextProblemId(await problemIds(root)), "P-002");
  await assert.rejects(withdrawProblem(root, "P-001", by), /No problem P-001/);
});

it("a record changed by hand is read as it was kept, and a retracted source says so", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  writeFileSync(join(root, "problems/P-001.json"), '{"id":"P-001","text":"changed"}');
  assert.equal((await only()).text, words.text);
  await new FileLedger(root).retractSource("S-0001", { reason: "notice", agent: "ana" });
  assert.equal((await only()).links[0]?.retracted, true);
});

it("reading a library that keeps nothing writes nothing", async () => {
  const empty = mkdtempSync(join(tmpdir(), "problems-empty-"));
  assert.deepEqual(await readProblems(empty), []);
  assert.deepEqual(readdirSync(empty), []);
  rmSync(empty, { recursive: true });
});

it("what is said to solve a problem is read again, and what the reader says stays with the link", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  const asked: string[] = [];
  const again = async ({ link, problem, subject, inputs }: LinkToRead): Promise<CheckRecord> => {
    asked.push(`${link.relation}: ${problem.scope}`);
    return {
      id: `K-${++checks}`,
      dimension: "semantic-support",
      subject,
      inputs,
      procedure: { id: "test", version: "1" },
      performedBy: { id: "test", exposure: "blind" },
      outcome: "fail",
      reason: "it only tries",
      limitations: [],
    };
  };
  const links = [says("resolves", "S-0002"), says("addresses", "S-0002", 2)];
  await proposeProblem(root, "P-001", undefined, links, look(), agent, again);
  assert.deepEqual(asked, ["resolves: Single-lap joints"]);
  const read = async () =>
    (await only()).links.map(({ relation, found, reading }) => [relation, found, reading?.outcome]);
  const expected = [
    ["poses", "pass", undefined],
    ["resolves", "pass", "fail"],
    ["addresses", "pass", undefined],
  ];
  assert.deepEqual(await read(), expected);
  // The person keeps it all the same: the reading is a check, not a decision.
  await keepProposal(root, "P-001", undefined, by);
  assert.deepEqual((await read()).sort(), expected.sort());
  assert.deepEqual(await drift(), []);
});

const twice = { text: "What the bond line does to fatigue", scope: "Lap joints" };
const shown = async () =>
  (await readProblems(root)).map(({ id, links, merged, same }) => [
    id,
    links.map(({ relation, target }) => `${relation} ${target.id}`),
    merged.map((one) => one.id),
    same.map((one) => one.id),
  ]);

it("two problems that are one are read together, and separate with the works each had", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  // It has a passage of its own, and the one the other has.
  const own = [says("poses", "S-0001"), says("resolves", "S-0002", 3)];
  await writeProblem(root, "P-002", twice, own, look(), by);
  await proposeProblem(root, "P-002", undefined, [says("addresses", "S-0002", 5)], look(), agent);
  const apart = await shown();

  await mergeProblems(root, "P-001", "P-002", by);
  const problem = await only();
  assert.deepEqual([problem.text, problem.scope], [words.text, words.scope]);
  assert.deepEqual(problem.merged, [{ id: "P-002", ...twice }]);
  assert.deepEqual(await shown(), [
    ["P-001", ["poses S-0001", "resolves S-0002", "addresses S-0002"], ["P-002"], []],
  ]);
  // What was proposed for the other is decided from the one that is left.
  const waits = problem.links.find((one) => one.proposed);
  await keepProposal(root, "P-001", waits?.id, by);
  assert.equal((await only()).links.filter((one) => one.proposed).length, 0);
  // The merged one is not in the list: it takes no more works, and its number is not used again.
  await assert.rejects(
    addProblemLinks(root, "P-002", [says("disputes", "S-0001", 8)], look(), by),
    /No problem P-002/,
  );
  await assert.rejects(mergeProblems(root, "P-001", "P-002", by), /No problem P-002/);
  assert.equal(nextProblemId(await problemIds(root)), "P-003");

  await splitProblem(root, "P-002", by);
  assert.deepEqual(await shown(), apart);
  await assert.rejects(splitProblem(root, "P-002", by), /not merged/);
  await assert.rejects(mergeProblems(root, "P-001", "P-001", by), /already/);
  assert.deepEqual(await drift(), []);
});

it("a problem merged into one that is merged later is read with the last, and comes back to where it was", async () => {
  for (const id of ["P-001", "P-002", "P-003"])
    await writeProblem(root, id, { ...words, text: id }, [says("poses", "S-0001")], look(), by);
  await mergeProblems(root, "P-002", "P-003", by);
  await mergeProblems(root, "P-001", "P-002", by);
  assert.deepEqual(await shown(), [["P-001", ["poses S-0001"], ["P-002", "P-003"], []]]);
  await splitProblem(root, "P-002", by);
  assert.deepEqual(await shown(), [
    ["P-001", ["poses S-0001"], [], []],
    ["P-002", ["poses S-0001"], ["P-003"], []],
  ]);
});

it("that two problems are one is proposed with its reason, for both, and goes when it is decided", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  await writeProblem(root, "P-002", twice, [says("poses", "S-0002")], look(), by);
  await proposeProblem(
    root,
    "P-003",
    { ...words, text: "Other" },
    [says("poses", "S-0001", 9)],
    look(),
    agent,
  );
  const propose = (id: string, other: string, why = "One solves the other") =>
    proposeSameProblem(root, id, other, why, agent);
  await assert.rejects(propose("P-001", "P-003"), /P-003 is not a problem that the person kept/);
  await assert.rejects(propose("P-001", "P-001"), /itself/);
  await assert.rejects(propose("P-001", "P-002", " "), /why/);
  const same = async () => (await shown()).map(([, , , one]) => one);
  await propose("P-002", "P-001");
  // Said again the other way round it is the same proposal.
  await propose("P-001", "P-002");
  assert.deepEqual(await same(), [["P-002"], ["P-001"], []]);
  discardSame(root, "P-002", "P-001");
  assert.deepEqual(await same(), [[], [], []]);
  await propose("P-002", "P-001");
  await mergeProblems(root, "P-001", "P-002", by);
  await splitProblem(root, "P-002", by);
  assert.deepEqual(await same(), [[], [], []]);
});

it("two problems merged both ways at once leave one in the list, and one that is removed gives back those merged into it", async () => {
  await writeProblem(root, "P-001", words, [says("poses", "S-0001")], look(), by);
  await writeProblem(root, "P-002", twice, [says("poses", "S-0002")], look(), by);
  const both = await Promise.allSettled([
    mergeProblems(root, "P-001", "P-002", by),
    mergeProblems(root, "P-002", "P-001", by),
  ]);
  assert.deepEqual(
    both.map(({ status }) => status),
    ["fulfilled", "rejected"],
  );
  assert.deepEqual(await shown(), [["P-001", ["poses S-0001", "poses S-0002"], ["P-002"], []]]);
  await withdrawProblem(root, "P-001", by);
  assert.deepEqual(await shown(), [["P-002", ["poses S-0002"], [], []]]);
  assert.deepEqual(await drift(), []);
});

it("one problem can be said to be the same as several, and a proposal kept before as one only is read", async () => {
  for (const id of ["P-001", "P-002", "P-003"])
    await writeProblem(root, id, { ...words, text: id }, [says("poses", "S-0001")], look(), by);
  const same = async () => (await shown()).map(([, , , one]) => one);
  await proposeSameProblem(root, "P-001", "P-002", "One solves the other", agent);
  await proposeSameProblem(root, "P-001", "P-003", "It says the same", agent);
  assert.deepEqual(await same(), [["P-002", "P-003"], ["P-001"], ["P-001"]]);
  discardSame(root, "P-002", "P-001");
  assert.deepEqual(await same(), [["P-003"], [], ["P-001"]]);
  const file = join(root, "problems", "proposed", "P-001.json");
  const { same: kept, ...rest } = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...rest, same: kept[0] }));
  assert.deepEqual(await same(), [["P-003"], [], ["P-001"]]);
});
