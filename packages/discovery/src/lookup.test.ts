import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  crossrefReferences,
  type HttpResponse,
  lookupCrossrefWork,
  recordedHttp,
} from "./index.js";

const work = {
  status: "ok",
  message: {
    DOI: "10.1000/a",
    title: ["Meshes"],
    "reference-count": 4,
    reference: [
      {
        key: "r1",
        DOI: "10.1000/B",
        "article-title": "Adaptive meshes",
        author: "Lovelace",
        year: "2015",
      },
      { key: "r2", unstructured: "Zed, Z. (2001). A forgotten paper. J. Old 3, 1-9." },
      { key: "r3", "volume-title": "A Book on Grids", author: "Babbage", year: "1999" },
      { key: "r4" },
    ],
  },
};
const ok = (body: unknown): HttpResponse => ({
  status: 200,
  headers: {},
  body: JSON.stringify(body),
});

describe("lookupCrossrefWork", () => {
  it("asks for one DOI, encodes it, and returns the work", async () => {
    const urls: string[] = [];
    const http = {
      get: async (u: string) => {
        urls.push(u);
        return ok(work);
      },
    };
    const result = await lookupCrossrefWork("10.1000/a(b)", http, { mailto: "me@example.org" });
    assert.equal(result.status, "found");
    assert.equal(new URL(urls[0] as string).pathname, "/works/10.1000%2Fa(b)");
    assert.equal(new URL(urls[0] as string).searchParams.get("mailto"), "me@example.org");
  });

  it("separates not found, an HTTP failure and an unreadable body from each other", async () => {
    assert.equal(
      (
        await lookupCrossrefWork(
          "10.1000/x",
          recordedHttp({ "api.crossref.org": { status: 404, headers: {}, body: "" } }),
        )
      ).status,
      "not_found",
    );
    assert.equal(
      (
        await lookupCrossrefWork(
          "10.1000/x",
          recordedHttp({ "api.crossref.org": { status: 503, headers: {}, body: "" } }),
        )
      ).status,
      "failed",
    );
    assert.equal(
      (
        await lookupCrossrefWork(
          "10.1000/x",
          recordedHttp({ "api.crossref.org": { status: 200, headers: {}, body: "<html>" } }),
        )
      ).status,
      "failed",
    );
    const thrown = await lookupCrossrefWork("10.1000/x", {
      get: async () => {
        throw new Error("socket hang up");
      },
    });
    assert.equal(thrown.status, "failed");
  });

  it("refuses a value that is not a DOI before any request", async () => {
    let calls = 0;
    const http = {
      get: async () => {
        calls++;
        return ok(work);
      },
    };
    assert.equal((await lookupCrossrefWork("not a doi", http)).status, "invalid");
    assert.equal(calls, 0);
  });
});

describe("crossrefReferences", () => {
  const refs = crossrefReferences(work.message);

  it("maps each deposited reference to an extracted-reference record, keeping the raw text", () => {
    assert.equal(refs.length, 4);
    assert.equal(refs[0]?.doi, "10.1000/b");
    assert.equal(refs[0]?.title, "Adaptive meshes");
    assert.equal(refs[1]?.rawText, "Zed, Z. (2001). A forgotten paper. J. Old 3, 1-9.");
    assert.equal(refs[1]?.doi, undefined);
    assert.equal(refs[2]?.title, "A Book on Grids");
  });

  it("keeps the DOI in the raw text even when the publisher also deposited free text, so a pending reference can be followed", () => {
    const [ref] = crossrefReferences({
      reference: [{ DOI: "10.1000/Q", unstructured: "Q, Q. (2000). Something." }],
    });
    assert.equal(ref?.rawText, "Q, Q. (2000). Something. doi:10.1000/q");
    const [already] = crossrefReferences({
      reference: [{ DOI: "10.1000/q", unstructured: "Q. https://doi.org/10.1000/q" }],
    });
    assert.equal(already?.rawText, "Q. https://doi.org/10.1000/q");
  });

  it("gives every reference a position and a raw text, even a bare one, so nothing is dropped silently", () => {
    assert.deepEqual(
      refs.map((r) => r.position),
      [0, 1, 2, 3],
    );
    assert.ok(refs.every((r) => r.rawText.length > 0));
  });

  it("returns an empty list, not an error, when the publisher deposited no references", () => {
    assert.deepEqual(crossrefReferences({ DOI: "10.1000/n" }), []);
  });
});
