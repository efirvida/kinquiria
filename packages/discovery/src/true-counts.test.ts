import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  arxiv,
  type Connector,
  crossref,
  type DiscoveryProgress,
  type HttpResponse,
  ieee,
  openalex,
  parseQuery,
  pubmed,
  runDiscovery,
  scopus,
  semanticScholar,
  wos,
} from "./index.js";

const q = parseQuery("mesh");
const NOW = () => new Date("2026-10-24T12:00:00Z");
const ok = (body: string): HttpResponse => ({ status: 200, headers: {}, body });

function fakeClock(start = 0) {
  let t = start;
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

const requestsOf = (connector: Connector, text: string, options = {}) => {
  const t = connector.translate(parseQuery(text), options);
  assert.equal(t.status, "ok", t.status === "unsupported_query" ? t.reason : "");
  return (t as unknown as { requests: string[] }).requests;
};

describe("S1.1 total stated by the provider", () => {
  const cases: [string, Connector, string, number | undefined][] = [
    ["openalex", openalex(), JSON.stringify({ meta: { count: 1234 }, results: [{}] }), 1234],
    ["crossref", crossref(), JSON.stringify({ message: { "total-results": 77, items: [{}] } }), 77],
    ["semanticscholar", semanticScholar(), JSON.stringify({ total: 9, data: [{}] }), 9],
    ["ieee", ieee(), JSON.stringify({ total_records: 31, articles: [{}] }), 31],
    [
      "scopus",
      scopus(),
      JSON.stringify({ "search-results": { "opensearch:totalResults": "55", entry: [{}] } }),
      55,
    ],
    ["wos", wos(), JSON.stringify({ metadata: { total: 12 }, hits: [{}] }), 12],
    [
      "arxiv",
      arxiv(),
      '<feed><opensearch:totalResults xmlns:opensearch="x">4321</opensearch:totalResults><entry>x</entry></feed>',
      4321,
    ],
  ];
  for (const [name, connector, body, expected] of cases) {
    it(`${name} reads its total`, () => {
      assert.equal(connector.total?.(body, "https://x.test/?a=1"), expected);
    });
    it(`${name} leaves the total absent, never 0, when the body does not state it`, () => {
      assert.equal(connector.total?.("{}", "https://x.test/?a=1"), undefined);
      assert.equal(connector.total?.("not json", "https://x.test/?a=1"), undefined);
    });
  }

  it("pubmed reads the esearch count (a string) and not the efetch page", () => {
    const esearch = requestsOf(pubmed(), "mesh")[0] as string;
    assert.equal(
      pubmed().total?.(JSON.stringify({ esearchresult: { count: "812", idlist: ["1"] } }), esearch),
      812,
    );
    assert.equal(
      pubmed().total?.(
        "<PubmedArticleSet/>",
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?id=1",
      ),
      undefined,
    );
  });

  it("the coverage carries returned and total", async () => {
    const http = {
      get: async () => ok(JSON.stringify({ meta: { count: 500 }, results: [{}, {}] })),
    };
    const run = await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW });
    assert.equal(run.coverage[0]?.returned, 2);
    assert.equal(run.coverage[0]?.total, 500);
  });

  it("a provider that states nothing has no total key", async () => {
    const http = { get: async () => ok(JSON.stringify({ results: [{}] })) };
    const run = await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW });
    assert.equal("total" in (run.coverage[0] ?? {}), false);
  });

  it("returned is kept when a later page is rate limited", async () => {
    const clock = fakeClock();
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        if (calls === 1)
          return ok(
            JSON.stringify({
              meta: { count: 900 },
              results: Array.from({ length: 200 }, () => ({})),
            }),
          );
        return { status: 429, headers: {}, body: "" };
      },
    };
    const run = await runDiscovery({
      query: q,
      connectors: [openalex()],
      http,
      options: { limit: 400 },
      now: NOW,
      clock,
    });
    assert.equal(run.coverage[0]?.status, "rate_limited");
    assert.equal(run.coverage[0]?.returned, 200);
    assert.equal(run.coverage[0]?.total, 900);
  });

  it("returned is 0 for a provider that was never asked", async () => {
    const http = { get: async () => ok("{}") };
    const run = await runDiscovery({ query: q, connectors: [ieee()], http, now: NOW });
    assert.equal(run.coverage[0]?.status, "unavailable");
    assert.equal(run.coverage[0]?.returned, 0);
  });
});

describe("S1.2 OpenAlex fielded terms", () => {
  const filterOf = (text: string, options = {}) => {
    const url = new URL(requestsOf(openalex(), text, options)[0] as string);
    return { filter: url.searchParams.get("filter"), search: url.searchParams.get("search") };
  };

  it("a title term becomes title.search, with no free-text search", () => {
    assert.deepEqual(filterOf("title:mesh"), { filter: "title.search:mesh", search: null });
  });

  it("author, abstract and a phrase", () => {
    assert.equal(filterOf('author:"Jane Doe"').filter, 'raw_author_name.search:"Jane Doe"');
    assert.equal(filterOf("abstract:grid").filter, "abstract.search:grid");
  });

  it("an AND of fielded and plain terms becomes one filter for each", () => {
    const r = filterOf('title:mesh AND abstract:"finite element" AND flow', {
      yearFrom: 2020,
      yearTo: 2024,
    });
    assert.equal(
      r.filter,
      'title.search:mesh,abstract.search:"finite element",title_and_abstract.search:flow,publication_year:2020-2024',
    );
    assert.equal(r.search, null);
  });

  it("two terms of one field share one filter", () => {
    assert.equal(filterOf("title:a title:b").filter, "title.search:(a AND b)");
  });

  it("an OR inside one field stays in that field's filter", () => {
    assert.equal(filterOf("title:a OR title:b").filter, "title.search:(a OR b)");
  });

  it("the same word in title and abstract uses title_and_abstract.search", () => {
    assert.equal(filterOf("title:mesh OR abstract:mesh").filter, "title_and_abstract.search:mesh");
  });

  it("an OR across fields is refused and the reason names it", () => {
    const t = openalex().translate(parseQuery("title:mesh OR author:smith"), {});
    assert.equal(t.status, "unsupported_query");
    if (t.status === "unsupported_query") assert.match(t.reason, /title.*author/);
  });

  it("a fielded value with a comma is refused naming the construct", () => {
    const t = openalex().translate(parseQuery('title:"a, b"'), {});
    assert.equal(t.status, "unsupported_query");
    if (t.status === "unsupported_query") assert.match(t.reason, /comma/);
  });

  it("a query with no field is looked for in the title and the abstract", () => {
    assert.deepEqual(filterOf("a b"), {
      filter: "title_and_abstract.search:(a AND b)",
      search: null,
    });
  });

  it("what a filter cannot carry, or who asks for everything, searches the full text", () => {
    assert.deepEqual(filterOf('"a, b"'), { filter: null, search: '"a, b"' });
    const url = new URL(requestsOf(openalex({ within: "everything" }), "a b")[0] as string);
    assert.equal(url.searchParams.get("search"), "(a AND b)");
  });
});

describe("S1.3 PubMed pages past 200 ids", () => {
  it("asks the next esearch page with retstart and finishes within the request cap", async () => {
    const urls: string[] = [];
    const http = {
      get: async (u: string) => {
        urls.push(u);
        const url = new URL(u);
        if (u.includes("/esearch.fcgi")) {
          const start = Number(url.searchParams.get("retstart") ?? 0);
          const size = Number(url.searchParams.get("retmax"));
          const n = Math.max(0, Math.min(size, 450 - start));
          return ok(
            JSON.stringify({
              esearchresult: {
                count: "450",
                idlist: Array.from({ length: n }, (_, i) => String(start + i + 1)),
              },
            }),
          );
        }
        const ids = (url.searchParams.get("id") ?? "").split(",");
        return ok(
          `<PubmedArticleSet>${ids.map(() => "<PubmedArticle></PubmedArticle>").join("")}</PubmedArticleSet>`,
        );
      },
    };
    const run = await runDiscovery({
      query: q,
      connectors: [pubmed()],
      http,
      options: { limit: 450 },
      now: NOW,
      clock: fakeClock(),
    });
    const cov = run.coverage[0];
    assert.equal(cov?.status, "ok");
    assert.equal(cov?.returned, 450);
    assert.equal(cov?.total, 450);
    assert.ok((cov?.requests.length ?? 99) <= 6);
    const searches = urls.filter((u) => u.includes("/esearch.fcgi"));
    assert.deepEqual(
      searches.map((u) => new URL(u).searchParams.get("retstart")),
      [null, "200", "400"],
    );
    assert.equal(new URL(searches[2] as string).searchParams.get("retmax"), "50");
  });

  it("does not page when the first page already satisfies the limit", async () => {
    const urls: string[] = [];
    const http = {
      get: async (u: string) => {
        urls.push(u);
        if (u.includes("/esearch.fcgi"))
          return ok(JSON.stringify({ esearchresult: { count: "900", idlist: ["1", "2"] } }));
        return ok("<PubmedArticleSet><PubmedArticle/><PubmedArticle/></PubmedArticleSet>");
      },
    };
    await runDiscovery({
      query: q,
      connectors: [pubmed()],
      http,
      options: { limit: 2 },
      now: NOW,
      clock: fakeClock(),
    });
    assert.equal(urls.filter((u) => u.includes("/esearch.fcgi")).length, 1);
  });
});

describe("S1.4 providers asked concurrently", () => {
  it("both providers are in flight before either answers, and coverage keeps input order", async () => {
    let inFlight = 0;
    let peak = 0;
    const release: (() => void)[] = [];
    const http = {
      get: (u: string) =>
        new Promise<HttpResponse>((resolve) => {
          inFlight++;
          peak = Math.max(peak, inFlight);
          release.push(() => {
            inFlight--;
            resolve(ok(u.includes("openalex") ? '{"results":[{}]}' : '{"message":{"items":[]}}'));
          });
        }),
    };
    const running = runDiscovery({
      query: q,
      connectors: [openalex(), crossref()],
      http,
      now: NOW,
      clock: fakeClock(),
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(peak, 2);
    for (const r of release.reverse()) r();
    const run = await running;
    assert.deepEqual(
      run.coverage.map((c) => c.provider),
      ["openalex", "crossref"],
    );
  });

  it("one provider failing never stops another", async () => {
    const http = {
      get: async (u: string) => {
        if (u.includes("openalex")) throw new Error("boom");
        return ok('{"message":{"items":[{}]}}');
      },
    };
    const run = await runDiscovery({
      query: q,
      connectors: [openalex(), crossref()],
      http,
      now: NOW,
      clock: fakeClock(),
    });
    assert.equal(run.coverage[0]?.status, "failed");
    assert.equal(run.coverage[1]?.status, "ok");
    assert.equal(run.coverage[1]?.returned, 1);
  });

  it("two searches in a row respect a provider's interval (shared per host and clock)", async () => {
    const clock = fakeClock();
    const http = { get: async () => ok('{"results":[]}') };
    await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.deepEqual(clock.sleeps, []);
    await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.deepEqual(clock.sleeps, [150]);
  });

  it("two connectors on one host are spaced, not sent together", async () => {
    const clock = fakeClock();
    const http = { get: async () => ok('{"results":[]}') };
    const a = { ...openalex(), id: "a" };
    const b = { ...openalex(), id: "b" };
    await runDiscovery({ query: q, connectors: [a, b], http, now: NOW, clock });
    assert.deepEqual(clock.sleeps, [150]);
  });
});

describe("S1.5 progress and abort", () => {
  it("reports started, each page and finished per provider", async () => {
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        return ok(
          JSON.stringify({
            meta: { count: 300 },
            results: Array.from({ length: calls === 1 ? 200 : 100 }, () => ({})),
          }),
        );
      },
    };
    const events: DiscoveryProgress[] = [];
    await runDiscovery({
      query: q,
      connectors: [openalex()],
      http,
      options: { limit: 300 },
      now: NOW,
      clock: fakeClock(),
      onProgress: (e) => events.push(e),
    });
    assert.deepEqual(
      events.map((e) => e.kind),
      ["started", "page", "page", "finished"],
    );
    const pages = events.filter((e) => e.kind === "page");
    assert.deepEqual(
      pages.map((e) => [e.returned, e.total]),
      [
        [200, 300],
        [300, 300],
      ],
    );
    const last = events[3];
    assert.equal(last?.kind === "finished" ? last.status : "", "ok");
    assert.ok(events.every((e) => e.provider === "openalex"));
  });

  it("an unavailable provider still starts and finishes", async () => {
    const events: DiscoveryProgress[] = [];
    await runDiscovery({
      query: q,
      connectors: [ieee()],
      http: { get: async () => ok("{}") },
      now: NOW,
      onProgress: (e) => events.push(e),
    });
    assert.deepEqual(
      events.map((e) => e.kind),
      ["started", "finished"],
    );
  });

  it("a throwing listener never breaks the run", async () => {
    const run = await runDiscovery({
      query: q,
      connectors: [openalex()],
      http: { get: async () => ok('{"results":[{}]}') },
      now: NOW,
      onProgress: () => {
        throw new Error("listener");
      },
    });
    assert.equal(run.coverage[0]?.status, "ok");
  });

  it("an abort stops every provider", async () => {
    const controller = new AbortController();
    const seen: string[] = [];
    const http = {
      get: (u: string, init?: { signal?: AbortSignal }) =>
        new Promise<HttpResponse>((_resolve, reject) => {
          seen.push(u);
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    };
    const running = runDiscovery({
      query: q,
      connectors: [openalex(), crossref()],
      http,
      now: NOW,
      clock: fakeClock(),
      signal: controller.signal,
    });
    await new Promise((r) => setTimeout(r, 20));
    controller.abort();
    await assert.rejects(running);
    assert.equal(seen.length, 2);
  });
});

describe("S1.6 Retry-After as an HTTP date", () => {
  it("waits until the date, relative to the clock", async () => {
    const clock = fakeClock(Date.parse("2026-10-24T12:00:00Z"));
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        return calls < 2
          ? { status: 429, headers: { "retry-after": "Sat, 24 Oct 2026 12:00:09 GMT" }, body: "" }
          : ok('{"results":[]}');
      },
    };
    const run = await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.deepEqual(clock.sleeps, [9000]);
  });

  it("caps a far date and falls back to backoff for a date in the past", async () => {
    const clock = fakeClock(Date.parse("2026-10-24T12:00:00Z"));
    const heads = ["Sat, 24 Oct 2027 12:00:00 GMT", "Sat, 24 Oct 2020 12:00:00 GMT"];
    let calls = 0;
    const http = {
      get: async () => {
        const h = heads[calls++];
        return h === undefined
          ? ok('{"results":[]}')
          : { status: 429, headers: { "retry-after": h }, body: "" };
      },
    };
    await runDiscovery({ query: q, connectors: [openalex()], http, now: NOW, clock });
    assert.deepEqual(clock.sleeps, [30_000, 2000]);
  });
});
