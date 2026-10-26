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
      invoke: async () => undefined,
    },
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
  return { bridge, exposed, required, refused };
}

describe("the preload bridge", () => {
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

  it("gives no data to an error without one, or with one that is not a revision", async () => {
    const { refused } = loadPreload();
    assert.equal((await refused({ code: "not_found", message: "not found" })).data, undefined);
    assert.equal(
      (await refused({ code: "x", message: "m", data: { revision: 7 } })).data,
      undefined,
    );
  });
});
