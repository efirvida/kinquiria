import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { acquireFullText, type HttpResponse } from "./index.js";

const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
const DOI = "10.1016/j.example.2022.1";
const REPO_PDF = "https://repo.example/bitstream/a.pdf";
/** Real pages are documents: the bytes are recognised as HTML. */
const doc = (body: string) => `<!DOCTYPE html><html><head>${body}</head></html>`;
const CHECK = doc(
  `<title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/h"></script>`,
);
const bin = (bytes: Buffer): HttpResponse => ({ status: 200, headers: {}, body: "", bytes });
const page = (body: string, status = 200, headers: Record<string, string> = {}): HttpResponse => ({
  status,
  headers,
  body,
  bytes: Buffer.from(body),
});

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "acquire-check-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A web where `answer` serves addresses and every other request is 404. */
const web = (answer: (url: string, calls: Map<string, number>) => HttpResponse | undefined) => {
  const calls = new Map<string, number>();
  const serve = async (url: string) => {
    calls.set(url, (calls.get(url) ?? 0) + 1);
    return answer(url, calls) ?? page("", 404);
  };
  return { calls, http: { get: serve, getBytes: serve } };
};

describe("an open copy in a repository behind a robot check (U5)", () => {
  const scenario = (passes: boolean, refusal: () => HttpResponse) => {
    let passed = false;
    const asked: string[] = [];
    const { calls, http } = web((url) =>
      url === REPO_PDF ? (passed ? bin(PDF) : refusal()) : undefined,
    );
    const result = acquireFullText({
      candidate: { doi: DOI, pdfUrls: [REPO_PDF] },
      libraryRoot: root,
      http,
      onBlocked: async (url) => {
        asked.push(url);
        passed = passes;
        return passes;
      },
    });
    return { result, asked, calls };
  };
  const cloudflare = () => page(CHECK, 403, { "cf-mitigated": "challenge" });

  it("a PDF refused with a check asks the person, then is fetched again through the session and stored", async () => {
    const { result, asked, calls } = scenario(true, cloudflare);
    const done = await result;
    assert.equal(done.status, "stored");
    assert.equal(done.asset?.retrievedFrom, REPO_PDF);
    assert.deepEqual(asked, [REPO_PDF]);
    assert.equal(calls.get(REPO_PDF), 2);
  });

  it("a check page served with 200 in place of the PDF asks too", async () => {
    const { result, asked } = scenario(true, () => page(CHECK));
    assert.equal((await result).status, "stored");
    assert.deepEqual(asked, [REPO_PDF]);
  });

  it("without a pass the address stays blocked, is asked once and fetched once", async () => {
    const { result, asked, calls } = scenario(false, cloudflare);
    const done = await result;
    assert.notEqual(done.status, "stored");
    assert.deepEqual(asked, [REPO_PDF]);
    assert.equal(calls.get(REPO_PDF), 1);
    assert.ok(done.attempts.some((a) => a.url === REPO_PDF && a.outcome === "blocked"));
  });

  it("a plain refusal (a paywall or login, no check) is never offered to the person", async () => {
    const { result, asked } = scenario(true, () => page("Forbidden", 403));
    assert.notEqual((await result).status, "stored");
    assert.deepEqual(asked, []);
    const login = scenario(true, () => page("", 401));
    await login.result;
    assert.deepEqual(login.asked, []);
  });

  it("a repository's record page that shows a check asks the person and is read again", async () => {
    const RECORD = "https://repo.example/handle/1";
    let passed = false;
    const asked: string[] = [];
    const { http } = web((url) => {
      if (url.startsWith("https://api.openalex.org/"))
        return page(
          JSON.stringify({
            best_oa_location: {
              is_oa: true,
              landing_page_url: RECORD,
              source: { type: "repository" },
            },
            locations: [],
          }),
        );
      if (url === RECORD)
        return passed
          ? page(`<meta name="citation_pdf_url" content="${REPO_PDF}">`)
          : page(CHECK, 403, { "cf-mitigated": "challenge" });
      if (url === REPO_PDF) return passed ? bin(PDF) : undefined;
      return undefined;
    });
    const done = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http,
      onBlocked: async (url) => {
        asked.push(url);
        passed = true;
        return true;
      },
    });
    assert.equal(done.status, "stored");
    assert.ok(asked.includes(RECORD));
    assert.equal(asked.filter((url) => url === RECORD).length, 1);
  });
});

describe("an HTML answer where a file was expected is read once as a page (U6)", () => {
  const ARTICLE = "https://publisher.example/article/1";
  const run = (html: string, extra: Record<string, HttpResponse> = {}) => {
    const { calls, http } = web((url) => {
      if (url === ARTICLE) return page(doc(html));
      if (url === "https://publisher.example/real.pdf") return bin(PDF);
      return extra[url];
    });
    return {
      calls,
      result: acquireFullText({
        candidate: { doi: DOI, pdfUrls: [ARTICLE] },
        libraryRoot: root,
        http,
      }),
    };
  };

  it("a meta refresh to the PDF is followed and stored", async () => {
    const { result } = run(
      `<meta http-equiv="refresh" content="0; url=https://publisher.example/real.pdf">`,
    );
    const done = await result;
    assert.equal(done.status, "stored");
    assert.equal(done.asset?.retrievedFrom, "https://publisher.example/real.pdf");
  });

  it("a citation_pdf_url in the HTML is followed and stored", async () => {
    const { result } = run(`<meta name="citation_pdf_url" content="/real.pdf">`);
    assert.equal((await result).status, "stored");
  });

  it("a paywall page is not followed: recorded not_pdf", async () => {
    const { result, calls } = run(`<html><body>Buy this article for $35</body></html>`);
    const done = await result;
    assert.notEqual(done.status, "stored");
    assert.ok(done.attempts.some((a) => a.url === ARTICLE && a.outcome === "not_pdf"));
    assert.equal(calls.get("https://publisher.example/real.pdf"), undefined);
  });

  it("at most one hop: a redirect to another HTML page that redirects again is not followed", async () => {
    const B = "https://publisher.example/b";
    const { result, calls } = run(`<meta http-equiv="refresh" content="0; url=${B}">`, {
      [B]: page(
        doc(`<meta http-equiv="refresh" content="0; url=https://publisher.example/real.pdf">`),
      ),
    });
    const done = await result;
    assert.notEqual(done.status, "stored");
    assert.equal(calls.get(B), 1);
    assert.equal(calls.get("https://publisher.example/real.pdf"), undefined);
  });
});
