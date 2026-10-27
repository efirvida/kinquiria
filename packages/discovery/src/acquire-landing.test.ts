import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { acquireFullText, type HttpResponse, type PageRenderer, recordedHttp } from "./index.js";

const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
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
const DOI = "10.5194/wes-11-2053-2026";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "acquire-landing-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (recordings: Record<string, HttpResponse>, renderer?: PageRenderer) =>
  acquireFullText({
    candidate: { doi: DOI },
    libraryRoot: root,
    http: recordedHttp(recordings),
    ...(renderer ? { renderer } : {}),
  });

describe("full text through the article's own pages (ADR-0028)", () => {
  it("takes the publisher's PDF from Crossref's link list", async () => {
    const result = await run({
      "api.crossref.org": json({
        message: {
          link: [{ URL: "https://publisher.example/a.pdf", "content-type": "application/pdf" }],
        },
      }),
      "publisher.example": bin(PDF),
    });
    assert.equal(result.status, "stored");
    assert.deepEqual(result.attempts.at(-1), {
      source: "crossref",
      url: "https://publisher.example/a.pdf",
      outcome: "stored",
    });
  });

  it("follows a redirect page to the article page and takes the PDF it advertises", async () => {
    const result = await run({
      "doi.org": page(
        `<meta http-equiv="refresh" content="0; url='https://journal.example/articles/11/'">`,
      ),
      "journal.example/articles/11/": page(
        `<meta content="https://journal.example/a.pdf" name="citation_pdf_url">`,
      ),
      "journal.example/a.pdf": bin(PDF),
    });
    assert.equal(result.status, "stored");
    assert.equal(result.asset?.retrievedFrom, "https://journal.example/a.pdf");
  });

  it("an anti-bot check is recorded as blocked with the address to open, and nothing more is tried there", async () => {
    const result = await run({
      "doi.org": page(
        `<title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/h"></script>`,
        403,
      ),
    });
    assert.equal(result.status, "not_found");
    const blocked = result.attempts.find((a) => a.outcome === "blocked");
    assert.ok(blocked);
    assert.equal(blocked.url, `https://doi.org/${DOI}`);
    assert.match(blocked.detail ?? "", /anti-bot check.*open it in your browser/);
  });

  it("a page that shows nothing to plain HTTP is rendered once, and the rendered page is read the same way", async () => {
    const seen: string[] = [];
    const renderer: PageRenderer = {
      async render(url) {
        seen.push(url);
        return {
          url: "https://journal.example/articles/11/",
          html: `<meta name="citation_pdf_url" content="/rendered.pdf">`,
        };
      },
    };
    const result = await run(
      {
        "doi.org": page("<html><body><div id=app></div></body></html>"),
        "journal.example/rendered.pdf": bin(PDF),
      },
      renderer,
    );
    assert.equal(result.status, "stored");
    assert.deepEqual(seen, [`https://doi.org/${DOI}`]);
    assert.equal(result.asset?.retrievedFrom, "https://journal.example/rendered.pdf");
    assert.ok(
      result.attempts.some((a) => a.source === "landing-page" && a.outcome === "no_location"),
    );
  });

  it("a browser that is shown the check stops too: it never waits it out or retries", async () => {
    let calls = 0;
    const renderer: PageRenderer = {
      async render(url) {
        calls++;
        return { url, html: `<title>Just a moment...</title>` };
      },
    };
    const result = await run({ "doi.org": page(`<TITLE>Access Denied</TITLE>`, 403) }, renderer);
    assert.equal(result.status, "not_found");
    assert.equal(calls, 1);
    assert.deepEqual(
      result.attempts.filter((a) => a.outcome === "blocked").map((a) => a.source),
      ["landing-page", "rendered-page"],
    );
  });
});
