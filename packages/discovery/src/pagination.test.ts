import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  arxiv,
  type Connector,
  crossref,
  ieee,
  openalex,
  parseQuery,
  runDiscovery,
  scopus,
  semanticScholar,
  wos,
} from "./index.js";

const q = parseQuery("mesh");
const NOW = () => new Date("2026-10-24T12:00:00Z");
const clock = { now: () => 0, sleep: async () => {} };

/** Serve `total` records in pages, each page body built by `page(start, size, total)`. */
function paged(
  total: number,
  read: (url: URL) => { start: number; size: number },
  page: (start: number, count: number, total: number) => string,
) {
  const urls: string[] = [];
  return {
    urls,
    http: {
      get: async (u: string) => {
        urls.push(u);
        const { start, size } = read(new URL(u));
        const count = Math.max(0, Math.min(size, total - start));
        return { status: 200, headers: {}, body: page(start, count, total) };
      },
    },
  };
}
const fill = (count: number, make: (i: number) => unknown) =>
  Array.from({ length: count }, (_, i) => make(i));

const cases: [string, Connector, number, number, ReturnType<typeof paged>][] = [
  [
    "openalex",
    openalex(),
    450,
    3,
    paged(
      450,
      (u) => ({ start: (Number(u.searchParams.get("page") ?? 1) - 1) * 200, size: 200 }),
      (_s, c) => JSON.stringify({ results: fill(c, () => ({})) }),
    ),
  ],
  [
    "crossref",
    crossref(),
    450,
    1,
    paged(
      450,
      (u) => ({
        start: Number(u.searchParams.get("offset") ?? 0),
        size: Number(u.searchParams.get("rows")),
      }),
      (_s, c) => JSON.stringify({ message: { items: fill(c, () => ({})) } }),
    ),
  ],
  [
    "arxiv",
    arxiv(),
    450,
    3,
    paged(
      450,
      (u) => ({
        start: Number(u.searchParams.get("start")),
        size: Number(u.searchParams.get("max_results")),
      }),
      (_s, c) => `<feed>${"<entry>x</entry>".repeat(c)}</feed>`,
    ),
  ],
  [
    "scopus",
    scopus(),
    60,
    3,
    paged(
      60,
      (u) => ({
        start: Number(u.searchParams.get("start") ?? 0),
        size: Number(u.searchParams.get("count")),
      }),
      (_s, c) => JSON.stringify({ "search-results": { entry: fill(c, () => ({})) } }),
    ),
  ],
  [
    "wos",
    wos(),
    120,
    3,
    paged(
      120,
      (u) => ({
        start: (Number(u.searchParams.get("page") ?? 1) - 1) * 50,
        size: Number(u.searchParams.get("limit")),
      }),
      (_s, c) => JSON.stringify({ hits: fill(c, () => ({})) }),
    ),
  ],
  [
    "ieee",
    ieee(),
    450,
    3,
    paged(
      450,
      (u) => ({
        start: Number(u.searchParams.get("start_record") ?? 1) - 1,
        size: Number(u.searchParams.get("max_records")),
      }),
      (_s, c) => JSON.stringify({ articles: fill(c, () => ({})) }),
    ),
  ],
];

describe("pagination", () => {
  for (const [name, connector, total, minRequests, served] of cases) {
    it(`${name}: pages until the requested number is reached or the results run out`, async () => {
      const run = await runDiscovery({
        query: q,
        connectors: [connector],
        http: served.http,
        options: { limit: total },
        credentials: {
          SCOPUS_API_KEY: "key-0123456789",
          WOS_API_KEY: "key-0123456789",
          IEEE_XPLORE_API_KEY: "key-0123456789",
        },
        now: NOW,
        clock,
      });
      assert.equal(run.coverage[0]?.status, "ok", JSON.stringify(run.coverage[0]));
      assert.ok(
        run.coverage[0]?.returned === total || name === "crossref",
        `${name} returned ${run.coverage[0]?.returned}`,
      );
      assert.ok(served.urls.length >= minRequests, `${name} made ${served.urls.length} requests`);
      assert.equal(new Set(served.urls).size, served.urls.length, "no page is asked twice");
    });
  }

  it("does not ask for a second page when the first already holds what was requested", async () => {
    const served = paged(
      500,
      (u) => ({ start: 0, size: Number(u.searchParams.get("per-page")) }),
      (_s, c) => JSON.stringify({ results: fill(c, () => ({})) }),
    );
    await runDiscovery({
      query: q,
      connectors: [openalex()],
      http: served.http,
      options: { limit: 25 },
      now: NOW,
      clock,
    });
    assert.equal(served.urls.length, 1);
  });

  it("stops on a short page even when more were requested", async () => {
    const served = paged(
      30,
      (u) => ({ start: (Number(u.searchParams.get("page") ?? 1) - 1) * 200, size: 200 }),
      (_s, c) => JSON.stringify({ results: fill(c, () => ({})) }),
    );
    const run = await runDiscovery({
      query: q,
      connectors: [openalex()],
      http: served.http,
      options: { limit: 400 },
      now: NOW,
      clock,
    });
    assert.equal(served.urls.length, 1);
    assert.equal(run.coverage[0]?.returned, 30);
  });

  it("semantic scholar follows the continuation token it is given", async () => {
    const urls: string[] = [];
    const http = {
      get: async (u: string) => {
        urls.push(u);
        const token = new URL(u).searchParams.get("token");
        return {
          status: 200,
          headers: {},
          body: JSON.stringify(
            token
              ? { data: fill(40, () => ({})), next: null }
              : { data: fill(100, () => ({})), next: "TOKEN1" },
          ),
        };
      },
    };
    const run = await runDiscovery({
      query: q,
      connectors: [semanticScholar()],
      http,
      options: { limit: 140 },
      now: NOW,
      clock,
    });
    assert.equal(urls.length, 2);
    assert.equal(new URL(urls[1] as string).searchParams.get("token"), "TOKEN1");
    assert.equal(run.coverage[0]?.returned, 140);
  });

  it("the whole run still respects the per-connector request ceiling", async () => {
    const served = paged(
      100000,
      (u) => ({ start: (Number(u.searchParams.get("page") ?? 1) - 1) * 200, size: 200 }),
      (_s, c) => JSON.stringify({ results: fill(c, () => ({})) }),
    );
    await runDiscovery({
      query: q,
      connectors: [openalex()],
      http: served.http,
      options: { limit: 500 },
      now: NOW,
      clock,
    });
    assert.ok(served.urls.length <= 6);
  });
});
