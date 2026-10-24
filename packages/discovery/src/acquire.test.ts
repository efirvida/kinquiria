import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ASSET_MEDIA_TYPE, readAsset } from "@gentle-science/library";
import { acquireFullText, budgeted, type HttpResponse, recordedHttp } from "./index.js";

const ELSEVIER = readFileSync(new URL("../src/elsevier-real.fixture.xml", import.meta.url));
const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
const JATS = Buffer.from(
  '<?xml version="1.0"?><article><front><article-meta><title-group><article-title>T</article-title></title-group></article-meta></front><body><sec><title>I</title><p>Text.</p></sec></body></article>',
);
const HTML_PAYWALL = Buffer.from(
  "<!DOCTYPE html><html><body>Please log in to read this article</body></html>",
);

const bin = (bytes: Buffer, type = "application/pdf"): HttpResponse => ({
  status: 200,
  headers: { "content-type": type },
  body: "",
  bytes,
});
const json = (value: unknown): HttpResponse => ({
  status: 200,
  headers: {},
  body: JSON.stringify(value),
});
const html = (body: string): HttpResponse => ({
  status: 200,
  headers: { "content-type": "text/html" },
  body,
  bytes: Buffer.from(body),
});
const NOW = () => new Date("2026-10-24T12:00:00Z");

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "acquire-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (
  candidate: Parameters<typeof acquireFullText>[0]["candidate"],
  recordings: Record<string, HttpResponse>,
  extra: Record<string, unknown> = {},
) =>
  acquireFullText({
    candidate,
    libraryRoot: root,
    http: recordedHttp(recordings),
    now: NOW,
    ...extra,
  });

describe("acquireFullText", () => {
  it("stores a PDF from a metadata URL by content hash, with where and when it came from", async () => {
    const result = await run(
      { pdfUrls: ["https://repo.example.org/p.pdf"] },
      { "repo.example.org": bin(PDF) },
    );
    assert.equal(result.status, "stored");
    assert.equal(result.asset?.mediaType, ASSET_MEDIA_TYPE.pdf);
    assert.equal(result.asset?.retrievedFrom, "https://repo.example.org/p.pdf");
    assert.equal(result.asset?.retrievedAt, "2026-10-24T12:00:00.000Z");
    assert.deepEqual(readAsset(root, result.asset?.byteHash as string), PDF);
  });

  it("does not trust a content-type: HTML served as a PDF is rejected and nothing is stored", async () => {
    const result = await run(
      { pdfUrls: ["https://pub.example.com/x.pdf"] },
      { "pub.example.com": bin(HTML_PAYWALL) },
    );
    assert.equal(result.status, "not_found");
    assert.equal(result.attempts[0]?.outcome, "not_pdf");
    assert.throws(() => readdirSync(join(root, "library/blobs")), /ENOENT/);
  });

  it("accepts a real PDF served with the wrong content-type", async () => {
    const result = await run(
      { pdfUrls: ["https://repo.example.org/p"] },
      { "repo.example.org": bin(PDF, "application/octet-stream") },
    );
    assert.equal(result.status, "stored");
  });

  it("falls through the chain: metadata URL fails, arXiv is tried next", async () => {
    const result = await run(
      { arxiv: "2101.00001v2", pdfUrls: ["https://gone.example.org/p.pdf"] },
      {
        "gone.example.org": { status: 404, headers: {}, body: "" },
        "arxiv.org/pdf/2101.00001": bin(PDF),
      },
    );
    assert.equal(result.status, "stored");
    assert.deepEqual(
      result.attempts.map((a) => [a.source, a.outcome]),
      [
        ["metadata", "http_error"],
        ["arxiv", "stored"],
      ],
    );
    assert.equal(result.attempts[1]?.url, "https://arxiv.org/pdf/2101.00001v2");
  });

  it("asks Unpaywall for open-access locations only when a contact email is configured", async () => {
    const unpaywall = json({
      is_oa: true,
      best_oa_location: { url_for_pdf: "https://oa.example.org/a.pdf" },
      oa_locations: [{ url_for_pdf: "https://oa2.example.org/b.pdf" }],
    });
    const recordings = { "api.unpaywall.org": unpaywall, "oa.example.org": bin(PDF) };
    const none = await run({ doi: "10.1/aaa" }, recordings);
    assert.ok(
      none.attempts.some(
        (a) => a.source === "unpaywall" && a.outcome === "skipped" && /email/.test(a.detail ?? ""),
      ),
    );
    const withEmail = await run({ doi: "10.1/aaa" }, recordings, {
      contactEmail: "me@example.org",
    });
    assert.equal(withEmail.status, "stored");
    assert.ok(withEmail.attempts.some((a) => a.source === "unpaywall" && a.outcome === "stored"));
  });

  it("takes JATS full text from Europe PMC when the work is open access there", async () => {
    const search = json({ resultList: { result: [{ pmcid: "PMC123", isOpenAccess: "Y" }] } });
    const result = await run(
      { doi: "10.2/bbb" },
      {
        "www.ebi.ac.uk/europepmc/webservices/rest/search": search,
        "www.ebi.ac.uk/europepmc/webservices/rest/PMC123/fullTextXML": bin(JATS, "text/xml"),
      },
    );
    assert.equal(result.status, "stored");
    assert.equal(result.asset?.mediaType, ASSET_MEDIA_TYPE.jats);
    assert.equal(result.attempts.find((a) => a.outcome === "stored")?.source, "europepmc");
  });

  it("follows the citation_pdf_url of the DOI landing page, but never stores the landing page itself", async () => {
    const page = html(
      '<html><head><meta name="citation_pdf_url" content="https://pub.example.com/full.pdf"></head><body>Abstract only</body></html>',
    );
    const ok = await run({ doi: "10.3/ccc" }, { "doi.org": page, "pub.example.com": bin(PDF) });
    assert.equal(ok.status, "stored");
    const blobs = () =>
      readdirSync(join(root, "library/blobs"), { recursive: true, withFileTypes: true }).filter(
        (e) => e.isFile(),
      ).length;
    assert.equal(blobs(), 1);
    const noMeta = await run(
      { doi: "10.4/ddd" },
      { "doi.org": html("<html><body>Abstract only</body></html>") },
    );
    assert.equal(noMeta.status, "not_found");
    assert.equal(blobs(), 1, "the landing page was not stored");
  });

  it("identifies itself honestly and never impersonates a browser", async () => {
    const seen: (Record<string, string> | undefined)[] = [];
    const http = {
      get: async () => ({ status: 404, headers: {}, body: "" }),
      getBytes: async (_u: string, init?: { headers?: Record<string, string> }) => {
        seen.push(init?.headers);
        return { status: 404, headers: {}, body: "", bytes: Buffer.alloc(0) };
      },
    };
    await acquireFullText({
      candidate: { pdfUrls: ["https://x.example.org/p.pdf"] },
      libraryRoot: root,
      http,
      now: NOW,
    });
    assert.ok(seen.every((h) => h === undefined || !/mozilla|chrome/i.test(h["user-agent"] ?? "")));
  });

  it("reports every attempt made and stops at the request budget", async () => {
    const result = await acquireFullText({
      candidate: {
        arxiv: "2101.00001",
        pdfUrls: ["https://a.example.org/1.pdf", "https://b.example.org/2.pdf"],
      },
      libraryRoot: root,
      http: budgeted(recordedHttp({}), 1),
      now: NOW,
    });
    assert.equal(result.status, "budget_exhausted");
    assert.equal(result.attempts.length, 1, "the request the budget refused was never made");
    assert.equal(result.attempts[0]?.outcome, "http_error");
  });

  it("is idempotent: the same bytes are stored once and the second run says so", async () => {
    const first = await run(
      { pdfUrls: ["https://repo.example.org/p.pdf"] },
      { "repo.example.org": bin(PDF) },
    );
    const second = await run(
      { pdfUrls: ["https://repo.example.org/p.pdf"] },
      { "repo.example.org": bin(PDF) },
    );
    assert.equal(second.asset?.byteHash, first.asset?.byteHash);
    assert.equal(second.asset?.created, false);
  });

  it("refuses a URL that is not http(s), so a metadata field cannot point at a local file", async () => {
    const result = await run({ pdfUrls: ["file:///etc/passwd", "ftp://x.example.org/p.pdf"] }, {});
    assert.equal(result.status, "not_found");
    assert.deepEqual(
      result.attempts.map((a) => a.outcome),
      ["skipped", "skipped"],
    );
  });

  describe("publisher open-access APIs (keyed)", () => {
    const elsevier = (openaccess: string) => ({
      status: 200,
      headers: { "content-type": "text/xml" },
      body: ELSEVIER.toString("utf8").replace(
        "<openaccess>1</openaccess>",
        `<openaccess>${openaccess}</openaccess>`,
      ),
    });
    const springer = (html: string | undefined) =>
      json({
        records: html === undefined ? [] : [{ doi: "10.1007/x", title: "T", fullTextHtml: html }],
      });

    it("takes Elsevier's open-access full text with the key in a header, stored as XML", async () => {
      const seen: (Record<string, string> | undefined)[] = [];
      const urls: string[] = [];
      const base = recordedHttp({
        "api.elsevier.com/content/article/doi": elsevier("1"),
      });
      const http = {
        ...base,
        getBytes: async (u: string, init?: { headers?: Record<string, string> }) => {
          seen.push(init?.headers);
          urls.push(u);
          return (base.getBytes as (u: string) => Promise<HttpResponse>)(u);
        },
      };
      const result = await acquireFullText({
        candidate: { doi: "10.1016/x" },
        libraryRoot: root,
        http,
        now: NOW,
        credentials: { SCOPUS_API_KEY: "key-0123456789" },
      });
      assert.equal(result.status, "stored");
      assert.equal(result.asset?.mediaType, "application/x-elsevier-fulltext+xml");
      assert.equal(result.attempts.find((a) => a.outcome === "stored")?.source, "elsevier");
      assert.equal(seen.find((h) => h?.["X-ELS-APIKey"])?.["X-ELS-APIKey"], "key-0123456789");
      assert.equal(seen.find((h) => h?.["X-ELS-APIKey"])?.Accept, "text/xml");
      assert.ok(urls.every((u) => !u.includes("key-0123456789")));
      assert.equal(
        new URL(urls.find((u) => u.includes("api.elsevier.com")) as string).searchParams.get(
          "view",
        ),
        "FULL",
      );
      assert.equal(JSON.stringify(result).includes("key-0123456789"), false);
      assert.deepEqual(readAsset(root, result.asset?.byteHash as string), ELSEVIER);
    });

    it("does not store Elsevier text for an article that is not open access, or when the key is absent", async () => {
      const rec = {
        "api.elsevier.com/content/article/doi": elsevier("0"),
      };
      const closed = await run({ doi: "10.1016/x" }, rec, {
        credentials: { SCOPUS_API_KEY: "key-0123456789" },
      });
      assert.equal(closed.status, "not_found");
      assert.equal(closed.attempts.find((a) => a.source === "elsevier")?.outcome, "no_location");
      const keyless = await run({ doi: "10.1016/x" }, rec);
      assert.equal(keyless.attempts.find((a) => a.source === "elsevier")?.outcome, "skipped");
      assert.equal(JSON.stringify(closed).includes("key-0123456789"), false);
      assert.equal(closed.asset, undefined);
      assert.equal(keyless.status, "not_found");
      assert.equal(keyless.asset, undefined);
      assert.throws(() => readdirSync(join(root, "library/blobs")), /ENOENT/);
    });

    it("rejects malformed or unrelated Elsevier answers with a detail and stores nothing", async () => {
      for (const body of [
        "<html>Not an article</html>",
        JSON.stringify({
          "full-text-retrieval-response": {
            coredata: { openaccess: "1" },
            originalText: "Flat text",
          },
        }),
        ELSEVIER.toString().replace("</ce:para>", "</broken>"),
        ELSEVIER.toString().slice(0, -80),
      ]) {
        const result = await run(
          { doi: "10.1016/x" },
          {
            "api.elsevier.com/content/article/doi": { status: 200, headers: {}, body },
          },
          { credentials: { SCOPUS_API_KEY: "key-0123456789" } },
        );
        assert.equal(result.status, "not_found");
        assert.equal(result.asset, undefined);
        const attempt = result.attempts.find((a) => a.source === "elsevier");
        assert.equal(attempt?.outcome, "no_location");
        assert.match(attempt?.detail ?? "", /invalid Elsevier full-text XML/);
        assert.equal(JSON.stringify(result).includes("key-0123456789"), false);
        assert.throws(() => readdirSync(join(root, "library/blobs")), /ENOENT/);
      }
    });

    it("takes SpringerNature's open-access HTML with its key as a parameter that is not recorded in the attempt", async () => {
      const result = await run(
        { doi: "10.1007/x" },
        {
          "api.springernature.com/openaccess": springer(
            "<html><body><p>Open access body.</p></body></html>",
          ),
        },
        { credentials: { SPRINGER_OA_API_KEY: "key-0123456789" } },
      );
      assert.equal(result.status, "stored");
      assert.equal(result.asset?.mediaType, ASSET_MEDIA_TYPE.html);
      const attempt = result.attempts.find((a) => a.source === "springernature");
      assert.equal(JSON.stringify(result).includes("key-0123456789"), false);
      assert.equal(attempt?.outcome, "stored");
    });

    it("reports an API that returns no open-access record, and skips without a key", async () => {
      const none = await run(
        { doi: "10.1007/x" },
        { "api.springernature.com/openaccess": springer(undefined) },
        { credentials: { SPRINGER_OA_API_KEY: "key-0123456789" } },
      );
      assert.equal(
        none.attempts.find((a) => a.source === "springernature")?.outcome,
        "no_location",
      );
      assert.equal(
        (await run({ doi: "10.1007/x" }, {})).attempts.find((a) => a.source === "springernature")
          ?.outcome,
        "skipped",
      );
    });
  });
});
