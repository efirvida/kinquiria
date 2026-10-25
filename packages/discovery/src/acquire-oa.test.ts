import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ASSET_MEDIA_TYPE } from "@gentle-science/library";
import { acquireFullText, CREDENTIAL_NAMES, type HttpClient, type HttpResponse } from "./index.js";

// #155: more lawful open-access locations. Responses are shaped from the providers' documentation.
const ELSEVIER = readFileSync(new URL("../src/elsevier-real.fixture.xml", import.meta.url));
const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
const NOW = () => new Date("2026-10-25T12:00:00Z");
const KEY = "key-0123456789";

type Route = (url: string, headers: Record<string, string>) => HttpResponse | undefined;
function http(
  route: Route,
  seen: { url: string; headers: Record<string, string> }[] = [],
): HttpClient {
  const answer = async (url: string, init?: { headers?: Readonly<Record<string, string>> }) => {
    const headers = { ...(init?.headers ?? {}) };
    seen.push({ url, headers });
    return route(url, headers) ?? { status: 404, headers: {}, body: "no route" };
  };
  return { get: answer, getBytes: answer };
}
const xml = (openaccess: string): HttpResponse => ({
  status: 200,
  headers: { "content-type": "text/xml" },
  body: ELSEVIER.toString("utf8").replace(
    "<openaccess>1</openaccess>",
    `<openaccess>${openaccess}</openaccess>`,
  ),
  bytes: Buffer.from(
    ELSEVIER.toString("utf8").replace(
      "<openaccess>1</openaccess>",
      `<openaccess>${openaccess}</openaccess>`,
    ),
  ),
});
const pdf = (status?: string): HttpResponse => ({
  status: 200,
  headers: { "content-type": "application/pdf", ...(status ? { "x-els-status": status } : {}) },
  body: "",
  bytes: PDF,
});
const elsevier =
  (pdfStatus?: string): Route =>
  (url, headers) => {
    if (!url.startsWith("https://api.elsevier.com/content/article/doi/")) return undefined;
    return headers.Accept === "application/pdf" ? pdf(pdfStatus) : xml("1");
  };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "acquire-oa-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("Elsevier PDF beside the open-access XML (#155)", () => {
  it("keeps the PDF as a companion of the XML only when x-els-status is OK", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const result = await acquireFullText({
      candidate: { doi: "10.1016/x" },
      libraryRoot: root,
      http: http(elsevier("OK"), seen),
      now: NOW,
      credentials: { SCOPUS_API_KEY: KEY },
    });
    assert.equal(result.asset?.mediaType, ASSET_MEDIA_TYPE.elsevierXml);
    assert.equal(result.companions?.length, 1);
    assert.equal(result.companions?.[0]?.mediaType, ASSET_MEDIA_TYPE.pdf);
    assert.ok(
      seen.some((s) => s.headers.Accept === "application/pdf" && s.headers["X-ELS-APIKey"] === KEY),
    );
    assert.ok(seen.every((s) => !s.url.includes(KEY)));
    assert.equal(JSON.stringify(result).includes(KEY), false);
  });

  it("never accepts an Elsevier PDF without x-els-status OK: a subscription preview is refused and said so", async () => {
    for (const status of ["WARNING - Unable to retrieve full text", undefined]) {
      const result = await acquireFullText({
        candidate: { doi: "10.1016/x" },
        libraryRoot: root,
        http: http(elsevier(status)),
        now: NOW,
        credentials: { SCOPUS_API_KEY: KEY },
      });
      assert.equal(result.asset?.mediaType, ASSET_MEDIA_TYPE.elsevierXml, "the XML is still kept");
      assert.equal(result.companions, undefined);
      const refused = result.attempts.find(
        (a) => a.source === "elsevier" && a.outcome === "not_open",
      );
      assert.ok(refused, JSON.stringify(result.attempts));
      assert.match(refused?.detail ?? "", /x-els-status/);
    }
  });
});

describe("CORE (#155)", () => {
  const core: Route = (url) => {
    if (url.startsWith("https://api.core.ac.uk/v3/search/works"))
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          totalHits: 1,
          results: [{ id: 1, doi: "10.1000/c", downloadUrl: "https://core.ac.uk/download/1.pdf" }],
        }),
      };
    if (url === "https://core.ac.uk/download/1.pdf") return pdf();
    return undefined;
  };

  it("is skipped, and says so, without a key", async () => {
    const result = await acquireFullText({
      candidate: { doi: "10.1000/c" },
      libraryRoot: root,
      http: http(core),
      now: NOW,
    });
    const skipped = result.attempts.find((a) => a.source === "core");
    assert.equal(skipped?.outcome, "skipped");
    assert.match(skipped?.detail ?? "", /CORE_API_KEY/);
    assert.ok(CREDENTIAL_NAMES.includes("CORE_API_KEY" as never));
  });

  it("with a key, is tried after the rest of the chain, with the key in a header, and its PDF is validated by bytes", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const result = await acquireFullText({
      candidate: { doi: "10.1000/c" },
      libraryRoot: root,
      http: http(core, seen),
      now: NOW,
      credentials: { CORE_API_KEY: KEY },
    });
    assert.equal(result.status, "stored");
    assert.equal(result.attempts.at(-1)?.source, "core");
    assert.equal(result.asset?.retrievedFrom, "https://core.ac.uk/download/1.pdf");
    const order = result.attempts.map((a) => a.source);
    assert.ok(order.indexOf("landing-page") < order.indexOf("core"), order.join(","));
    assert.equal(
      seen.find((s) => s.url.includes("api.core.ac.uk"))?.headers.Authorization,
      `Bearer ${KEY}`,
    );
    assert.ok(seen.every((s) => !s.url.includes(KEY)));
  });
});
