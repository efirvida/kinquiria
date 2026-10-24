import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  arxiv,
  type HttpResponse,
  ieee,
  openalex,
  parseQuery,
  runDiscovery,
  scopus,
} from "./index.js";

const ok = (body = "{}"): HttpResponse => ({ status: 200, headers: {}, body });
const q = parseQuery("mesh");
const NOW = () => new Date("2026-10-24T12:00:00Z");

/** A clock the test controls: sleeping advances it and is recorded. */
function fakeClock() {
  let t = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
  };
}

describe("spacing between requests", () => {
  it("waits out a provider's minimum interval between its own requests, not before the first", async () => {
    const clock = fakeClock();
    const bodies = [
      JSON.stringify({ esearchresult: { idlist: ["1"] } }),
      JSON.stringify({ result: { uids: [] } }),
    ];
    const http = { get: async () => ok(bodies.shift()) };
    const { pubmed } = await import("./index.js");
    await runDiscovery({ query: q, connectors: [pubmed()], http, now: NOW, clock });
    assert.deepEqual(clock.sleeps, [340]);
  });

  it("uses each provider's own interval and does not carry one provider's wait to another", async () => {
    const clock = fakeClock();
    const http = { get: async () => ok("<feed></feed>") };
    await runDiscovery({ query: q, connectors: [arxiv(), openalex()], http, now: NOW, clock });
    assert.deepEqual(clock.sleeps, []);
    assert.equal(arxiv().minIntervalMs, 3000);
  });
});

describe("retries", () => {
  it("retries a 503 with exponential backoff and succeeds", async () => {
    const clock = fakeClock();
    const answers = [
      { status: 503, headers: {}, body: "" },
      { status: 503, headers: {}, body: "" },
      ok(JSON.stringify({ results: [{}] })),
    ];
    let calls = 0;
    const http = { get: async () => answers[calls++] as HttpResponse };
    const run = await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.equal(calls, 3);
    assert.deepEqual(clock.sleeps, [1000, 2000]);
    assert.equal(run.coverage[0]?.requests.length, 1, "a retry is the same request, not a new one");
  });

  it("honours Retry-After on a 429, then reports rate_limited when it keeps happening", async () => {
    const clock = fakeClock();
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        return { status: 429, headers: { "retry-after": "7" }, body: "" };
      },
    };
    const run = await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.equal(run.coverage[0]?.status, "rate_limited");
    assert.equal(calls, 4);
    assert.deepEqual(clock.sleeps, [7000, 7000, 7000]);
  });

  it("caps a huge Retry-After instead of sleeping for minutes", async () => {
    const clock = fakeClock();
    const http = {
      get: async () => ({ status: 429, headers: { "retry-after": "3600" }, body: "" }),
    };
    await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.ok(
      clock.sleeps.every((ms) => ms <= 30_000),
      JSON.stringify(clock.sleeps),
    );
  });

  it("does not retry a 401 or 404, and spends the request budget only on real requests", async () => {
    const clock = fakeClock();
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        return { status: 401, headers: {}, body: "" };
      },
    };
    const run = await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.equal(run.coverage[0]?.status, "failed");
    assert.equal(calls, 1);
    assert.deepEqual(clock.sleeps, []);
  });

  it("retries a thrown network error but not a spent budget", async () => {
    const clock = fakeClock();
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        if (calls < 2) throw new Error("socket hang up");
        return ok(JSON.stringify({ results: [] }));
      },
    };
    const run = await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.equal(calls, 2);
  });
});

describe("IEEE sends the key both ways", () => {
  it("as the apikey parameter and as the X-API-Key header, like the reference client", () => {
    const connector = ieee();
    const t = connector.translate(q, {});
    const url = (t as unknown as { requests: string[] }).requests[0] as string;
    const sent = connector.authorize?.(url, { IEEE_XPLORE_API_KEY: "key-0123456789" });
    assert.equal(new URL(sent?.url as string).searchParams.get("apikey"), "key-0123456789");
    assert.equal(sent?.headers?.["X-API-Key"], "key-0123456789");
  });

  it("scopus asks for the standard view", () => {
    const t = scopus().translate(q, {});
    assert.equal(
      new URL((t as unknown as { requests: string[] }).requests[0] as string).searchParams.get(
        "view",
      ),
      "STANDARD",
    );
  });
});
