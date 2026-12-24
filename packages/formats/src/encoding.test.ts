import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeText, encodeText, missingIn } from "./encoding.js";

describe("how a text file is written", () => {
  it("gives every byte back, in each encoding", () => {
    const samples = [
      Buffer.from("plain\n"),
      Buffer.from("señal ≥ 0.5\r\n"),
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("a,año\n")]),
      Buffer.from([0x61, 0xf1, 0x6f, 0x0a, 0x80, 0x81, 0x9d, 0xff]),
      Buffer.alloc(0),
    ];
    for (const bytes of samples) {
      const read = decodeText(bytes);
      assert.ok(read);
      assert.deepEqual(Buffer.from(encodeText(read.text, read.encoding)), bytes);
    }
  });

  it("names the encoding, and leaves the byte order mark out of the text", () => {
    assert.deepEqual(decodeText(Buffer.from("año")), { text: "año", encoding: "utf-8" });
    assert.deepEqual(decodeText(Buffer.from("año", "latin1")), { text: "año", encoding: "latin1" });
    assert.deepEqual(decodeText(Buffer.from([0xef, 0xbb, 0xbf, 0x61])), {
      text: "a",
      encoding: "utf-8-bom",
    });
  });

  it("does not call bytes text", () => {
    assert.equal(decodeText(Buffer.from([0x61, 0x00, 0x62])), undefined);
    assert.equal(
      decodeText(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      undefined,
    );
  });

  it("does not take a character cut by the end of the head for Latin 1", () => {
    const head = Buffer.from("año").subarray(0, 2);
    assert.equal(decodeText(head, true)?.encoding, "utf-8");
    assert.equal(decodeText(head)?.encoding, "latin1");
  });

  it("says the first character an encoding lacks", () => {
    assert.equal(missingIn("σ ≈ 0.1 €", "latin1"), "σ");
    assert.equal(missingIn("25 µm, 3 €, “ok”", "latin1"), undefined);
    assert.equal(missingIn("σ", "utf-8"), undefined);
  });
});
