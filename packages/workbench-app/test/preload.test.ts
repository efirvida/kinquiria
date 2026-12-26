import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import vm from "node:vm";

interface Port {
  sent: { id: string }[];
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: { id: string }): void;
  start(): void;
}
type Bridge = {
  request(method: string, params: object): Promise<unknown>;
  subscribe(listener: (event: unknown) => void): () => void;
};

/** The built preload, run against a stand-in for "electron", which is all a sandboxed preload may require. */
function loadPreload() {
  const code = readFileSync(new URL("../dist/preload/preload.cjs", import.meta.url), "utf8");
  const exposed: Record<string, Bridge> = {};
  const invoked: { channel: string; params: unknown }[] = [];
  let onPort: ((event: { ports: Port[] }) => void) | undefined;
  const electron = {
    contextBridge: {
      exposeInMainWorld: (name: string, api: Bridge) => {
        exposed[name] = api;
      },
    },
    ipcRenderer: {
      on: (_channel: string, listener: (event: { ports: Port[] }) => void) => {
        onPort = listener;
      },
      invoke: async (channel: string, params?: unknown) => {
        invoked.push({ channel, params });
        return true;
      },
    },
    webUtils: { getPathForFile: (file: { name: string }) => `/from/${file.name}` },
  };
  const required: string[] = [];
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (name: string) => {
      required.push(name);
      return electron;
    },
  });
  const port: Port = {
    sent: [],
    onmessage: null,
    postMessage(message) {
      this.sent.push(message);
    },
    start() {},
  };
  onPort?.({ ports: [port] });
  const bridge = exposed.workbench as Bridge;
  /** Make a request and answer it with `reply`, as the utility process would. */
  const refused = async (error: object) => {
    const pending = bridge.request("manuscript.save", {});
    const id = (port.sent.at(-1) as { id: string }).id;
    port.onmessage?.({ data: { id, ok: false, error } });
    return pending.then(
      () => assert.fail("expected a refusal"),
      (failure: unknown) => failure as { message: string; code?: string; data?: unknown },
    );
  };
  return { bridge, exposed, required, refused, port, invoked };
}

describe("the preload bridge", () => {
  it("carries host project requests and project changes through the same request/subscribe port", async () => {
    const { bridge, port } = loadPreload();
    const events: unknown[] = [];
    const stop = bridge.subscribe((event) => events.push(event));
    const request = bridge.request("project.open", { path: "/chosen" });
    const message = port.sent.at(-1) as { id: string; method: string; params: unknown };
    assert.equal(message.method, "project.open");
    assert.equal(JSON.stringify(message.params), JSON.stringify({ path: "/chosen" }));
    const state = {
      active: { path: "/chosen", name: "Chosen" },
      recent: [],
      last: null,
      error: null,
    };
    port.onmessage?.({ data: { id: message.id, ok: true, result: state } });
    assert.equal(JSON.stringify(await request), JSON.stringify(state));
    port.onmessage?.({ data: { event: "project.changed", data: state } });
    assert.equal(
      JSON.stringify(events),
      JSON.stringify([{ event: "project.changed", data: state }]),
    );
    stop();
    port.onmessage?.({ data: { event: "project.changed", data: state } });
    assert.equal(events.length, 1);
  });

  it("sends the interface size to main over IPC, never through the server's port (ADR-0065)", async () => {
    const { bridge, port, invoked } = loadPreload();
    assert.equal(await bridge.request("appearance.setZoom", { percent: 130 }), true);
    assert.equal(
      JSON.stringify(invoked),
      JSON.stringify([{ channel: "appearance.setZoom", params: { percent: 130 } }]),
    );
    assert.equal(port.sent.length, 0);
  });

  it("tells main where dropped files are, and asks for the dialog when there are none", async () => {
    const { bridge, port, invoked } = loadPreload();
    await bridge.request("files.add", { files: [{ name: "a.pdf" }, { name: "b.csv" }] });
    await bridge.request("files.add", {});
    assert.equal(
      JSON.stringify(invoked),
      JSON.stringify([
        { channel: "files.add", params: { files: ["/from/a.pdf", "/from/b.csv"] } },
        { channel: "files.add", params: {} },
      ]),
    );
    assert.equal(port.sent.length, 0);
  });

  it("sends the count of unsaved files and the answer to the close question to main over IPC (ADR-0066 s.4)", async () => {
    const { bridge, port, invoked } = loadPreload();
    await bridge.request("window.unsaved", { count: 2 });
    await bridge.request("window.close", {});
    await bridge.request("window.stay", {});
    assert.equal(
      JSON.stringify(invoked),
      JSON.stringify([
        { channel: "window.unsaved", params: { count: 2 } },
        { channel: "window.close", params: {} },
        { channel: "window.stay", params: {} },
      ]),
    );
    assert.equal(port.sent.length, 0);
  });

  it("exposes exactly request and subscribe, and requires nothing but electron", () => {
    const { exposed, required } = loadPreload();
    assert.deepEqual(Object.keys(exposed), ["workbench"]);
    assert.deepEqual(Object.keys(exposed.workbench as Bridge).sort(), ["request", "subscribe"]);
    assert.deepEqual([...new Set(required)], ["electron"]);
  });

  it("rejects a conflict with a plain object: code, message and the revision in data", async () => {
    const { refused } = loadPreload();
    const failure = await refused({
      code: "conflict",
      message: "the file changed",
      data: { revision: "sha256:abc" },
    });
    assert.equal(failure.code, "conflict");
    assert.equal(failure.message, "the file changed");
    // Electron's context bridge drops everything but the message of an Error, and copies a plain object.
    assert.equal(failure instanceof Error, false);
    assert.equal(Object.prototype.toString.call(failure), "[object Object]");
    // The preload runs in its own realm, so compare by value.
    assert.equal(JSON.stringify(failure.data), JSON.stringify({ revision: "sha256:abc" }));
  });

  it("gives an error what the refusal carries, whole, and nothing when it carries nothing", async () => {
    const { refused } = loadPreload();
    assert.equal((await refused({ code: "not_found", message: "not found" })).data, undefined);
    const uses = { uses: ["note-1"] };
    assert.deepEqual((await refused({ code: "in_use", message: "m", data: uses })).data, uses);
    assert.equal((await refused({ code: "x", message: "m", data: "text" })).data, undefined);
  });
});
