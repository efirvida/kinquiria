import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { refusalOf } from "../src/renderer/bridge/refusal.ts";
import {
  requestError,
  WorkbenchRequestError,
  withTypedRefusals,
} from "../src/renderer/transport.ts";

const real = { fetch: globalThis.fetch, sessionStorage: globalThis.sessionStorage };
afterEach(() => {
  globalThis.fetch = real.fetch;
  Object.defineProperty(globalThis, "sessionStorage", {
    value: real.sessionStorage,
    configurable: true,
  });
});

describe("the error the browser transport throws", () => {
  it("keeps the code, the message and the data of a conflict", () => {
    const error = requestError({
      code: "conflict",
      message: "the file changed",
      data: { revision: "sha256:abc" },
    });
    assert.ok(error instanceof WorkbenchRequestError);
    assert.ok(error instanceof Error);
    assert.equal(error.code, "conflict");
    assert.equal(error.message, "conflict: the file changed");
    assert.deepEqual(error.data, { revision: "sha256:abc" });
  });

  it("has no data when the server sent none or something that is not a record, and keeps what else a refusal carries", () => {
    assert.equal(requestError({ code: "not_found", message: "not found" }).data, undefined);
    assert.equal(requestError({ code: "x", message: "m", data: "sha256:abc" }).data, undefined);
    // What still uses a note that cannot be deleted reaches the view.
    const uses = [{ kind: "manuscript", path: "manuscript/main.tex" }];
    assert.deepEqual(requestError({ code: "conflict", message: "m", data: { uses } }).data, {
      uses,
    });
    // A revision that is not text is nobody's revision.
    assert.equal(
      refusalOf(requestError({ code: "x", message: "m", data: { revision: 5 } })).revision,
      undefined,
    );
  });

  it("keeps the sentence the server sent with its values, and drops what is not one", () => {
    const said = { text: "no review {id}", values: { id: "V-0001", n: 2, deep: { x: 1 } } };
    assert.deepEqual(requestError({ code: "not_found", message: "no review V-0001", said }).said, {
      text: "no review {id}",
      values: { id: "V-0001", n: 2 },
    });
    assert.deepEqual(requestError({ code: "x", message: "m", said: { text: "plain" } }).said, {
      text: "plain",
      values: {},
    });
    for (const not of [undefined, "no review", { values: {} }, { text: 5 }])
      assert.equal(requestError({ code: "x", message: "m", said: not }).said, undefined);
  });

  it("comes out of a rejected request, so a view can read error.data.revision", async () => {
    Object.defineProperty(globalThis, "sessionStorage", {
      value: { setItem() {}, getItem: () => "token" },
      configurable: true,
    });
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        id: "h1",
        ok: false,
        error: { code: "conflict", message: "changed", data: { revision: "sha256:def" } },
      }),
    })) as unknown as typeof fetch;
    const { createHttpTransport } = await import("../src/renderer/transport.ts");
    const bridge = createHttpTransport("#token=token");
    await assert.rejects(
      bridge.request("manuscript.save", { path: "a.tex", text: "", baseRevision: "sha256:old" }),
      (error: unknown) => {
        assert.ok(error instanceof WorkbenchRequestError);
        assert.equal(error.code, "conflict");
        assert.deepEqual(error.data, { revision: "sha256:def" });
        return true;
      },
    );
  });
});

describe("the error the Electron bridge's refusals become", () => {
  const bridgeRefusing = (failure: unknown) => ({
    request: () => Promise.reject(failure),
    subscribe: () => () => {},
  });

  it("is the same typed error, built from the plain object the preload rejects with", async () => {
    const bridge = withTypedRefusals(
      bridgeRefusing({ code: "conflict", message: "changed", data: { revision: "sha256:abc" } }),
    );
    await assert.rejects(bridge.request("app.info", {}), (error: unknown) => {
      assert.ok(error instanceof WorkbenchRequestError);
      assert.equal(error.code, "conflict");
      assert.equal(error.message, "conflict: changed");
      assert.deepEqual(error.data, { revision: "sha256:abc" });
      return true;
    });
  });

  it("leaves any other failure as it was, and keeps the bridge to request and subscribe", async () => {
    const boom = new Error("boom");
    const bridge = withTypedRefusals(bridgeRefusing(boom));
    await assert.rejects(bridge.request("app.info", {}), (error: unknown) => error === boom);
    assert.deepEqual(Object.keys(bridge).sort(), ["request", "subscribe"]);
  });
});
