import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ingestProviderAtom, ingestProviderXml } from "@kinquiria/library";
import {
  arxiv,
  type Connector,
  CREDENTIAL_NAMES,
  ieee,
  parseQuery,
  pubmed,
  recordedHttp,
  runDiscovery,
  scopus,
  semanticScholar,
  wos,
} from "./index.js";

const q = (text: string) => parseQuery(text);
const url = (connector: Connector, text: string, options = {}) => {
  const t = connector.translate(q(text), options);
  assert.equal(t.status, "ok", t.status === "unsupported_query" ? t.reason : "");
  return new URL((t as unknown as { requests: string[] }).requests[0] as string);
};
const unsupported = (connector: Connector, text: string) =>
  connector.translate(q(text), {}).status === "unsupported_query";
const NOW = () => new Date("2026-10-24T12:00:00Z");
/** No test waits for what a server, or a second try, asks to wait. */
const clock = { now: () => NOW().getTime(), sleep: async () => {} };
const SECRET = "key-0123456789abcdef";

describe("arXiv", () => {
  it("renders fields, phrases, OR and ANDNOT in arXiv syntax with the date range", () => {
    const u = url(arxiv(), 'title:mesh AND ("finite element" OR fem) NOT linear', {
      limit: 7,
      yearFrom: 2015,
      yearTo: 2020,
    });
    assert.equal(u.hostname, "export.arxiv.org");
    assert.equal(u.searchParams.get("max_results"), "7");
    assert.equal(
      u.searchParams.get("search_query"),
      '((ti:mesh AND (all:"finite element" OR all:fem)) ANDNOT all:linear) AND submittedDate:[201501010000 TO 202012312359]',
    );
  });

  it("cannot express a negation with nothing positive to subtract from", () => {
    assert.ok(unsupported(arxiv(), "NOT linear"));
    assert.ok(unsupported(arxiv(), "a OR NOT b"));
  });

  it("needs no key and counts entries", () => {
    assert.equal(arxiv().auth, undefined);
    assert.equal(arxiv().count("<feed><entry>a</entry><entry>b</entry></feed>"), 2);
  });
});

describe("Semantic Scholar", () => {
  it("uses the bulk boolean syntax and the year range, and takes an optional key", () => {
    const u = url(semanticScholar(), '"finite element" AND (mesh OR grid) NOT linear', {
      yearFrom: 2015,
    });
    assert.equal(u.pathname, "/graph/v1/paper/search/bulk");
    assert.equal(u.searchParams.get("sort"), "citationCount:desc");
    assert.equal(u.searchParams.get("query"), '("finite element" + (mesh | grid) + -linear)');
    assert.equal(u.searchParams.get("year"), "2015-");
    assert.equal(
      u.searchParams.get("fields"),
      "title,year,venue,abstract,authors,externalIds,url,isOpenAccess,citationCount,fieldsOfStudy,publicationTypes,journal",
    );
    assert.deepEqual(semanticScholar().optionalAuth, ["SEMANTIC_SCHOLAR_API_KEY"]);
  });

  it("refuses fielded terms", () => assert.ok(unsupported(semanticScholar(), "title:mesh")));
});

describe("PubMed", () => {
  it("renders field tags and NOT, and asks esearch for JSON ids first", () => {
    const u = url(pubmed(), "title:mesh AND author:Zienkiewicz NOT linear", {
      limit: 20,
      yearFrom: 2010,
      yearTo: 2012,
    });
    assert.equal(u.pathname, "/entrez/eutils/esearch.fcgi");
    assert.equal(u.searchParams.get("term"), "((mesh[Title] AND Zienkiewicz[Author]) NOT linear)");
    assert.equal(u.searchParams.get("retmax"), "20");
    assert.equal(u.searchParams.get("mindate"), "2010");
    assert.equal(u.searchParams.get("maxdate"), "2012");
  });

  it("follows up with efetch XML for the ids found, and keeps only the records", () => {
    const connector = pubmed();
    const follow = connector.followUp?.(
      JSON.stringify({ esearchresult: { idlist: ["1", "2"] } }),
      "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?x=1",
    );
    assert.equal(new URL(follow?.[0] as string).pathname, "/entrez/eutils/efetch.fcgi");
    assert.equal(new URL(follow?.[0] as string).searchParams.get("id"), "1,2");
    assert.equal(
      connector.keep?.("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?x=1"),
      false,
    );
    assert.equal(
      connector.followUp?.(
        JSON.stringify({ esearchresult: { idlist: [] } }),
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?x=1",
      ),
      undefined,
    );
  });
});

describe("keyed providers", () => {
  it("IEEE: fielded boolean query, key added only when sending", () => {
    const connector = ieee();
    const t = connector.translate(q("title:mesh AND wireless"), { limit: 10, yearFrom: 2020 });
    assert.equal(t.status, "ok");
    const u = new URL((t as unknown as { requests: string[] }).requests[0] as string);
    assert.equal(u.searchParams.get("querytext"), '("Document Title":mesh AND wireless)');
    assert.equal(u.searchParams.get("start_year"), "2020");
    assert.equal(u.searchParams.has("apikey"), false);
    const sent = connector.authorize?.(u.toString(), { IEEE_XPLORE_API_KEY: SECRET });
    assert.equal(new URL(sent?.url as string).searchParams.get("apikey"), SECRET);
    assert.deepEqual(connector.auth, ["IEEE_XPLORE_API_KEY"]);
  });

  it("Scopus: TITLE-ABS-KEY by default, AND NOT, key in a header", () => {
    const connector = scopus();
    const u = url(connector, "mesh AND author:Zienkiewicz NOT linear", {
      limit: 100,
      yearFrom: 2015,
      yearTo: 2018,
    });
    assert.equal(
      u.searchParams.get("query"),
      "((TITLE-ABS-KEY(mesh) AND AUTHOR-NAME(Zienkiewicz)) AND NOT TITLE-ABS-KEY(linear))",
    );
    assert.equal(u.searchParams.get("count"), "25");
    assert.equal(u.searchParams.get("date"), "2015-2018");
    const sent = connector.authorize?.(u.toString(), { SCOPUS_API_KEY: SECRET });
    assert.equal(sent?.headers?.["X-ELS-APIKey"], SECRET);
    assert.equal(sent?.headers?.Accept, "application/json");
    assert.equal(sent?.url, u.toString());
  });

  it("Web of Science: topic and field tags, key in a header", () => {
    const connector = wos();
    const u = url(connector, "mesh AND title:adaptive", { yearFrom: 2019, yearTo: 2019 });
    assert.equal(u.searchParams.get("q"), "((TS=(mesh) AND TI=(adaptive)) AND PY=2019-2019)");
    assert.equal(
      connector.authorize?.(u.toString(), { WOS_API_KEY: SECRET })?.headers?.["X-ApiKey"],
      SECRET,
    );
  });

  it("every credential name a connector declares is a known credential name", () => {
    for (const connector of [arxiv(), semanticScholar(), pubmed(), ieee(), scopus(), wos()]) {
      for (const name of [...(connector.auth ?? []), ...(connector.optionalAuth ?? [])])
        assert.ok((CREDENTIAL_NAMES as readonly string[]).includes(name), name);
    }
  });
});

describe("runDiscovery with keys", () => {
  it("is unavailable without the key and makes no request", async () => {
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        return { status: 200, headers: {}, body: "{}" };
      },
    };
    const run = await runDiscovery({
      query: q("mesh"),
      connectors: [scopus()],
      http,
      now: NOW,
      clock,
      credentials: {},
    });
    assert.equal(run.coverage[0]?.status, "unavailable");
    assert.match(run.coverage[0]?.detail ?? "", /SCOPUS_API_KEY/);
    assert.equal(calls, 0);
  });

  it("sends the key but never records it, not even when the network error echoes the URL", async () => {
    const seen: string[] = [];
    const http = {
      get: async (u: string) => {
        seen.push(u);
        throw new Error(`connect failed for ${u}`);
      },
    };
    const run = await runDiscovery({
      query: q("mesh"),
      connectors: [ieee()],
      http,
      now: NOW,
      clock,
      credentials: { IEEE_XPLORE_API_KEY: SECRET },
    });
    assert.ok(seen[0]?.includes(SECRET), "the key must reach the request");
    assert.equal(JSON.stringify(run).includes(SECRET), false);
    assert.equal(run.coverage[0]?.status, "failed");
  });

  it("an optional key is used when present and not required when absent", async () => {
    const withKey: Record<string, string>[] = [];
    const http = {
      get: async (_u: string, init?: { headers?: Record<string, string> }) => {
        withKey.push(init?.headers ?? {});
        return { status: 200, headers: {}, body: JSON.stringify({ total: 0, data: [] }) };
      },
    };
    const none = await runDiscovery({
      query: q("mesh"),
      connectors: [semanticScholar()],
      http,
      now: NOW,
      clock,
      credentials: {},
    });
    assert.equal(none.coverage[0]?.status, "ok");
    await runDiscovery({
      query: q("mesh"),
      connectors: [semanticScholar()],
      http,
      now: NOW,
      clock,
      credentials: { SEMANTIC_SCHOLAR_API_KEY: SECRET },
    });
    assert.equal(withKey[1]?.["x-api-key"], SECRET);
    assert.equal(withKey[0]?.["x-api-key"], undefined);
  });

  it("PubMed runs esearch then efetch, keeping only the records payload", async () => {
    const http = recordedHttp({
      "eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi": {
        status: 200,
        headers: {},
        body: JSON.stringify({ esearchresult: { idlist: ["123"] } }),
      },
      "eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi": {
        status: 200,
        headers: {},
        body: "<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>123</PMID><Article><ArticleTitle>A trial.</ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>",
      },
    });
    const run = await runDiscovery({
      query: q("mesh"),
      connectors: [pubmed()],
      http,
      now: NOW,
      clock,
    });
    assert.equal(run.coverage[0]?.status, "ok");
    assert.equal(run.coverage[0]?.requests.length, 2);
    assert.equal(run.payloads.length, 1);
    assert.equal(
      ingestProviderXml(run.payloads[0]?.text ?? "", { provider: "pubmed" }).entries.length,
      1,
    );
  });

  it("arXiv and Semantic Scholar payloads feed the library adapters", async () => {
    const atom =
      '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2101.00001v1</id><published>2021-01-01T00:00:00Z</published><title>Meshes</title><author><name>Ada Lovelace</name></author></entry></feed>';
    const http = recordedHttp({ "export.arxiv.org": { status: 200, headers: {}, body: atom } });
    const run = await runDiscovery({
      query: q("mesh"),
      connectors: [arxiv()],
      http,
      now: NOW,
      clock,
    });
    assert.equal(run.coverage[0]?.returned, 1);
    assert.equal(
      ingestProviderAtom(run.payloads[0]?.text ?? "").entries[0]?.fields.title,
      "Meshes",
    );
  });
});
