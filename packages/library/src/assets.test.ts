import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  ASSET_MEDIA_TYPE,
  detectMediaType,
  MAX_ASSET_BYTES,
  readAsset,
  sha256Bytes,
  storeAsset,
} from "./index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "assets-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const bytes = (text: string) => Buffer.from(text, "utf8");

describe("storeAsset / readAsset", () => {
  it("stores bytes under their sha256 and reads them back", () => {
    const stored = storeAsset(root, bytes("hello"));
    assert.equal(stored.byteHash, sha256Bytes(bytes("hello")));
    assert.match(stored.byteHash, /^sha256:[0-9a-f]{64}$/);
    assert.equal(stored.bytes, 5);
    assert.equal(stored.created, true);
    assert.equal(readAsset(root, stored.byteHash).toString("utf8"), "hello");
  });

  it("is idempotent: the same bytes are stored once", () => {
    storeAsset(root, bytes("same"));
    const again = storeAsset(root, bytes("same"));
    assert.equal(again.created, false);
    const files = readdirSync(join(root, "library/blobs"), {
      recursive: true,
      withFileTypes: true,
    });
    assert.equal(files.filter((entry) => entry.isFile()).length, 1);
  });

  it("refuses to read bytes that no longer match their hash", () => {
    const stored = storeAsset(root, bytes("original"));
    const hex = stored.byteHash.slice("sha256:".length);
    writeFileSync(join(root, "library/blobs", hex.slice(0, 2), hex), "tampered");
    assert.throws(() => readAsset(root, stored.byteHash), /hash mismatch/);
  });

  it("reports an absent asset and rejects anything that is not a sha256 reference", () => {
    assert.throws(() => readAsset(root, sha256Bytes(bytes("never stored"))), /not stored/);
    for (const bad of ["../etc/passwd", "sha256:../../x", "sha256:abc", `md5:${"a".repeat(32)}`]) {
      assert.throws(() => readAsset(root, bad), /invalid asset hash/, bad);
    }
  });

  it("refuses bytes over the size limit without writing", () => {
    assert.throws(() => storeAsset(root, Buffer.alloc(MAX_ASSET_BYTES + 1)), /exceeds/);
    assert.throws(() => readdirSync(join(root, "library/blobs")), /ENOENT/);
  });
});

describe("detectMediaType", () => {
  const cases: [string, string, string][] = [
    ["a PDF header", "%PDF-1.7\n...", ASSET_MEDIA_TYPE.pdf],
    ["an HTML doctype", "<!DOCTYPE html><html><body>x</body></html>", ASSET_MEDIA_TYPE.html],
    ["an html element", "  \n<html lang='en'><head></head></html>", ASSET_MEDIA_TYPE.html],
    [
      "JATS",
      '<?xml version="1.0"?>\n<article article-type="research-article"><front/></article>',
      ASSET_MEDIA_TYPE.jats,
    ],
    ["TeX", "\\documentclass{article}\n\\begin{document}", ASSET_MEDIA_TYPE.tex],
    ["plain text", "just some words", ASSET_MEDIA_TYPE.text],
    ["bytes that are not text", "\u0000\u0001\u0002\u0003", ASSET_MEDIA_TYPE.other],
  ];
  for (const [name, content, expected] of cases) {
    it(`recognises ${name}`, () => assert.equal(detectMediaType(bytes(content)), expected));
  }

  it("still recognises JATS without a declaration beside the new Elsevier root", () => {
    assert.equal(detectMediaType(bytes("<article><body/></article>")), ASSET_MEDIA_TYPE.jats);
  });

  it("does not call arbitrary XML JATS", () => {
    assert.equal(
      detectMediaType(bytes('<?xml version="1.0"?><config><a/></config>')),
      ASSET_MEDIA_TYPE.other,
    );
  });
});
