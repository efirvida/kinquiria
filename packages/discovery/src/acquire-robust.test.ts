import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  acquireFullText,
  fetchHttp,
  type HttpClient,
  type HttpResponse,
  recordedHttp,
} from "./index.js";

// T4.8: open copies the publisher's own page does not give. Responses are shaped from live
// answers of OpenAlex, PMC and repository pages (2026-12-08), never fetched in tests.
const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
const DOI = "10.1016/j.renene.2024.122265";
const bin = (bytes: Buffer): HttpResponse => ({ status: 200, headers: {}, body: "", bytes });
const page = (body: string, status = 200): HttpResponse => ({
  status,
  headers: {},
  body,
  bytes: Buffer.from(body),
});
const json = (value: unknown): HttpResponse => ({
  status: 200,
  headers: {},
  body: JSON.stringify(value),
});
const status = (code: number): HttpResponse => ({ status: code, headers: {}, body: "" });
const CHECK = "<html><title>Just a moment...</title><body>_cf_chl_opt</body></html>";

const copy = (
  fields: Record<string, unknown> & { type?: string; pdf?: string | null; page?: string },
) => ({
  is_oa: true,
  pdf_url: fields.pdf ?? null,
  landing_page_url: fields.page ?? null,
  version: fields.version ?? "publishedVersion",
  source: { type: fields.type ?? "repository" },
});
const openalexWork = (...copies: unknown[]) =>
  json({ best_oa_location: copies[0], locations: copies });

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "acquire-robust-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Records every request (url and headers) and answers from the recordings. */
function spy(recordings: Record<string, HttpResponse>) {
  const inner = recordedHttp(recordings);
  const seen: { url: string; headers: Readonly<Record<string, string>> }[] = [];
  const client: HttpClient = {
    get: (url, init) => {
      seen.push({ url, headers: init?.headers ?? {} });
      return inner.get(url, init);
    },
    getBytes: (url, init) => {
      seen.push({ url, headers: init?.headers ?? {} });
      return (inner.getBytes as NonNullable<HttpClient["getBytes"]>)(url, init);
    },
  };
  return { client, seen };
}

const run = (
  recordings: Record<string, HttpResponse>,
  more: { doi?: string | null; credentials?: Record<string, string>; contactEmail?: string } = {},
) => {
  const { client, seen } = spy(recordings);
  const result = acquireFullText({
    candidate: more.doi === null ? {} : { doi: more.doi ?? DOI },
    libraryRoot: root,
    http: client,
    ...(more.credentials ? { credentials: more.credentials } : {}),
    ...(more.contactEmail ? { contactEmail: more.contactEmail } : {}),
  });
  return result.then((r) => ({ result: r, seen }));
};

describe("OpenAlex's open copies (T4.8)", () => {
  it("stores a repository copy when the publisher's page is behind a check", async () => {
    const { result } = await run({
      "api.openalex.org": openalexWork(
        copy({ type: "journal", page: `https://doi.org/${DOI}`, version: "publishedVersion" }),
        copy({ pdf: "https://repo.example/files/a.pdf", version: "acceptedVersion" }),
      ),
      "repo.example": bin(PDF),
      "doi.org": page(CHECK, 403),
    });
    assert.equal(result.status, "stored");
    assert.equal(result.asset?.retrievedFrom, "https://repo.example/files/a.pdf");
    assert.equal(result.asset?.version, "accepted");
    const stored = result.attempts.at(-1);
    assert.deepEqual(stored, {
      source: "openalex",
      url: "https://repo.example/files/a.pdf",
      outcome: "stored",
      detail: "accepted version",
    });
    // The publisher's own page was blocked first, and that did not end the search.
    assert.equal(result.attempts.find((a) => a.source === "landing-page")?.outcome, "blocked");
  });

  it("tries a direct PDF, then repository pages, then the publisher's page, the published version first", async () => {
    const { seen } = await run({
      "api.openalex.org": openalexWork(
        copy({ type: "journal", page: "https://publisher.example/article" }),
        copy({ page: "https://repo-b.example/record/2", version: "submittedVersion" }),
        copy({ page: "https://repo-a.example/record/1", version: "acceptedVersion" }),
        copy({ pdf: "https://repo-c.example/x.pdf", version: "submittedVersion" }),
        copy({ pdf: "https://repo-d.example/y.pdf", version: "publishedVersion" }),
      ),
    });
    const order = seen
      .map((s) => new URL(s.url).hostname)
      .filter((h) => h.startsWith("repo") || h === "publisher.example");
    assert.deepEqual(order, [
      "repo-d.example",
      "publisher.example",
      "repo-c.example",
      "repo-a.example",
      "repo-b.example",
    ]);
  });

  it("prefers the published version the DOI's own page gives over a repository preprint", async () => {
    const { result } = await run({
      "api.openalex.org": openalexWork(
        copy({ pdf: "https://repo.example/pre.pdf", version: "submittedVersion" }),
      ),
      "doi.org": page(`<meta name="citation_pdf_url" content="https://journal.example/a.pdf">`),
      "journal.example": bin(PDF),
    });
    assert.equal(result.asset?.retrievedFrom, "https://journal.example/a.pdf");
    assert.equal(
      result.attempts.some((a) => a.url === "https://repo.example/pre.pdf"),
      false,
    );
  });

  it("names a Cloudflare challenge as such and goes on", async () => {
    const challenge: HttpResponse = {
      status: 403,
      headers: { "cf-mitigated": "challenge" },
      body: "<!DOCTYPE html>",
    };
    const { result } = await run({
      "api.openalex.org": openalexWork(
        copy({ pdf: "https://repo.example/a.pdf" }),
        copy({ pdf: "https://repo2.example/a.pdf", version: "acceptedVersion" }),
      ),
      "repo.example": challenge,
      "repo2.example": bin(PDF),
    });
    assert.equal(result.status, "stored");
    const first = result.attempts.find((a) => a.url === "https://repo.example/a.pdf");
    assert.equal(first?.outcome, "blocked");
    assert.match(first?.detail ?? "", /anti-bot check \(Cloudflare\)/);
  });

  it("records every blocked or failed location and ends not_found, listing each", async () => {
    const { result } = await run({
      "api.openalex.org": openalexWork(
        copy({ pdf: "https://repo.example/a.pdf" }),
        copy({ type: "journal", pdf: "https://publisher.example/a.pdf" }),
        copy({ page: "https://other.example/record" }),
      ),
      "repo.example": status(403),
      "publisher.example": page(CHECK),
      "other.example": page("<html><body>a record</body></html>"),
      "doi.org": page(CHECK, 403),
    });
    assert.equal(result.status, "not_found");
    const by = (url: string) => result.attempts.find((a) => a.url === url);
    assert.equal(by("https://repo.example/a.pdf")?.outcome, "blocked");
    assert.match(by("https://repo.example/a.pdf")?.detail ?? "", /HTTP 403/);
    assert.equal(by("https://publisher.example/a.pdf")?.outcome, "blocked");
    assert.equal(by("https://other.example/record")?.outcome, "no_location");
    assert.equal(by(`https://doi.org/${DOI}`)?.outcome, "blocked");
  });

  it("records an OpenAlex error and goes on to the next source", async () => {
    const { result } = await run({
      "api.openalex.org": status(500),
      "doi.org": page(`<meta name="citation_pdf_url" content="https://journal.example/a.pdf">`),
      "journal.example": bin(PDF),
    });
    assert.equal(result.status, "stored");
    const failed = result.attempts.find((a) => a.source === "openalex");
    assert.equal(failed?.outcome, "http_error");
    assert.equal(failed?.detail, "HTTP 500");
  });

  it("reads a repository page's citation_pdf_url", async () => {
    const { result } = await run({
      "api.openalex.org": openalexWork(copy({ page: "https://repo.example/en/publications/1" })),
      "repo.example/en": page(
        `<meta name="citation_pdf_url" content="https://repo.example/files/478312919/main.pdf">`,
      ),
      "repo.example/files": bin(PDF),
    });
    assert.equal(result.status, "stored");
    assert.equal(result.asset?.retrievedFrom, "https://repo.example/files/478312919/main.pdf");
  });

  it("falls back to a same-host .pdf link on a repository page, never another host's", async () => {
    const html = `<a href="https://elsewhere.example/ad.pdf">ad</a>
      <a href="/bitstream/handle/1/2/paper.pdf?sequence=1">paper</a>`;
    const { result, seen } = await run({
      "api.openalex.org": openalexWork(copy({ page: "https://repo.example/handle/1/2" })),
      "repo.example/handle": page(html),
      "repo.example/bitstream": bin(PDF),
    });
    assert.equal(result.status, "stored");
    assert.equal(
      result.asset?.retrievedFrom,
      "https://repo.example/bitstream/handle/1/2/paper.pdf?sequence=1",
    );
    assert.equal(
      seen.some((s) => s.url.startsWith("https://elsewhere.example")),
      false,
    );
  });

  it("does not take a publisher's DOI page's .pdf anchors for the article", async () => {
    const { result } = await run({
      "api.openalex.org": status(404),
      "doi.org": page(`<a href="/supplement.pdf">supplement</a>`),
    });
    assert.equal(result.status, "not_found");
  });

  it("sends a key as the connector does and never records it", async () => {
    const { result, seen } = await run(
      { "api.openalex.org": status(404) },
      { credentials: { OPENALEX_API_KEY: "secret-key-123" } },
    );
    assert.ok(seen.some((s) => s.url.includes("api_key=secret-key-123")));
    assert.equal(JSON.stringify(result.attempts).includes("secret-key-123"), false);
  });

  it("skips every DOI-based source without a DOI and asks nothing", async () => {
    const { result, seen } = await run({}, { doi: null });
    assert.equal(result.status, "not_found");
    assert.deepEqual(seen, []);
    assert.deepEqual(result.attempts, []);
  });
});

describe("PubMed Central's open-access service (T4.8)", () => {
  const EUROPEPMC = {
    resultList: { result: [{ pmcid: "PMC123", isOpenAccess: "Y" }] },
  };
  it("takes the PDF it lists when Europe PMC's JATS is not served", async () => {
    const { result } = await run({
      "www.ebi.ac.uk/europepmc/webservices/rest/search": json(EUROPEPMC),
      "www.ebi.ac.uk/europepmc/webservices/rest/PMC123": status(404),
      "www.ncbi.nlm.nih.gov/pmc/utils/oa": page(
        `<OA><records><record id="PMC123"><link format="tgz" href="ftp://ftp.ncbi.nlm.nih.gov/pub/pmc/a.tar.gz"/><link format="pdf" href="ftp://ftp.ncbi.nlm.nih.gov/pub/pmc/oa_pdf/a.pdf"/></record></records></OA>`,
      ),
      "ftp.ncbi.nlm.nih.gov": bin(PDF),
    });
    assert.equal(result.status, "stored");
    assert.deepEqual(result.attempts.at(-1), {
      source: "pmc",
      url: "https://ftp.ncbi.nlm.nih.gov/pub/pmc/oa_pdf/a.pdf",
      outcome: "stored",
    });
  });

  it("says when the service offers only a tgz package", async () => {
    const { result } = await run({
      "www.ebi.ac.uk/europepmc/webservices/rest/search": json(EUROPEPMC),
      "www.ncbi.nlm.nih.gov/pmc/utils/oa": page(
        `<OA><records><record id="PMC123"><link format="tgz" href="ftp://ftp.ncbi.nlm.nih.gov/pub/pmc/a.tar.gz"/></record></records></OA>`,
      ),
    });
    const attempt = result.attempts.find((a) => a.source === "pmc");
    assert.equal(attempt?.outcome, "no_location");
    assert.match(attempt?.detail ?? "", /tgz/);
  });
});

describe("what a request asks for (T4.8)", () => {
  it("sends the PDF/XML Accept header on file requests only", async () => {
    const { seen } = await run({
      "api.openalex.org": openalexWork(copy({ pdf: "https://repo.example/a.pdf" })),
      "repo.example": bin(PDF),
    });
    const accept = (host: string) =>
      seen.find((s) => new URL(s.url).hostname === host)?.headers.accept;
    assert.equal(accept("repo.example"), "application/pdf,application/xml;q=0.9,*/*;q=0.8");
    assert.equal(accept("api.openalex.org"), undefined);
    assert.equal(accept("api.crossref.org"), undefined);
  });
});

describe("the real client (T4.8)", () => {
  type Call = { url: string; headers: Record<string, string> };
  function fake(answer: (url: URL, headers: Record<string, string>) => Response) {
    const calls: Call[] = [];
    const impl = (async (input: URL | string, init?: RequestInit) => {
      const url = new URL(input);
      const headers = Object.fromEntries(new Headers(init?.headers));
      calls.push({ url: url.toString(), headers });
      return answer(url, headers);
    }) as typeof fetch;
    return { calls, http: fetchHttp({ fetch: impl, userAgent: "kinquiria test" }) };
  }
  const redirect = (to: string, ...cookies: string[]) => {
    const headers = new Headers({ location: to });
    for (const cookie of cookies) headers.append("set-cookie", cookie);
    return new Response(null, { status: 302, headers });
  };

  it("returns a session cookie to the host that set it along a redirect chain", async () => {
    const { calls, http } = fake((url, headers) =>
      url.pathname === "/start"
        ? redirect("/check", "sid=abc; Path=/; HttpOnly")
        : url.pathname === "/check"
          ? headers.cookie === "sid=abc"
            ? redirect("/file")
            : new Response("denied", { status: 403 })
          : new Response("ok"),
    );
    const response = await http.get("https://a.example/start");
    assert.equal(response.body, "ok");
    assert.equal(response.url, "https://a.example/file");
    assert.equal(calls[1]?.headers.cookie, "sid=abc");
  });

  it("never offers a cookie to another host, and drops a key on a cross-host redirect", async () => {
    const { calls, http } = fake((url) =>
      url.host === "a.example"
        ? redirect("https://b.example/x", "sid=abc; Path=/; Domain=example")
        : new Response("ok"),
    );
    await http.get("https://a.example/start", { headers: { "X-Key": "k", accept: "text/html" } });
    const b = calls.find((c) => c.url.startsWith("https://b.example"));
    assert.equal(b?.headers.cookie, undefined);
    assert.equal(b?.headers["x-key"], undefined);
    assert.equal(b?.headers.accept, "text/html");
    assert.equal(b?.headers["user-agent"], "kinquiria test");
    assert.equal(calls[0]?.headers["x-key"], "k");
    // A later request to the first host still gets its own cookie.
    await http.get("https://a.example/again");
    assert.equal(calls.at(-2)?.headers.cookie, "sid=abc");
  });

  it("gives the cookie of a domain to its other hosts, as the page of sessions of a publisher needs", async () => {
    // As link.springer.com and idp.springer.com do: the file is served only with the cookie the other host set.
    const { calls, http } = fake((url, headers) =>
      url.host === "idp.press.example"
        ? redirect(
            "https://link.press.example/file.pdf",
            "session=s; Domain=.press.example; Path=/",
          )
        : headers.cookie === "session=s"
          ? new Response("file")
          : redirect("https://idp.press.example/authorize"),
    );
    assert.equal((await http.get("https://link.press.example/file.pdf")).body, "file");
    assert.equal(calls.length, 3);
    await http.get("https://press.example.other/").catch(() => undefined);
    assert.equal(calls[3]?.headers.cookie, undefined);
  });

  it("takes no cookie for a domain that is not the host's, nor for one that many owners share", async () => {
    const { calls, http } = fake((url) => {
      const headers = new Headers();
      if (url.host === "a.co.uk") {
        headers.append("set-cookie", "shared=1; Domain=co.uk");
        headers.append("set-cookie", "foreign=1; Domain=b.co.uk");
      }
      return new Response("ok", { headers });
    });
    for (const host of ["a.co.uk", "b.co.uk", "a.co.uk"]) await http.get(`https://${host}/`);
    assert.equal(calls[1]?.headers.cookie, undefined);
    // It stays with the host that set it.
    assert.equal(calls[2]?.headers.cookie, "shared=1");
  });

  it("follows at most ten redirects", async () => {
    const { calls, http } = fake((url) => redirect(`/${Number(url.pathname.slice(1) || 0) + 1}`));
    await assert.rejects(http.get("https://a.example/"), /more than 10 redirects/);
    assert.equal(calls.length, 11);
  });

  it("does not pose as a browser", async () => {
    const { calls, http } = fake(() => new Response("ok"));
    await http.get("https://a.example/");
    assert.equal(calls[0]?.headers["user-agent"], "kinquiria test");
    assert.equal(calls[0]?.headers["accept-language"], undefined);
  });
});
