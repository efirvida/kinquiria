import assert from "node:assert/strict";
import { test } from "node:test";
import {
  afterNumber,
  cellCounts,
  decided,
  EMPTY_PROTOCOL,
  exclusionOf,
  marked,
  movedCell,
  nextId,
  nextKey,
  suggestionOf,
  tidy,
  type ValueRow,
  type WorkRow,
  withCriterion,
  withField,
  withPart,
} from "../src/renderer/views/systematic/systematic-model.ts";

const said = (outcome: "include" | "exclude" | "unclear", more: object = {}) =>
  ({ outcome, ts: "2026-12-01T10:00:00.000Z", version: 1, ...more }) as NonNullable<
    WorkRow["person"]
  >;
const row = (more: Partial<WorkRow>) =>
  ({ key: "k", title: "T", meta: "", standing: "todo", suggested: false, ...more }) as WorkRow;

test("works that wait or are in disagreement are not decided", () => {
  const counts = { todo: 14, conflict: 2, unclear: 6, include: 33, exclude: 135 };
  assert.equal(decided({ total: 190, abstract: counts }), 174);
});

test("the agent's words are a suggestion only while they wait for the person", () => {
  const agent = said("include");
  assert.equal(suggestionOf(row({ agent, suggested: true })), agent);
  assert.equal(suggestionOf(row({ agent, suggested: false })), undefined);
});

test("an excluded work shows the person's reason, or the reason of the side that was kept", () => {
  assert.equal(exclusionOf(row({ standing: "include" })), undefined);
  const person = said("exclude", { criterion: "E1", quote: "Bolted joints." });
  assert.deepEqual(exclusionOf(row({ standing: "exclude", person })), {
    criterion: "E1",
    said: person,
  });
  // Settled for the agent's exclusion: its reason and its sentence stand.
  const agent = said("exclude", { criterion: "E3" });
  const settled = said("exclude");
  assert.deepEqual(
    exclusionOf(row({ standing: "exclude", person: said("include"), agent, settled })),
    { criterion: "E3", said: agent },
  );
});

test("the list goes to the work after the one that leaves it", () => {
  const rows = [{ key: "a" }, { key: "b" }, { key: "c" }];
  assert.equal(nextKey(rows, "a"), "b");
  assert.equal(nextKey(rows, "c"), "a");
  assert.equal(nextKey([{ key: "a" }], "a"), undefined);
});

test("a part of the protocol gets an id that was never given", () => {
  assert.equal(nextId("E", ["I1", "E1", "E4"]), "E5");
  assert.equal(nextId("I", []), "I1");
  let protocol = withCriterion(EMPTY_PROTOCOL, "exclude", " No fatigue loading ");
  protocol = withCriterion(protocol, "include", "Studies fatigue");
  protocol = withCriterion(protocol, "include", "   ");
  assert.deepEqual(
    protocol.criteria.map(({ id, text }) => `${id} ${text}`),
    ["I1 Studies fatigue", "E1 No fatigue loading"],
  );
  assert.deepEqual(withField(withField(protocol, "Material"), "").fields, [
    { id: "F1", name: "Material", kind: "text" },
  ]);
});

test("the sentence is marked where the abstract has it", () => {
  assert.deepEqual(marked("One. Two. Three.", "Two."), ["One. ", "Two.", " Three."]);
  assert.deepEqual(marked("One.", "Four."), ["One.", "", ""]);
  assert.deepEqual(marked("One.", undefined), ["One.", "", ""]);
});

test("the values are counted by their state, and the arrows stop at the edges of the table", () => {
  const cell = (shown: string) => ({ shown }) as ValueRow["cells"][string];
  const rows = [
    { key: "a", name: "A", cells: { F1: cell("proposed"), F2: cell("invalid") } },
    { key: "b", name: "B", cells: { F1: cell("proposed"), F2: cell("none") } },
  ] as ValueRow[];
  assert.deepEqual(cellCounts(rows), {
    proposed: 2,
    confirmed: 0,
    changed: 0,
    none: 1,
    invalid: 1,
  });
  assert.deepEqual(movedCell([0, 0], "ArrowRight", 2, 2), [0, 1]);
  assert.equal(movedCell([0, 0], "ArrowUp", 2, 2), undefined);
  assert.equal(movedCell([1, 1], "ArrowDown", 2, 2), undefined);
  assert.equal(movedCell([0, 0], "Enter", 2, 2), undefined);
});

test("a reason written after a number starts small, and a name keeps its capital", () => {
  assert.equal(afterNumber("Not about bonded joints"), "not about bonded joints");
  assert.equal(afterNumber("S–N curves only"), "S–N curves only");
  assert.equal(afterNumber("CZM missing"), "CZM missing");
});

test("a part of the protocol is changed or taken out, and its id is given to no other", () => {
  let protocol = withCriterion(EMPTY_PROTOCOL, "exclude", "No fatigue");
  protocol = withCriterion(protocol, "exclude", "No tests");
  protocol = withPart(protocol, "E1", { text: "No fatigue loading" });
  protocol = withPart(protocol, "E2", undefined);
  assert.deepEqual(protocol.criteria, [{ id: "E1", kind: "exclude", text: "No fatigue loading" }]);
  assert.equal(withCriterion(protocol, "exclude", "Other", ["E1", "E2"]).criteria[1]?.id, "E3");
  protocol = withField(protocol, "Load ratio");
  protocol = withPart(protocol, "F1", { kind: "choice", choices: ["R", "S"], definition: " " });
  assert.deepEqual(tidy(protocol).fields, [
    { id: "F1", name: "Load ratio", kind: "choice", choices: ["R", "S"] },
  ]);
  protocol = withPart(protocol, "F1", { kind: "number" });
  assert.deepEqual(tidy(protocol).fields, [{ id: "F1", name: "Load ratio", kind: "number" }]);
  assert.deepEqual(tidy(withPart(protocol, "E1", { text: " " })).criteria, []);
});
