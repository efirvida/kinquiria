import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENTS, METHODS } from "./methods.js";
import {
  type MethodName,
  PROTOCOL_VERSION,
  validateEvent,
  validateParams,
  validateResult,
} from "./protocol.js";
import { errorOf, withHarness } from "./test-support.js";

type Calls = readonly (readonly [MethodName, unknown])[];

const readCalls: Calls = [
  ["app.info", {}],
  ["app.ping", {}],
  ["library.libraries", {}],
  ["library.sources", { libraryId: "thesis", filter: "mesh", offset: 0, limit: 5 }],
  ["library.source", { qualifiedRef: "thesis:S-0001" }],
  ["library.sameWork", {}],
  ["library.retrieve", { query: "wave" }],
  ["import.folder.preview", { folder: "papers", libraryId: "thesis" }],
  ["tasks.list", {}],
];

test("every method's real response and every emitted event pass the protocol validators", () =>
  withHarness(async ({ raw, call, finished, events }) => {
    const seen = new Set<string>();
    const exercise = async (method: MethodName, params: unknown) => {
      seen.add(method);
      assert.deepEqual(validateParams(method, params), [], method);
      const response = await raw(method, params);
      assert.ok(response.ok, `${method}: ${JSON.stringify(response)}`);
      assert.deepEqual(
        validateResult(method, response.ok ? response.result : undefined),
        [],
        method,
      );
      return response.ok ? response.result : undefined;
    };
    for (const [method, params] of readCalls) await exercise(method, params);
    // Writes, in an order that leaves the fixture usable.
    await exercise("library.path.save", {
      resolution: ["thesis", "lab-shared"],
      policies: { "lab-shared": { read_only: true } },
    });
    await exercise("library.create", { id: "scratch", name: "Scratch", root: "libs/scratch" });
    await exercise("library.register", { root: "libs/scratch" });
    await exercise("library.rename", { id: "scratch", name: "Scratch 2", confirmed: true });
    await exercise("library.unregister", { id: "scratch" });
    const started = (await exercise("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    })) as { taskId: string };
    await exercise("import.folder.cancel", { taskId: started.taskId });
    await finished(started.taskId);
    await exercise("tasks.list", {});
    await call("tasks.list", {});

    assert.deepEqual([...seen].sort(), Object.keys(METHODS).sort(), "every method is exercised");
    const names = new Set(events.map((e) => e.event));
    for (const name of ["app.pinged", "task.updated", "library.changed"])
      assert.ok(names.has(name), `event ${name} emitted`);
    assert.deepEqual(Object.keys(EVENTS).sort(), [...names].sort());
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  }));

test("unknown fields in a request are rejected, for every method", () =>
  withHarness(async ({ raw }) => {
    for (const method of Object.keys(METHODS) as MethodName[]) {
      const base = Object.fromEntries(
        readCalls
          .filter(([name]) => name === method)
          .flatMap(([, params]) => Object.entries(params as object)),
      );
      const response = await raw(method, { ...base, bogus: true });
      assert.equal(errorOf(response).code, "invalid_params", method);
      assert.match(errorOf(response).message, /bogus/);
    }
  }));

test("the validators refuse results and events that break the contract", () => {
  assert.notDeepEqual(validateResult("library.sources", { total: 1 }), []);
  assert.notDeepEqual(validateResult("library.sources", { total: 0, rows: [], extra: 1 }), []);
  assert.notDeepEqual(
    validateResult("app.info", { protocol: 2, projectName: "x", serverPid: 1 }),
    [],
  );
  assert.deepEqual(
    validateResult("app.info", { protocol: PROTOCOL_VERSION, projectName: "x", serverPid: 1 }),
    [],
  );
  assert.notDeepEqual(validateResult("nope", {}), []);
  assert.notDeepEqual(validateEvent({ event: "nope", data: {} }), []);
  assert.notDeepEqual(validateEvent({ event: "library.changed", data: {} }), []);
  assert.notDeepEqual(
    validateEvent({
      event: "task.updated",
      data: { task: { id: "T", kind: "folder_import", owner: "user", state: "done" } },
    }),
    [],
  );
});
