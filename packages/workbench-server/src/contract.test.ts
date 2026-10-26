import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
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
  ["files.tree", { dir: "papers", includeHidden: true }],
  ["files.read", { path: "libraries.json", maxBytes: 4096 }],
  ["tasks.list", {}],
];

test("every method's real response and every emitted event pass the protocol validators", () =>
  withHarness(async ({ raw, call, finished, events, fixture }) => {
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
    // Every kind of file.read result, and a write the watcher turns into files.changed.
    const root = fixture.projectDir;
    await writeFile(join(root, "table.csv"), "a,b\n1,x\n2,\n");
    await writeFile(join(root, "plot.png"), Buffer.from("89504e470d0a1a0a", "hex"));
    await writeFile(join(root, "blob.bin"), Buffer.from([0, 255]));
    await exercise("files.tree", {});
    await exercise("files.read", { path: "table.csv" });
    await exercise("files.read", { path: "plot.png" });
    await exercise("files.read", { path: "blob.bin" });
    const pdf = (await exercise("files.tree", { dir: "papers" })) as {
      entries: { path: string }[];
    };
    const firstPdf = pdf.entries.find((entry) => entry.path.endsWith(".pdf"));
    assert.ok(firstPdf, "the fixture has a pdf");
    await exercise("files.read", { path: firstPdf.path });
    for (let attempt = 0; attempt < 60; attempt++) {
      if (events.some((event) => event.event === "files.changed")) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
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
    for (const name of ["app.pinged", "task.updated", "library.changed", "files.changed"])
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
  assert.notDeepEqual(validateResult("files.read", { kind: "text", text: "x" }), []);
  assert.notDeepEqual(validateResult("files.read", { kind: "video", bytes: 1 }), []);
  assert.notDeepEqual(
    validateResult("files.read", {
      kind: "csv",
      columns: ["a"],
      rows: [["1"]],
      totalRows: 1,
      summary: [{ type: "text", count: 1, missing: 0, distinct: 1, top: [["1"]] }],
    }),
    [],
  );
  assert.notDeepEqual(validateEvent({ event: "files.changed", data: { paths: [""] } }), []);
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
