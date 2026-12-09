import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { acquireFullText, type HttpResponse, type LoadedProfile, SitePacer } from "./index.js";

const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
const bin = (bytes: Buffer): HttpResponse => ({ status: 200, headers: {}, body: "", bytes });
const page = (body: string, status = 200, url?: string): HttpResponse => ({
  status,
  headers: {},
  body,
  bytes: Buffer.from(body),
  ...(url ? { url } : {}),
});
const CHECK = `<title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/h"></script>`;

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "acquire-profile-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const wiley: LoadedProfile = {
  id: "wiley",
  name: "Wiley",
  version: 2,
  verified: null,
  origin: "user",
  doiPrefixes: ["10.1002"],
  hosts: ["onlinelibrary.wiley.com"],
  fullText: [
    { url: "https://onlinelibrary.wiley.com/doi/pdfdirect/{doi}?download=true", expect: "pdf" },
  ],
  checks: true,
};
const tag = { id: "wiley", origin: "user", version: 2 };
const DOI = "10.1002/abc.123";

/** A client that answers by URL and keeps the order of what was asked. */
const web = (answers: Record<string, (n: number) => HttpResponse>) => {
  const asked: string[] = [];
  const counts = new Map<string, number>();
  const answer = (url: string): HttpResponse => {
    asked.push(url);
    const key = Object.keys(answers).find((k) => url.includes(k));
    if (key === undefined) return page("no recording", 404);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return (answers[key] as (n: number) => HttpResponse)(n);
  };
  return {
    asked,
    http: {
      get: async (url: string) => answer(url),
      getBytes: async (url: string) => {
        const r = answer(url);
        return { ...r, bytes: r.bytes ?? Buffer.from(r.body) };
      },
    },
  };
};

describe("a matched work's profile addresses come before the generic landing step (ADR-0070)", () => {
  it("stores the PDF from the profile's template and never opens the landing page", async () => {
    const w = web({
      "onlinelibrary.wiley.com/doi/pdfdirect/10.1002/abc.123": () => bin(PDF),
    });
    const result = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http: w.http,
      profiles: [wiley],
    });
    assert.equal(result.status, "stored");
    assert.equal(
      result.asset?.retrievedFrom,
      "https://onlinelibrary.wiley.com/doi/pdfdirect/10.1002/abc.123?download=true",
    );
    assert.equal(
      w.asked.some((u) => u.includes("doi.org")),
      false,
    );
    assert.deepEqual(result.attempts.at(-1)?.profile, tag);
  });

  it("every attempt the profile produced records it; the other sources' attempts do not", async () => {
    const w = web({
      "api.crossref.org": () => page("{}"),
      "onlinelibrary.wiley.com/doi/pdfdirect": () => page("<html>reader</html>"),
      "doi.org": () => page("<html></html>"),
    });
    const result = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http: w.http,
      profiles: [wiley],
    });
    const profiled = result.attempts.filter((a) => a.profile !== undefined);
    assert.equal(profiled.length, 1);
    assert.equal(profiled[0]?.outcome, "not_pdf");
    assert.ok(result.attempts.some((a) => a.profile === undefined));
  });

  it("the generic chain stays the fallback: an address that is not a PDF leaves the landing page to try", async () => {
    const w = web({
      "onlinelibrary.wiley.com/doi/pdfdirect": () => page("<html>reader</html>"),
      "doi.org": () =>
        page(
          `<meta name="citation_pdf_url" content="https://other.example/a.pdf">`,
          200,
          "https://onlinelibrary.wiley.com/doi/10.1002/abc.123",
        ),
      "other.example/a.pdf": () => bin(PDF),
    });
    const result = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http: w.http,
      profiles: [wiley],
    });
    assert.equal(result.status, "stored");
    assert.equal(result.asset?.retrievedFrom, "https://other.example/a.pdf");
  });

  it("a work no profile matches goes through the chain as before", async () => {
    const w = web({ "doi.org": () => page("<html></html>") });
    const result = await acquireFullText({
      candidate: { doi: "10.9999/x" },
      libraryRoot: root,
      http: w.http,
      profiles: [wiley],
    });
    assert.equal(result.status, "not_found");
    assert.ok(result.attempts.every((a) => a.profile === undefined));
  });
});

describe("a profile with ids takes them from the landing URL", () => {
  const sd: LoadedProfile = {
    id: "elsevier-sciencedirect",
    name: "Elsevier",
    version: 1,
    verified: null,
    origin: "shipped",
    doiPrefixes: ["10.1016"],
    hosts: ["www.sciencedirect.com"],
    ids: { pii: "/pii/(S[0-9A-Z]+)" },
    fullText: [
      {
        url: "https://www.sciencedirect.com/science/article/pii/{pii}/pdfft?download=true",
        expect: "pdf",
      },
    ],
  };
  it("reads the landing page's URL, then tries the address the id gives, before the page's own links", async () => {
    const w = web({
      "doi.org": () =>
        page(
          `<meta name="citation_title" content="x">`,
          200,
          "https://www.sciencedirect.com/science/article/pii/S0123456789",
        ),
      "pii/S0123456789/pdfft": () => bin(PDF),
    });
    const result = await acquireFullText({
      candidate: { doi: "10.1016/j.x.2020.1" },
      libraryRoot: root,
      http: w.http,
      profiles: [sd],
    });
    assert.equal(result.status, "stored");
    assert.equal(
      result.asset?.retrievedFrom,
      "https://www.sciencedirect.com/science/article/pii/S0123456789/pdfft?download=true",
    );
    assert.deepEqual(result.attempts.at(-1)?.profile, {
      id: "elsevier-sciencedirect",
      origin: "shipped",
      version: 1,
    });
  });
  it("a work matched only by its landing host also gets the profile", async () => {
    const { doiPrefixes: _gone, ...byHost } = sd;
    const w = web({
      "doi.org": () =>
        page(``, 200, "https://www.sciencedirect.com/science/article/pii/S0123456789"),
      "pii/S0123456789/pdfft": () => bin(PDF),
    });
    const result = await acquireFullText({
      candidate: { doi: "10.9999/odd" },
      libraryRoot: root,
      http: w.http,
      profiles: [byHost],
    });
    assert.equal(result.status, "stored");
  });
});

describe("checks: true sends the work to the person's window at once", () => {
  it("asks for the pass on the site's page before any address is fetched, then fetches through the session", async () => {
    let passed = false;
    const order: string[] = [];
    const w = web({
      "onlinelibrary.wiley.com/doi/pdfdirect": () => {
        order.push(passed ? "pdf after pass" : "pdf before pass");
        return passed ? bin(PDF) : page(CHECK, 403);
      },
    });
    const result = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http: w.http,
      profiles: [wiley],
      onBlocked: async (url) => {
        order.push(`window ${url}`);
        passed = true;
        return true;
      },
    });
    assert.equal(result.status, "stored");
    assert.deepEqual(order, ["window https://onlinelibrary.wiley.com/", "pdf after pass"]);
    assert.equal(
      result.attempts.some((a) => a.outcome === "blocked"),
      false,
    );
  });

  it("a person who skips the check ends the profile's addresses as blocked, never retried around", async () => {
    const w = web({
      "onlinelibrary.wiley.com/doi/pdfdirect": () => page(CHECK, 403),
      "doi.org": () => page(CHECK, 403),
    });
    const result = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http: w.http,
      profiles: [wiley],
      onBlocked: async () => false,
    });
    assert.equal(result.status, "not_found");
    const pdfCalls = w.asked.filter((u) => u.includes("pdfdirect"));
    assert.equal(pdfCalls.length, 1);
    assert.ok(result.attempts.some((a) => a.outcome === "blocked" && a.profile?.id === "wiley"));
  });

  it("outside the workbench (no window) the address is fetched plain and recorded as what it answers", async () => {
    const w = web({ "onlinelibrary.wiley.com/doi/pdfdirect": () => page("", 403) });
    const result = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http: w.http,
      profiles: [wiley],
    });
    assert.equal(result.attempts.find((a) => a.profile)?.outcome, "blocked");
  });
});

describe("a profile's addresses answering a paywall or a login are recorded and not retried around", () => {
  it("HTTP 401 is blocked and the same address is not asked twice", async () => {
    const w = web({
      "onlinelibrary.wiley.com/doi/pdfdirect": () => page("login", 401),
      "doi.org": () => page("<html></html>"),
    });
    const result = await acquireFullText({
      candidate: { doi: DOI },
      libraryRoot: root,
      http: w.http,
      profiles: [{ ...wiley, checks: false }],
    });
    assert.equal(w.asked.filter((u) => u.includes("pdfdirect")).length, 1);
    assert.equal(result.attempts.find((a) => a.profile)?.outcome, "blocked");
  });
});

describe("minIntervalMs and timeoutMs apply to the profile's site", () => {
  it("two works of the same profile are spaced by the shared pacer", async () => {
    const sleeps: number[] = [];
    let now = 0;
    const pacer = new SitePacer({
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    const slow = { ...wiley, checks: false, minIntervalMs: 15_000 };
    for (const doi of ["10.1002/a", "10.1002/b"]) {
      const w = web({ "onlinelibrary.wiley.com/doi/pdfdirect": () => bin(PDF) });
      await acquireFullText({
        candidate: { doi },
        libraryRoot: root,
        http: w.http,
        profiles: [slow],
        pacer,
      });
    }
    assert.deepEqual(sleeps, [15_000]);
  });
});
