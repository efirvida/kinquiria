import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type GrobidForm, grobidFulltext } from "./index.js";

const PDF = new Uint8Array(Buffer.from("%PDF-1.7\n%%EOF\n"));
const TEI =
  '<?xml version="1.0"?><TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><div><p>x</p></div></body></text></TEI>';

describe("grobidFulltext (#30, #153)", () => {
  it("asks the local GROBID for the full text with sentences and coordinates, and no consolidation by default", async () => {
    let seen: { url: string; form: GrobidForm } | undefined;
    const out = await grobidFulltext(PDF, {
      post: async (url, form) => {
        seen = { url, form };
        return { status: 200, body: TEI };
      },
    });
    assert.deepEqual(out, { status: "ok", tei: TEI, consolidated: false });
    assert.equal(seen?.url, "http://127.0.0.1:8070/api/processFulltextDocument");
    assert.equal(seen?.form.fields.segmentSentences, "1");
    assert.deepEqual(seen?.form.fields.teiCoordinates, ["head", "s", "figure", "formula"]);
    assert.equal(seen?.form.fields.consolidateHeader, "0");
    assert.equal(seen?.form.fields.consolidateCitations, "0");
  });

  it("consolidates only when asked, and says so (it makes GROBID query Crossref)", async () => {
    let fields: GrobidForm["fields"] | undefined;
    const out = await grobidFulltext(PDF, {
      consolidate: true,
      post: async (_u, form) => {
        fields = form.fields;
        return { status: 200, body: TEI };
      },
    });
    assert.equal(out.status === "ok" && out.consolidated, true);
    assert.equal(fields?.consolidateHeader, "1");
    assert.equal(fields?.consolidateCitations, "1");
  });

  it("keeps the PDF on this machine: a non-loopback host is refused before posting", async () => {
    let posted = false;
    const out = await grobidFulltext(PDF, {
      baseUrl: "https://grobid.example.org",
      post: async () => {
        posted = true;
        return { status: 200, body: TEI };
      },
    });
    assert.equal(out.status, "failed");
    assert.equal(posted, false);
  });

  it("reports unavailable, an HTTP failure and an answer that is not TEI", async () => {
    assert.equal(
      (await grobidFulltext(PDF, { post: async () => ({ status: 503, body: "" }) })).status,
      "unavailable",
    );
    assert.equal(
      (await grobidFulltext(PDF, { post: async () => ({ status: 500, body: "" }) })).status,
      "failed",
    );
    assert.equal(
      (await grobidFulltext(PDF, { post: async () => ({ status: 200, body: "<html></html>" }) }))
        .status,
      "failed",
    );
    assert.equal(
      (
        await grobidFulltext(new Uint8Array(Buffer.from("not a pdf")), {
          post: async () => ({ status: 200, body: TEI }),
        })
      ).status,
      "failed",
    );
  });
});
