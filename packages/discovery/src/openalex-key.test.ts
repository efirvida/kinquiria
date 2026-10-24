import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  CREDENTIAL_NAMES,
  envCredentials,
  openalex,
  parseQuery,
  recordedHttp,
  runDiscovery,
} from "./index.js";

const query = parseQuery("mesh");
const mailto = "reader@example.org";
const translated = () => {
  const translation = openalex({ mailto }).translate(query, {});
  assert.equal(translation.status, "ok");
  if (translation.status !== "ok") throw new Error("expected supported query");
  return translation.requests[0] as string;
};

// Dummy credentials are generated in memory, never read from the owner's environment.
describe("OpenAlex optional credential", () => {
  it("registers the credential in sorted order and resolves it from an environment", () => {
    const dummy = randomUUID();
    assert.ok((CREDENTIAL_NAMES as readonly string[]).includes("OPENALEX_API_KEY"));
    assert.deepEqual([...CREDENTIAL_NAMES], [...CREDENTIAL_NAMES].sort());
    const store = envCredentials({ OPENALEX_API_KEY: dummy });
    assert.ok(store.get("OPENALEX_API_KEY") === dummy);
    assert.deepEqual(store.names(), ["OPENALEX_API_KEY"]);
  });

  it("signs only when a credential is present and preserves unsigned mailto", () => {
    const connector = openalex({ mailto });
    const unsigned = translated();
    const dummy = randomUUID();
    assert.deepEqual(connector.optionalAuth, ["OPENALEX_API_KEY"]);
    assert.equal(connector.auth, undefined);
    assert.equal(new URL(unsigned).searchParams.has("api_key"), false);
    assert.equal(new URL(unsigned).searchParams.get("mailto"), mailto);
    assert.deepEqual(connector.authorize?.(unsigned, {}), { url: unsigned });
    const signed = connector.authorize?.(unsigned, { OPENALEX_API_KEY: dummy });
    assert.ok(signed !== undefined);
    assert.ok(new URL(signed.url).searchParams.get("api_key") === dummy);
    assert.equal(new URL(signed.url).searchParams.get("mailto"), mailto);
    assert.equal(translated(), unsigned);
  });

  for (const keyed of [false, true]) {
    it(`runs ${keyed ? "with" : "without"} a credential and records only unsigned requests`, async () => {
      const dummy = randomUUID();
      const seen: string[] = [];
      const recording = recordedHttp({
        "api.openalex.org": { status: 200, headers: {}, body: '{"results":[]}' },
      });
      const run = await runDiscovery({
        query,
        connectors: [openalex({ mailto })],
        credentials: keyed ? { OPENALEX_API_KEY: dummy } : {},
        http: {
          get: async (url, init) => {
            seen.push(url);
            return recording.get(url, init);
          },
        },
      });
      assert.equal(seen.length, 1);
      const sent = new URL(seen[0] as string);
      assert.ok(sent.searchParams.get("api_key") === (keyed ? dummy : null));
      assert.equal(sent.searchParams.get("mailto"), mailto);
      assert.equal(run.coverage[0]?.status, "ok");
      assert.equal(run.coverage[0]?.returned, 0);
      assert.deepEqual(run.coverage[0]?.requests, [translated()]);
      assert.equal(run.payloads[0]?.request, translated());
      assert.equal(JSON.stringify(run).includes(dummy), false);
    });
  }

  it("redacts an error that echoes the signed URL", async () => {
    const dummy = randomUUID();
    const seen: string[] = [];
    const run = await runDiscovery({
      query,
      connectors: [openalex({ mailto })],
      credentials: { OPENALEX_API_KEY: dummy },
      clock: { now: () => 0, sleep: async () => {} },
      http: {
        get: async (url) => {
          seen.push(url);
          throw new Error(`connect failed for ${url}`);
        },
      },
    });
    assert.equal(seen.length, 4);
    assert.ok(seen.every((url) => new URL(url).searchParams.get("api_key") === dummy));
    assert.equal(run.coverage[0]?.status, "failed");
    assert.equal(run.coverage[0]?.detail, `connect failed for ${translated()}&api_key=***`);
    assert.deepEqual(run.coverage[0]?.requests, [translated()]);
    assert.deepEqual(run.payloads, []);
    assert.equal(JSON.stringify(run).includes(dummy), false);
  });
});
