import assert from "node:assert/strict";
import { test } from "node:test";
import { createDispatcher } from "./dispatch.js";
import { MethodError, refusal, sayIt } from "./errors.js";
import {
  isEvent,
  isResponse,
  PROTOCOL_VERSION,
  parseRequest,
  validateEvent,
  validateParams,
  validateResult,
} from "./protocol.js";

test("desktop project contracts validate strict params, session results and changes", () => {
  const state = { active: null, recent: [], last: null, error: null };
  for (const method of ["project.session", "project.cancel", "project.clearRecent"]) {
    assert.deepEqual(validateParams(method, {}), []);
    assert.deepEqual(validateParams(method, { extra: true }), ["params.extra: unknown field"]);
    assert.deepEqual(validateResult(method, state), []);
  }
  assert.deepEqual(validateParams("project.open", { path: "/chosen" }), []);
  assert.deepEqual(validateParams("project.open", { path: 42 }), [
    "params.path: expected a non-empty string",
  ]);
  assert.deepEqual(validateParams("project.create", { parent: "/chosen", name: "Research" }), []);
  assert.deepEqual(validateParams("project.create", { parent: "/chosen" }), [
    "params.name: required",
  ]);
  assert.deepEqual(validateEvent({ event: "project.changed", data: state }), []);
  assert.deepEqual(validateResult("app.ping", { pong: true }), []);
  assert.deepEqual(validateParams("app.ping", { path: "/chosen" }), ["params.path: unknown field"]);
});

test("the protocol version is 1", () => {
  assert.equal(PROTOCOL_VERSION, 1);
});

test("parseRequest accepts a well-formed request and defaults missing params to {}", () => {
  assert.deepEqual(parseRequest({ id: "1", method: "app.info", params: {} }), {
    ok: true,
    request: { id: "1", method: "app.info", params: {} },
  });
  assert.deepEqual(parseRequest({ id: "2", method: "app.ping" }), {
    ok: true,
    request: { id: "2", method: "app.ping", params: {} },
  });
});

test("parseRequest rejects malformed envelopes and keeps the id when it can", () => {
  for (const bad of [
    undefined,
    null,
    7,
    "x",
    [],
    {},
    { id: 1, method: "a" },
    { id: "", method: "a" },
  ]) {
    const parsed = parseRequest(bad);
    assert.equal(parsed.ok, false);
    assert.equal(typeof (parsed as { message: string }).message, "string");
  }
  assert.deepEqual(parseRequest({ id: "k", method: 3 }), {
    ok: false,
    id: "k",
    message: "method must be a non-empty string",
  });
  assert.equal((parseRequest({ id: 1, method: "a" }) as { id: string }).id, "");
});

test("isResponse accepts both response shapes and rejects the rest", () => {
  assert.equal(isResponse({ id: "1", ok: true, result: { pong: true } }), true);
  assert.equal(isResponse({ id: "1", ok: true, result: null }), true);
  assert.equal(isResponse({ id: "1", ok: false, error: { code: "internal", message: "x" } }), true);
  // What a refusal may carry: what a client acts on, and its sentence for another language.
  const refused = (more: object) => ({
    id: "1",
    ok: false,
    error: { code: "rejected", message: "x", ...more },
  });
  for (const good of [
    { data: { revision: "r1" } },
    { data: { uses: [] } },
    { said: { text: "no review {id}", values: { id: "V-0001", n: 2 } } },
    { said: { text: "It has no works yet." } },
  ])
    assert.equal(isResponse(refused(good)), true, JSON.stringify(good));
  for (const bad of [
    { data: { other: 1 } },
    { said: "no review" },
    { said: { values: {} } },
    { said: { text: "x", values: { id: { deep: true } } } },
  ])
    assert.equal(isResponse(refused(bad)), false, JSON.stringify(bad));
  for (const bad of [
    undefined,
    null,
    "x",
    { id: "1" },
    { id: "1", ok: true },
    { id: 1, ok: true, result: 1 },
    { id: "1", ok: false },
    { id: "1", ok: false, error: { code: 1, message: "x" } },
    { id: "1", ok: false, error: { code: "a" } },
    { event: "e", data: 1 },
  ]) {
    assert.equal(isResponse(bad), false, JSON.stringify(bad));
  }
});

test("isEvent accepts events and rejects responses and junk", () => {
  assert.equal(isEvent({ event: "app.pinged", data: { at: "x" } }), true);
  assert.equal(isEvent({ event: "e", data: undefined }), true);
  for (const bad of [
    undefined,
    null,
    "e",
    {},
    { event: 1, data: 1 },
    { event: "", data: 1 },
    { id: "1", ok: true, result: 1 },
  ]) {
    assert.equal(isEvent(bad), false, JSON.stringify(bad));
  }
});

test("a refusal carries its sentence and its values beside the English text, and an old one carries none", async () => {
  assert.equal(
    sayIt({ text: "no review {id}, of {n}", values: { id: "V-0001", n: 3 } }),
    "no review V-0001, of 3",
  );
  // A name with no value is left as it is written, and braces that are no name are text.
  assert.equal(sayIt({ text: "write {name} or {}", values: {} }), "write {name} or {}");
  assert.equal(sayIt({ text: "{constructor}" }), "{constructor}");
  const handle = createDispatcher({
    closed: () => false,
    table: {
      "app.ping": () => {
        throw refusal("not_found", "no review {id}", { id: "V-0001" });
      },
      "app.info": () => {
        throw new MethodError("rejected", "an old sentence");
      },
    },
  });
  const said = await handle({ id: "1", method: "app.ping", params: {} });
  assert.deepEqual(said, {
    id: "1",
    ok: false,
    error: {
      code: "not_found",
      message: "no review V-0001",
      said: { text: "no review {id}", values: { id: "V-0001" } },
    },
  });
  assert.equal(isResponse(said), true);
  assert.deepEqual(await handle({ id: "2", method: "app.info", params: {} }), {
    id: "2",
    ok: false,
    error: { code: "rejected", message: "an old sentence" },
  });
});
