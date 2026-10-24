import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ingestProviderJson, ingestProviderXml } from "@gentle-science/library";
import {
  crossref,
  parseQuery,
  pubmed,
  recordedHttp,
  runDiscovery,
  scopus,
  semanticScholar,
} from "./index.js";

const query = parseQuery("mesh");
const fixture = readFileSync(new URL("../src/pubmed-real.fixture.xml", import.meta.url), "utf8");
const ok = (body: string) => ({ status: 200, headers: {}, body });
const clock = { now: () => 0, sleep: async () => {} };
const papers = (count: number, offset = 0) =>
  Array.from({ length: count }, (_, i) => ({
    paperId: `paper-${offset + i}`,
    title: `Paper ${offset + i}`,
    authors: [],
    year: 2023,
  }));

async function scholarRun(body: string, limit?: number) {
  return runDiscovery({
    query,
    connectors: [semanticScholar()],
    http: recordedHttp({ "api.semanticscholar.org": ok(body) }),
    ...(limit === undefined ? {} : { options: { limit } }),
    clock,
  });
}

const emptyScopus = JSON.stringify({
  "search-results": {
    "opensearch:totalResults": "0",
    entry: [{ "@_fa": "true", error: "Result set was empty" }],
  },
});

describe("live-provider regressions", () => {
  it("counts no Scopus results or next page for the empty-result placeholder", () => {
    const connector = scopus();
    assert.equal(connector.count(emptyScopus), 0);
    assert.equal(
      connector.nextPage?.(emptyScopus, "https://api.elsevier.com/content/search/scopus?count=1"),
      undefined,
    );
  });

  it("counts only Scopus entries without an error key", () => {
    const body = JSON.stringify({
      "search-results": {
        entry: [
          { "dc:title": "Real result" },
          { error: "Result set was empty" },
          { error: "" },
          { error: false },
        ],
      },
    });
    assert.equal(scopus().count(body), 1);
  });

  it("leaves non-Scopus bodies uncounted", () => {
    for (const body of ["not JSON", "null", "{}", '{"search-results":{}}', '{"entry":[]}']) {
      assert.equal(scopus().count(body), undefined, body);
    }
  });

  it("preserves real Scopus result counts and full-page pagination", () => {
    const body = JSON.stringify({ "search-results": { entry: [{ "dc:title": "Real result" }] } });
    const request = "https://api.elsevier.com/content/search/scopus?count=1";
    assert.equal(scopus().count(body), 1);
    assert.equal(scopus().nextPage?.(body, request), `${request}&start=1`);
  });

  it("records empty Scopus coverage without ingestible results", async () => {
    const run = await runDiscovery({
      query,
      connectors: [scopus()],
      credentials: { SCOPUS_API_KEY: "recorded-test-key" },
      options: { limit: 1 },
      http: recordedHttp({ "api.elsevier.com": ok(emptyScopus) }),
      clock,
    });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.equal(run.coverage[0]?.returned, 0);
    assert.equal(run.coverage[0]?.requests.length, 1);
    assert.equal(
      run.payloads.flatMap(
        (payload) => ingestProviderJson(payload.text, { provider: "scopus" }).entries,
      ).length,
      0,
    );
  });

  it("counts the real PubMed efetch fixture, including its DOCTYPE", () => {
    assert.equal(pubmed().count(fixture), 1);
    assert.equal(pubmed().count("<PubmedArticleSet></PubmedArticleSet>"), 0);
    assert.equal(
      pubmed().count("<PubmedArticleSet><PubmedArticle/><PubmedArticle/></PubmedArticleSet>"),
      2,
    );
  });

  it("does not count non-article-set bodies as PubMed records", () => {
    for (const body of [
      "not XML",
      '<!DOCTYPE PubmedArticleSet PUBLIC "x" "y"><ERROR>unavailable</ERROR>',
      "<PubmedArticleSetExtra><PubmedArticle/></PubmedArticleSetExtra>",
      JSON.stringify({ result: { uids: ["123"] } }),
    ]) {
      assert.equal(pubmed().count(body), undefined, body);
    }
  });

  it("records PubMed returned coverage over esearch and the real efetch answer", async () => {
    const run = await runDiscovery({
      query,
      connectors: [pubmed()],
      http: recordedHttp({
        "eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi": ok(
          JSON.stringify({ esearchresult: { idlist: ["36644212"] } }),
        ),
        "eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi": ok(fixture),
      }),
      clock,
    });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.equal(run.coverage[0]?.returned, 1);
    assert.equal(run.coverage[0]?.requests.length, 2);
    assert.equal(run.payloads.length, 1);
    assert.equal(run.payloads[0]?.text, fixture);
    assert.equal(ingestProviderXml(fixture, { provider: "pubmed" }).entries.length, 1);
  });

  for (const [label, limit, count, wanted] of [
    ["explicit limit", 5, 276, 5],
    ["default limit", undefined, 276, 25],
    ["MAX_WANTED cap", 1000, 1000, 500],
  ] as const) {
    it(`caps Semantic Scholar coverage and adapter-compatible payload at the ${label}`, async () => {
      const data = papers(count);
      const run = await scholarRun(JSON.stringify({ total: count, next: "more", data }), limit);
      assert.equal(run.coverage[0]?.status, "ok");
      assert.equal(run.coverage[0]?.returned, wanted);
      assert.equal(run.coverage[0]?.requests.length, 1);
      assert.equal(run.payloads.length, 1);
      const text = run.payloads[0]?.text ?? "";
      assert.deepEqual(JSON.parse(text), {
        total: count,
        next: "more",
        data: data.slice(0, wanted),
      });
      assert.equal(
        ingestProviderJson(text, { provider: "semanticscholar" }).entries.length,
        wanted,
      );
      assert.equal(new URL(run.coverage[0]?.requests[0] ?? "").searchParams.has("limit"), false);
    });
  }

  it("truncates a later Semantic Scholar page to the remaining allowance", async () => {
    const first = { total: 7, next: "page2", data: papers(3) };
    const second = { total: 7, data: papers(4, 3) };
    const requests: string[] = [];
    const run = await runDiscovery({
      query,
      connectors: [semanticScholar()],
      options: { limit: 5 },
      http: {
        get: async (url) => {
          requests.push(url);
          return ok(JSON.stringify(new URL(url).searchParams.has("token") ? second : first));
        },
      },
      clock,
    });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.equal(run.coverage[0]?.returned, 5);
    assert.equal(requests.length, 2);
    assert.equal(new URL(requests[1] ?? "").searchParams.get("token"), "page2");
    assert.equal(run.payloads.length, 2);
    assert.equal(run.payloads[0]?.text, JSON.stringify(first));
    assert.deepEqual(JSON.parse(run.payloads[1]?.text ?? ""), {
      ...second,
      data: second.data.slice(0, 2),
    });
    assert.equal(
      run.payloads.flatMap(
        (payload) => ingestProviderJson(payload.text, { provider: "semanticscholar" }).entries,
      ).length,
      5,
    );
  });

  it("preserves Semantic Scholar payload text at or below the limit", async () => {
    for (const count of [0, 4, 5]) {
      const body = JSON.stringify({ total: count, data: papers(count) }, null, 2);
      const run = await scholarRun(body, 5);
      assert.equal(run.coverage[0]?.status, "ok");
      assert.equal(run.coverage[0]?.returned, count);
      assert.equal(run.coverage[0]?.requests.length, 1);
      assert.equal(run.payloads.length, 1);
      assert.equal(run.payloads[0]?.text, body);
    }
  });

  it("leaves other connectors' kept payloads and counts unchanged", async () => {
    const body = JSON.stringify({ message: { items: [{ DOI: "10.1/a" }, { DOI: "10.1/b" }] } });
    const run = await runDiscovery({
      query,
      connectors: [crossref()],
      options: { limit: 1 },
      http: recordedHttp({ "api.crossref.org": ok(body) }),
      clock,
    });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.equal(run.coverage[0]?.returned, 2);
    assert.equal(run.coverage[0]?.requests.length, 1);
    assert.equal(run.payloads.length, 1);
    assert.equal(run.payloads[0]?.text, body);
  });
});
