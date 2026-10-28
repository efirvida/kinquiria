import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ASSET_MEDIA_TYPE } from "@gentle-science/library";
import { GrobidProvider } from "./grobid-provider.js";

const TEI = readFileSync(
  new URL("../../library/src/grobid-fulltext.fixture.tei.xml", import.meta.url),
  "utf8",
);
const PDF = Buffer.from("%PDF-1.7\nbody\n%%EOF\n");
const answering = (status: number, body: string) => ({
  post: async () => ({ status, body }),
});

describe("GrobidProvider", () => {
  it("gives GROBID's TEI as the raw output, under the extractor id stored libraries already use", async () => {
    const out = await new GrobidProvider(answering(200, TEI)).structure(PDF);
    assert.equal(out.status, "ok");
    if (out.status !== "ok") return;
    assert.equal(out.raw.mediaType, ASSET_MEDIA_TYPE.tei);
    assert.equal(out.raw.extractor, "grobid-0.9.1+processFulltextDocument");
    assert.equal(out.raw.consolidated, false);
    assert.equal(out.raw.bytes.toString("utf8"), TEI);
    const consolidated = await new GrobidProvider({
      ...answering(200, TEI),
      consolidate: true,
    }).structure(PDF);
    assert.equal(
      consolidated.status === "ok" && consolidated.raw.extractor,
      "grobid-0.9.1+processFulltextDocument+consolidated",
    );
  });

  it("maps a refused service to unavailable and a bad answer to failed", async () => {
    assert.equal(
      (await new GrobidProvider(answering(503, "")).structure(PDF)).status,
      "unavailable",
    );
    assert.equal((await new GrobidProvider(answering(500, "")).structure(PDF)).status, "failed");
    assert.equal(
      (await new GrobidProvider({ baseUrl: "http://example.com" }).structure(PDF)).status,
      "failed",
      "only a loopback service is ever asked",
    );
  });

  it("reads the header from the structure it was given without asking the service again", async () => {
    const provider = new GrobidProvider({
      post: async () => {
        throw new Error("must not be called");
      },
    });
    const header = await provider.header(PDF, {
      bytes: Buffer.from(TEI),
      mediaType: ASSET_MEDIA_TYPE.tei,
      extractor: "grobid-0.9.1+processFulltextDocument",
    });
    assert.equal(header.status, "ok");
    assert.equal(
      (await provider.header(PDF, { bytes: PDF, mediaType: ASSET_MEDIA_TYPE.pdf, extractor: "x" }))
        .status,
      "unsupported",
    );
  });

  it("reads references and passes a refusal on as unavailable", async () => {
    assert.equal(
      (await new GrobidProvider(answering(503, "")).references(PDF)).status,
      "unavailable",
    );
    assert.equal((await new GrobidProvider(answering(200, TEI)).references(PDF)).status, "ok");
  });
});
