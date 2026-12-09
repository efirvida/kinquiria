import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fullTextAddresses,
  hostMatches,
  type LoadedProfile,
  matchProfile,
  profileHttp,
  profileTag,
  SitePacer,
} from "./publisher-profile.js";

const profile = (extra: Partial<LoadedProfile> = {}): LoadedProfile => ({
  id: "elsevier-sciencedirect",
  name: "Elsevier / ScienceDirect",
  version: 1,
  verified: null,
  origin: "shipped",
  doiPrefixes: ["10.1016"],
  hosts: ["www.sciencedirect.com", "*.elsevier.com"],
  ids: { pii: "/pii/(S[0-9A-Z]+)" },
  fullText: [
    {
      url: "https://www.sciencedirect.com/science/article/pii/{pii}/pdfft?isDTMRedirect=true&download=true",
      expect: "pdf",
    },
  ],
  checks: true,
  ...extra,
});

describe("hostMatches", () => {
  it("an exact host matches itself only; `*.domain` matches its subdomains and not the bare domain", () => {
    assert.equal(hostMatches("www.sciencedirect.com", "WWW.sciencedirect.com"), true);
    assert.equal(hostMatches("www.sciencedirect.com", "sciencedirect.com"), false);
    assert.equal(hostMatches("*.wiley.com", "onlinelibrary.wiley.com"), true);
    assert.equal(hostMatches("*.wiley.com", "a.b.wiley.com"), true);
    assert.equal(hostMatches("*.wiley.com", "wiley.com"), false);
    assert.equal(hostMatches("*.wiley.com", "evilwiley.com"), false);
  });
});

describe("matchProfile", () => {
  const elsevier = profile();
  const ieee = profile({
    id: "ieee",
    doiPrefixes: ["10.1109"],
    hosts: ["ieeexplore.ieee.org"],
  });
  it("matches by DOI prefix, whatever the case, and only at a prefix boundary", () => {
    assert.equal(matchProfile([elsevier, ieee], { doi: "10.1016/J.X.2020.1" })?.id, elsevier.id);
    assert.equal(matchProfile([elsevier, ieee], { doi: "10.10161/x" }), undefined);
    assert.equal(matchProfile([elsevier, ieee], { doi: "10.5194/x" }), undefined);
  });
  it("matches by the landing page's host", () => {
    assert.equal(matchProfile([elsevier, ieee], { host: "ieeexplore.ieee.org" })?.id, "ieee");
    assert.equal(
      matchProfile([elsevier, ieee], { host: "linkinghub.elsevier.com" })?.id,
      elsevier.id,
    );
    assert.equal(matchProfile([elsevier, ieee], { host: "example.org" }), undefined);
  });
  it("a work with neither matches nothing", () => {
    assert.equal(matchProfile([elsevier], {}), undefined);
  });
});

describe("fullTextAddresses", () => {
  const sd = profile();
  it("takes the captured id from the landing URL and keeps the order of the templates", () => {
    assert.deepEqual(
      fullTextAddresses(sd, {
        doi: "10.1016/j.x.2020.1",
        landingUrl: "https://www.sciencedirect.com/science/article/pii/S0123456789012345",
      }),
      [
        {
          url: "https://www.sciencedirect.com/science/article/pii/S0123456789012345/pdfft?isDTMRedirect=true&download=true",
          expect: "pdf",
        },
      ],
    );
  });
  it("a template whose id was not captured is skipped, not sent with a hole in it", () => {
    assert.deepEqual(fullTextAddresses(sd, { doi: "10.1016/j.x" }), []);
    assert.deepEqual(
      fullTextAddresses(sd, { doi: "10.1016/j.x", landingUrl: "https://example.org/other" }),
      [],
    );
  });
  it("{doi} is the DOI with its slashes kept and its other characters escaped", () => {
    const { ids: _ids, ...bare } = profile();
    const wiley: LoadedProfile = {
      ...bare,
      fullText: [
        { url: "https://onlinelibrary.wiley.com/doi/pdfdirect/{doi}?download=true", expect: "pdf" },
      ],
    };
    assert.deepEqual(fullTextAddresses(wiley, { doi: "10.1002/(SICI)1097<x>" }), [
      {
        url: "https://onlinelibrary.wiley.com/doi/pdfdirect/10.1002/(SICI)1097%3Cx%3E?download=true",
        expect: "pdf",
      },
    ]);
  });
  it("a profile with no fullText gives none", () => {
    const { fullText: _none, ...bare } = profile();
    assert.deepEqual(fullTextAddresses(bare, { doi: "10.1016/x" }), []);
  });
  it("an id with an unsafe value is escaped", () => {
    const p = profile({
      ids: { a: "id=(.+)$" },
      fullText: [{ url: "https://h.example/{a}", expect: "pdf" }],
    });
    assert.equal(
      fullTextAddresses(p, { doi: "10.1/x", landingUrl: "https://h.example/?id=a/b c" })[0]?.url,
      "https://h.example/a%2Fb%20c",
    );
  });
});

describe("profileTag", () => {
  it("is the id, the origin and the version, nothing else", () => {
    assert.deepEqual(profileTag(profile({ origin: "project", version: 3 })), {
      id: "elsevier-sciencedirect",
      origin: "project",
      version: 3,
    });
  });
});

describe("SitePacer and profileHttp", () => {
  const http = (seen: string[]) => ({
    async get(url: string) {
      seen.push(url);
      return { status: 200, headers: {}, body: "" };
    },
  });
  const clock = () => {
    let now = 1_000;
    const sleeps: number[] = [];
    return {
      sleeps,
      now: () => now,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        now += ms;
      },
    };
  };

  it("spaces requests to a profile's hosts by minIntervalMs, across clients that share the pacer", async () => {
    const time = clock();
    const pacer = new SitePacer(time);
    const seen: string[] = [];
    const p = profile({ minIntervalMs: 15_000 });
    const a = profileHttp(http(seen), p, pacer);
    const b = profileHttp(http(seen), p, pacer);
    await a.get("https://www.sciencedirect.com/a");
    await b.get("https://pdf.elsevier.com/b");
    assert.deepEqual(time.sleeps, [15_000]);
    assert.equal(seen.length, 2);
  });
  it("does not delay a request to another host, nor a profile with no interval", async () => {
    const time = clock();
    const pacer = new SitePacer(time);
    const seen: string[] = [];
    const slow = profileHttp(http(seen), profile({ minIntervalMs: 15_000 }), pacer);
    await slow.get("https://www.sciencedirect.com/a");
    await slow.get("https://api.crossref.org/works");
    await slow.get("https://doi.org/10.1/x");
    const free = profileHttp(http(seen), profile({ id: "free" }), pacer);
    await free.get("https://www.sciencedirect.com/a");
    await free.get("https://www.sciencedirect.com/b");
    assert.deepEqual(time.sleeps, []);
  });
  it("gives requests to its hosts a time limit of timeoutMs, and leaves the others as they are", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const base = {
      async get(_url: string, init?: { signal?: AbortSignal }) {
        signals.push(init?.signal);
        return { status: 200, headers: {}, body: "" };
      },
    };
    const wrapped = profileHttp(base, profile({ timeoutMs: 60_000 }), new SitePacer());
    await wrapped.get("https://www.sciencedirect.com/a");
    await wrapped.get("https://api.crossref.org/works");
    assert.ok(signals[0] instanceof AbortSignal);
    assert.equal(signals[1], undefined);
  });
  it("an aborted pass stops the wait", async () => {
    const pacer = new SitePacer({
      now: () => 0,
      sleep: (_ms, signal) =>
        new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))),
    });
    const p = profile({ minIntervalMs: 1_000 });
    const client = profileHttp(http([]), p, pacer);
    await client.get("https://www.sciencedirect.com/a");
    const controller = new AbortController();
    const waiting = client.get("https://www.sciencedirect.com/b", { signal: controller.signal });
    controller.abort(new Error("stop"));
    await assert.rejects(waiting, /stop/);
  });
});
