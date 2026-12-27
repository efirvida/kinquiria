import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeModel } from "./judge-model.js";

const PORT = Symbol.for("kinquiria.judge-model");
const own = { provider: "p", id: "conversation" };
const registry = { streamSimple() {}, find: (provider, id) => (provider === "p" ? { provider, id } : undefined) };

test("a judge uses the model of its own kind of work, and the conversation's when there is none it can reach", () => {
  const rows = { searching: { provider: "p", id: "searcher" }, reading: { provider: "p", id: "reader" } };
  globalThis[PORT] = kind => rows[kind];
  const modelOf = kind => judgeModel({ model: own, modelRegistry: registry }, kind, 500, "the judge").model.id;
  try {
    assert.equal(modelOf("searching"), "searcher");
    assert.equal(modelOf("reading"), "reader");
    rows.reading = undefined;
    assert.equal(modelOf("reading"), "conversation");
    rows.reading = { provider: "elsewhere", id: "reader" };
    assert.equal(modelOf("reading"), "conversation");
  } finally {
    delete globalThis[PORT];
  }
  assert.equal(modelOf("searching"), "conversation");
});
