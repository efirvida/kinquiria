import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ingestProviderJson } from "@kinquiria/library";
import {
  BudgetExceededError,
  budgeted,
  crossref,
  type HttpClient,
  type HttpResponse,
  ieee,
  openalex,
  parseQuery,
  recordedHttp,
  runDiscovery,
  scopus,
  wos,
} from "./index.js";

const OPENALEX_PAGE = JSON.stringify({
  meta: { count: 2 },
  results: [
    {
      id: "https://openalex.org/W1",
      display_name: "Mesh refinement",
      publication_year: 2019,
      doi: "https://doi.org/10.1/aaa",
      authorships: [{ author: { display_name: "Ada Lovelace" } }],
    },
    {
      id: "https://openalex.org/W2",
      display_name: "Adaptive FEM",
      publication_year: 2021,
      authorships: [],
    },
  ],
});
const CROSSREF_PAGE = JSON.stringify({
  message: {
    "total-results": 1,
    items: [
      {
        DOI: "10.1/aaa",
        title: ["Mesh refinement"],
        author: [{ given: "Ada", family: "Lovelace" }],
        issued: { "date-parts": [[2019]] },
      },
    ],
  },
});

const ok = (body: string): HttpResponse => ({ status: 200, headers: {}, body });
const NOW = () => new Date("2026-10-24T12:00:00Z");
/** Nobody waits here for what a server asks to wait; that the wait is kept is what resilience.test.ts checks. */
const clock = { now: () => NOW().getTime(), sleep: async () => {} };

describe("connector translation", () => {
  it("openalex passes boolean structure through and records the translation", () => {
    const t = openalex().translate(parseQuery('"finite element" AND (mesh OR grid) NOT linear'), {
      limit: 25,
      yearFrom: 2015,
      yearTo: 2020,
    });
    assert.equal(t.status, "ok");
    if (t.status !== "ok") return;
    const url = new URL(t.requests[0] as string);
    assert.equal(url.hostname, "api.openalex.org");
    assert.equal(
      url.searchParams.get("filter"),
      'title_and_abstract.search:("finite element" AND (mesh OR grid) AND NOT linear),publication_year:2015-2020',
    );
    assert.equal(url.searchParams.get("per-page"), "25");
  });

  it("crossref cannot express NOT or fields, so it refuses the whole query instead of approximating", () => {
    for (const text of ["a NOT b", "title:a", "(a OR b) NOT c", "a OR title:b"]) {
      const t = crossref().translate(parseQuery(text), {});
      assert.equal(t.status, "unsupported_query", text);
    }
    const t = crossref().translate(parseQuery('mesh "finite element"'), { limit: 5 });
    assert.equal(t.status, "ok");
  });

  it("crossref answers OR as several simple searches, each for its share of the records", () => {
    const asked = (text: string) => {
      const t = crossref().translate(parseQuery(text), { limit: 100, yearFrom: 2015 });
      return t.status !== "ok"
        ? t.status
        : t.requests.map((request) => {
            const { searchParams } = new URL(request);
            assert.equal(searchParams.get("filter"), "from-pub-date:2015");
            return `${searchParams.get("query.bibliographic")} ×${searchParams.get("rows")}`;
          });
    };
    assert.deepEqual(asked("a OR b"), ["a ×50", "b ×50"]);
    assert.deepEqual(asked('("cohesive zone" OR czm) AND fatigue AND (joint OR bond)'), [
      '"cohesive zone" fatigue joint ×25',
      '"cohesive zone" fatigue bond ×25',
      "czm fatigue joint ×25",
      "czm fatigue bond ×25",
    ]);
    // More than a run asks of one provider: refused, never cut.
    assert.equal(asked("(a OR b OR c OR d) AND (e OR f)"), "unsupported_query");
  });
});

describe("runDiscovery", () => {
  const query = parseQuery("mesh");

  it("asks crossref every part of an OR, keeps them all and states no total", async () => {
    const http = recordedHttp({ "api.crossref.org": ok(CROSSREF_PAGE) });
    const run = await runDiscovery({
      query: parseQuery("mesh OR grid"),
      connectors: [crossref()],
      http,
      now: NOW,
      clock,
      options: { limit: 2 },
    });
    const [coverage] = run.coverage;
    assert.equal(coverage?.status, "ok");
    assert.equal(coverage?.requests.length, 2);
    assert.equal(run.payloads.length, 2);
    assert.equal(coverage?.total, undefined);
  });

  it("collects payloads and records query, translation, date and per-provider coverage", async () => {
    const http = recordedHttp({
      "api.openalex.org": ok(OPENALEX_PAGE),
      "api.crossref.org": ok(CROSSREF_PAGE),
    });
    const run = await runDiscovery({
      query,
      connectors: [openalex(), crossref()],
      http,
      now: NOW,
      clock,
    });
    assert.equal(run.startedAt, "2026-10-24T12:00:00.000Z");
    assert.equal(run.exhaustive, false);
    assert.deepEqual(
      run.coverage.map((c) => [c.provider, c.status, c.returned]),
      [
        ["openalex", "ok", 2],
        ["crossref", "ok", 1],
      ],
    );
    assert.equal(run.payloads.length, 2);
    assert.match(run.coverage[0]?.requests[0] ?? "", /^https:\/\/api\.openalex\.org\/works\?/);
  });

  it("one provider failing is recorded and the others still complete", async () => {
    const http = recordedHttp({
      "api.openalex.org": { status: 503, headers: {}, body: "down" },
      "api.crossref.org": ok(CROSSREF_PAGE),
    });
    const run = await runDiscovery({
      query,
      connectors: [openalex(), crossref()],
      http,
      now: NOW,
      clock,
    });
    assert.deepEqual(
      run.coverage.map((c) => [c.provider, c.status]),
      [
        ["openalex", "failed"],
        ["crossref", "ok"],
      ],
    );
    assert.match(run.coverage[0]?.detail ?? "", /503/);
    assert.equal(run.payloads.length, 1);
  });

  it("reports rate limiting separately from failure", async () => {
    const http = recordedHttp({
      "api.openalex.org": { status: 429, headers: { "retry-after": "30" }, body: "" },
    });
    const run = await runDiscovery({ query, connectors: [openalex()], http, now: NOW, clock });
    assert.equal(run.coverage[0]?.status, "rate_limited");
  });

  it("a thrown network error is a failure of that provider, not of the run", async () => {
    const http: HttpClient = {
      get: async () => {
        throw new Error("socket hang up");
      },
    };
    const run = await runDiscovery({ query, connectors: [openalex()], http, now: NOW, clock });
    assert.equal(run.coverage[0]?.status, "failed");
    assert.match(run.coverage[0]?.detail ?? "", /socket hang up/);
  });

  it("an unsupported query is reported, not run, and makes no request", async () => {
    let calls = 0;
    const http: HttpClient = {
      get: async () => {
        calls++;
        return ok(CROSSREF_PAGE);
      },
    };
    const run = await runDiscovery({
      query: parseQuery("a NOT b"),
      connectors: [crossref()],
      http,
      now: NOW,
      clock,
    });
    assert.equal(run.coverage[0]?.status, "unsupported_query");
    assert.equal(calls, 0);
  });

  it("a connector that needs a key is unavailable without one and never reads it into the record", async () => {
    const keyed = { ...openalex(), id: "scopus-like", auth: ["SCOPUS_API_KEY"] };
    const run = await runDiscovery({
      query,
      connectors: [keyed],
      http: recordedHttp({}),
      now: NOW,
      clock,
      credentials: {},
    });
    assert.equal(run.coverage[0]?.status, "unavailable");
    assert.match(run.coverage[0]?.detail ?? "", /SCOPUS_API_KEY/);
  });

  it("stops at the request budget and says so, keeping what was collected", async () => {
    const http = budgeted(
      recordedHttp({
        "api.openalex.org": ok(OPENALEX_PAGE),
        "api.crossref.org": ok(CROSSREF_PAGE),
      }),
      1,
    );
    const run = await runDiscovery({
      query,
      connectors: [openalex(), crossref()],
      http,
      now: NOW,
      clock,
    });
    // Providers are asked at once now, so the one request goes to whichever asks first.
    assert.deepEqual(run.coverage.map((c) => c.status).sort(), ["budget_exhausted", "ok"]);
    assert.equal(run.payloads.length, 1);
    await assert.rejects(budgeted(recordedHttp({}), 0).get("https://x.test/"), BudgetExceededError);
  });

  it("payloads go straight into the library's provider ingestion", async () => {
    const http = recordedHttp({ "api.openalex.org": ok(OPENALEX_PAGE) });
    const run = await runDiscovery({ query, connectors: [openalex()], http, now: NOW, clock });
    const payload = run.payloads[0];
    const ingested = ingestProviderJson(payload?.text ?? "", { provider: "openalex" });
    assert.equal(ingested.entries.length, 2);
    assert.equal(ingested.entries[0]?.fields.title, "Mesh refinement");
  });
});

const query = parseQuery("mesh");

describe("ADR-0008 acceptance 2: a provider failing is declared in coverage and stops no other", () => {
  // The same rule is proved by "one provider failing is recorded and the others still complete".
  it("a thrown error of one provider leaves the other's payload and its own failed entry", async () => {
    const http: HttpClient = {
      async get(url) {
        if (url.includes("api.openalex.org")) throw new Error("socket closed");
        return ok(CROSSREF_PAGE);
      },
    };
    const run = await runDiscovery({
      query,
      connectors: [openalex(), crossref()],
      http,
      now: NOW,
      clock,
    });
    assert.deepEqual(
      run.coverage.map((c) => [c.provider, c.status]),
      [
        ["openalex", "failed"],
        ["crossref", "ok"],
      ],
    );
    assert.deepEqual(
      run.payloads.map((p) => p.provider),
      ["crossref"],
    );
  });
});

describe("live verification of a connector (ADR-0008 amendment, ADR-0047 decision 6)", () => {
  const KEYS = { SCOPUS_API_KEY: "k", IEEE_API_KEY: "k", WOS_API_KEY: "k" };

  it("a connector with only recorded-response tests says not verified live, as data, in its coverage entry", async () => {
    const run = await runDiscovery({
      query,
      connectors: [ieee(), wos()],
      http: recordedHttp({}),
      credentials: {},
      now: NOW,
      clock,
    });
    for (const entry of run.coverage) {
      assert.equal(entry.status, "unavailable");
      assert.deepEqual(entry.liveCheck, { status: "not_verified_live" });
    }
  });

  it("a connector with a recorded live run carries the date of that run", async () => {
    const run = await runDiscovery({
      query,
      connectors: [openalex(), scopus()],
      http: recordedHttp({
        "api.openalex.org": ok(OPENALEX_PAGE),
        "api.elsevier.com": ok(JSON.stringify({ "search-results": { entry: [] } })),
      }),
      credentials: KEYS,
      now: NOW,
      clock,
    });
    for (const entry of run.coverage)
      assert.deepEqual(entry.liveCheck, { status: "verified_live", date: "2026-10-24" });
  });

  it("only the providers the repository records as run live have a date", () => {
    assert.deepEqual(
      [openalex(), crossref(), ieee(), wos(), scopus()].map((c) => [c.id, c.verifiedLive]),
      [
        ["openalex", "2026-10-24"],
        ["crossref", "2026-10-24"],
        ["ieee", undefined],
        ["wos", undefined],
        ["scopus", "2026-10-24"],
      ],
    );
  });
});
