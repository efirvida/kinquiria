import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileKind, fileSize, shortHash } from "../src/renderer/views/notebook/keeping.ts";
import { slug } from "../src/renderer/views/notebook/noteslug.ts";

describe("what a kept output says about its file", () => {
  it("writes sizes as the mockup does", () => {
    assert.equal(fileSize(412), "412 B");
    assert.equal(fileSize(3174), "3.1 KiB");
    assert.equal(fileSize(2.5 * 1024 * 1024), "2.5 MiB");
  });
  it("names the kind of file in capitals and shortens the hash to 8 characters", () => {
    assert.equal(fileKind({ mime: "image/png", kind: "figure" }), "PNG");
    assert.equal(fileKind({ mime: "image/svg+xml", kind: "figure" }), "SVG");
    assert.equal(fileKind({ mime: "text/csv", kind: "table" }), "CSV");
    assert.equal(shortHash("sha256:9c1e4a07deadbeef"), "9c1e4a07");
  });
});

describe("the file name of a note", () => {
  it("is the same the server makes, so that the dialog says where the note will be", () => {
    assert.equal(slug("Basquin fit, cell 2", "x"), "basquin-fit-cell-2");
    assert.equal(slug("Ajuste de S–N · ¿señal?", "x"), "ajuste-de-s-n-senal");
    assert.equal(slug("???", "note"), "note");
  });
});
