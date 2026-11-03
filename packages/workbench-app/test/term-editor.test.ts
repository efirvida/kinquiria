import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConceptView } from "../src/renderer/views/library/keywords.ts";
import {
  acceptTerm,
  inLibrary,
  leadingLabel,
  saveTerm,
  termDraft,
  termPlan,
  termProblem,
} from "../src/renderer/views/library/term-editor.ts";

const term: ConceptView = {
  id: "c1",
  preferredLabel: "FEM",
  forms: ["fem", "finite element method"],
  createdBy: "human",
  createdTs: "2026-01-01",
  history: [],
};
const other: ConceptView = {
  id: "c2",
  preferredLabel: "CZM",
  forms: ["czm", "cohesive zone model"],
  createdBy: "human",
  createdTs: "2026-01-01",
  history: [],
};
const recorder = () => {
  const calls: [string, unknown][] = [];
  return {
    calls,
    request: async (method: string, params: unknown) => {
      calls.push([method, params]);
      return { conceptId: "c1" };
    },
  };
};

test("the launchers share one draft: general is empty, a selection prefills its keywords, a term opens whole", () => {
  assert.deepEqual(termDraft([], []), { name: "", variants: [] });
  assert.deepEqual(termDraft(["fem", "extra"], []), { name: "", variants: ["fem", "extra"] });
  const edit = termDraft(["fem", "extra"], [term]);
  assert.equal(edit.conceptId, "c1");
  assert.equal(edit.name, "FEM");
  assert.deepEqual(edit.variants, ["fem", "finite element method", "extra"]);
});

test("selecting two preferred terms edits the first and merges the other into it, as keywords.html does", async () => {
  const draft = termDraft(
    ["fem", "finite element method", "czm", "cohesive zone model"],
    [term, other],
    term,
  );
  assert.equal(draft.conceptId, "c1");
  assert.deepEqual(draft.variants, ["fem", "finite element method", "czm", "cohesive zone model"]);
  const { calls, request } = recorder();
  await saveTerm(request, draft, [term, other]);
  assert.deepEqual(calls, [
    [
      "vocabulary.concept.bind",
      {
        forms: ["cohesive zone model", "czm", "fem", "finite element method"],
        preferredLabel: "FEM",
        conceptId: "c1",
      },
    ],
  ]);
});

test("validation says what is missing in the mockup's words", () => {
  assert.equal(termProblem({ name: " ", variants: ["a", "b"] }), "Enter the preferred term.");
  assert.equal(
    termProblem({ name: "FEM", variants: ["fem", "FEM"] }),
    "A preferred term needs at least two variants.",
  );
  assert.equal(termProblem({ name: "FEM", variants: ["fem", "finite element method"] }), undefined);
  assert.match(
    termProblem({ name: "x", variants: Array.from({ length: 201 }, (_, i) => `word ${i}`) })!,
    /at most 200 variants/,
  );
});

test("a plan keeps the edited term's id, names what was removed and when a rename is due", () => {
  const plan = termPlan({ name: "Finite elements", variants: ["fem", "extra"], conceptId: "c1" }, [
    term,
  ]);
  assert.deepEqual(plan, {
    conceptId: "c1",
    preferredLabel: "Finite elements",
    forms: ["extra", "fem"],
    removed: ["finite element method"],
    rename: true,
  });
  assert.throws(
    () => termPlan({ name: "X", variants: ["fem", "czm"] }, [term, other]),
    /several preferred terms/,
  );
});

test("saving a new term binds once; cancelling never writes", async () => {
  const { calls, request } = recorder();
  assert.equal(calls.length, 0);
  await saveTerm(request, { name: "FEM", variants: ["fem", "finite element method"] }, []);
  assert.deepEqual(calls, [
    ["vocabulary.concept.bind", { forms: ["fem", "finite element method"], preferredLabel: "FEM" }],
  ]);
});

test("editing extends, renames and trims through the separate public operations", async () => {
  const { calls, request } = recorder();
  await saveTerm(
    request,
    { name: "Finite elements", variants: ["fem", "extra"], conceptId: "c1" },
    [term],
  );
  assert.deepEqual(calls, [
    [
      "vocabulary.concept.bind",
      { forms: ["extra", "fem"], preferredLabel: "Finite elements", conceptId: "c1" },
    ],
    ["vocabulary.concept.rename", { conceptId: "c1", preferredLabel: "Finite elements" }],
    ["vocabulary.concept.unbind", { conceptId: "c1", form: "finite element method" }],
  ]);
});

test("a step that fails after the first says what was already saved", async () => {
  await assert.rejects(
    saveTerm(
      async (method) => {
        if (method === "vocabulary.concept.rename") throw new Error("Write denied");
        return {};
      },
      { name: "New", variants: ["fem", "finite element method", "extra"], conceptId: "c1" },
      [term],
    ),
    /saved, but not completely: Write denied/,
  );
});

const pair = { id: "p1", forms: ["spectrum loading", "variable amplitude loading"] };

test("Accept… with extra variants accepts the proposal, then binds the extras to the same term", async () => {
  const { calls, request } = recorder();
  await acceptTerm(
    request,
    pair,
    { name: "variable amplitude loading", variants: [...pair.forms, "random loading"] },
    [],
  );
  assert.deepEqual(calls, [
    [
      "vocabulary.proposal.accept",
      { proposalId: "p1", preferredLabel: "variable amplitude loading" },
    ],
    [
      "vocabulary.concept.bind",
      {
        forms: ["random loading", "spectrum loading", "variable amplitude loading"],
        preferredLabel: "variable amplitude loading",
        conceptId: "c1",
      },
    ],
  ]);
});

test("Accept… with the pairing as proposed is one write, and never unbinds", async () => {
  const { calls, request } = recorder();
  await acceptTerm(
    request,
    { id: "p2", forms: ["s n curve", "wohler curve"] },
    { name: "S–N curve", variants: ["s n curve", "wohler curve"] },
    [],
  );
  assert.deepEqual(
    calls.map(([method]) => method),
    ["vocabulary.proposal.accept"],
  );
});

test("when the extra variants fail to bind, the proposal is reported accepted but incomplete", async () => {
  const calls: string[] = [];
  const request = async (method: string) => {
    calls.push(method);
    if (method === "vocabulary.concept.bind") throw new Error("Write denied");
    return { conceptId: "c1" };
  };
  await assert.rejects(
    acceptTerm(request, pair, { name: "x", variants: [...pair.forms, "random loading"] }, []),
    /The proposal was accepted, but these variants were not added: random loading\. Write denied/,
  );
  assert.deepEqual(calls, ["vocabulary.proposal.accept", "vocabulary.concept.bind"]);
});

test("a refused accept records nothing else", async () => {
  const calls: string[] = [];
  const request = async (method: string) => {
    calls.push(method);
    throw new Error("already accepted");
  };
  await assert.rejects(
    acceptTerm(request, pair, { name: "x", variants: [...pair.forms, "extra"] }, []),
    /already accepted/,
  );
  assert.deepEqual(calls, ["vocabulary.proposal.accept"]);
});

test("when a form of the proposal is taken out, the proposal is split and exactly the chosen set is bound", async () => {
  const { calls, request } = recorder();
  await acceptTerm(
    request,
    pair,
    { name: "loading", variants: ["spectrum loading", "random loading"] },
    [],
  );
  assert.deepEqual(calls, [
    ["vocabulary.proposal.split", { proposalId: "p1" }],
    [
      "vocabulary.concept.bind",
      { forms: ["random loading", "spectrum loading"], preferredLabel: "loading" },
    ],
  ]);
  assert.equal(
    calls.some(([method]) => method === "vocabulary.proposal.accept"),
    false,
  );
  assert.equal(
    calls.some(([method]) => method === "vocabulary.concept.unbind"),
    false,
  );
});

test("when the bind fails after the split, the message says the proposal was split and nothing was bound", async () => {
  const calls: string[] = [];
  const request = async (method: string) => {
    calls.push(method);
    if (method === "vocabulary.concept.bind") throw new Error("Write denied");
    return {};
  };
  await assert.rejects(
    acceptTerm(
      request,
      pair,
      { name: "loading", variants: ["spectrum loading", "random loading"] },
      [],
    ),
    /The proposal was split, but the preferred term was not saved: Write denied/,
  );
  assert.deepEqual(calls, ["vocabulary.proposal.split", "vocabulary.concept.bind"]);
});

test("a refused split binds nothing", async () => {
  const calls: string[] = [];
  const request = async (method: string) => {
    calls.push(method);
    throw new Error("already decided");
  };
  await assert.rejects(
    acceptTerm(
      request,
      pair,
      { name: "loading", variants: ["spectrum loading", "random loading"] },
      [],
    ),
    /already decided/,
  );
  assert.deepEqual(calls, ["vocabulary.proposal.split"]);
});

test("the term to prefill is the label more documents print", () => {
  assert.equal(
    leadingLabel(["spectrum loading", "variable amplitude loading"], [11, 14]),
    "variable amplitude loading",
  );
  assert.equal(leadingLabel(["glass fibre", "glass fiber"], [12, 4]), "glass fibre");
});

test("every call of the editor goes to the selected library, and to the destination when none is selected", async () => {
  const { calls, request } = recorder();
  await saveTerm(
    inLibrary(request, "lab"),
    { name: "FEM", variants: ["fem", "finite element method"] },
    [],
  );
  await saveTerm(
    inLibrary(request, null),
    { name: "FEM", variants: ["fem", "finite element method"] },
    [],
  );
  assert.deepEqual(
    calls.map(([, params]) => (params as { libraryId?: string }).libraryId),
    ["lab", undefined],
  );
});
