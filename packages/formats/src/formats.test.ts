import assert from "node:assert/strict";
import { test } from "node:test";
import {
  candidatesOf,
  FORMAT_IDS,
  formatOf,
  mediaTypeOf,
  sniff,
  validateContent,
} from "./formats.js";

test("every format id of the MVP exists", () => {
  assert.deepEqual(
    [...FORMAT_IDS],
    [
      "text",
      "markdown",
      "latex",
      "csv",
      "ipynb",
      "canvas",
      "chart",
      "figure",
      "crate",
      "molecule",
      "image",
      "pdf",
      "media",
      "hdf5",
      "mesh",
      "fits",
      "binary",
    ],
  );
});

test("the extension decides the format, case-insensitively", () => {
  const cases: [string, string][] = [
    ["notes.md", "markdown"],
    ["a/b/Main.TEX", "latex"],
    ["data.csv", "csv"],
    ["data.tsv", "csv"],
    ["run.ipynb", "ipynb"],
    ["map.canvas", "canvas"],
    ["fig.PNG", "image"],
    ["fig.svg", "image"],
    ["paper.pdf", "pdf"],
    ["talk.mp4", "media"],
    ["clip.wav", "media"],
    ["run.h5", "hdf5"],
    ["run.HDF5", "hdf5"],
    ["blade.STL", "mesh"],
    ["case_500.vtu", "mesh"],
    ["1crn.pdb", "molecule"],
    ["pdb1crn.ENT", "molecule"],
    ["quartz.cif", "molecule"],
    ["m31.fits", "fits"],
    ["m31.FITS.gz", "fits"],
    ["m31_drz.fits.fz", "fits"],
    ["m31.csv.gz", "binary"],
    ["bundle.zip", "binary"],
    ["table.parquet", "binary"],
    ["script.py", "text"],
    ["README", "text"],
  ];
  for (const [path, format] of cases) assert.equal(formatOf(path), format, path);
});

test("an unknown extension is told apart by the bytes: a NUL byte or another control character in the first 8 KB is binary", () => {
  assert.equal(formatOf("x.weird", Buffer.from("plain words")), "text");
  assert.equal(formatOf("x.weird", Buffer.from([0x61, 0, 0x62])), "binary");
  assert.equal(formatOf("x.weird", Buffer.from([0xff, 0xfe, 0xfd])), "binary");
  assert.equal(sniff(Buffer.from("héllo")), "text");
  const late = Buffer.concat([Buffer.alloc(8192, 0x61), Buffer.from([0])]);
  assert.equal(sniff(late), "text", "a NUL after the first 8 KB is not looked at");
  assert.equal(sniff(Buffer.alloc(0)), "text");
});

test("a cut inside a character at the end of the sniffed head is not binary", () => {
  const bytes = Buffer.concat([Buffer.alloc(8191, 0x61), Buffer.from("é")]); // é straddles byte 8192
  assert.equal(sniff(bytes), "text");
});

test("an .h5 is HDF5 when its bytes start as one, at 0 or after a block of the user's, and binary otherwise", () => {
  const signature = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.equal(formatOf("run.h5", Buffer.from(signature)), "hdf5");
  const after = Buffer.alloc(1024 + 8);
  after.set(signature, 1024);
  assert.equal(formatOf("run.h5", after), "hdf5");
  assert.equal(formatOf("run.h5", Buffer.from("not one, whatever its name")), "binary");
  assert.equal(formatOf("run.h5", Buffer.alloc(0)), "binary");
});

test("a .fits is one when its first line says so or it is packed whole", () => {
  assert.equal(formatOf("m31.fits", Buffer.from("SIMPLE  =                    T")), "fits");
  assert.equal(formatOf("m31.fits", Buffer.from("not one")), "binary");
  assert.equal(formatOf("m31.fits.gz", Buffer.from([0x1f, 0x8b, 8, 0])), "fits");
});

test("an .xyz of the points of a scanner is text, and one of atoms is a molecule", () => {
  assert.equal(formatOf("water.xyz", Buffer.from("3\nwater\nO 0 0 0\n")), "molecule");
  assert.equal(formatOf("scan.xyz", Buffer.from("0.12 4.5 7.1\n0.13 4.6 7.0\n")), "text");
});

test("an .obj with the bytes of a compiler is no mesh", () => {
  assert.equal(formatOf("wing.obj", Buffer.from("v 0 0 0\n")), "mesh");
  assert.equal(formatOf("main.obj", Buffer.from([0x64, 0x86, 0, 0, 1])), "binary");
});

test("a text format whose bytes are binary is binary", () => {
  assert.equal(formatOf("data.csv", Buffer.from([0, 1, 2])), "binary");
  assert.equal(formatOf("notes.md", Buffer.from([0xff, 0x01])), "binary");
  assert.equal(formatOf("notes.md", Buffer.from("a\u00f1o", "latin1")), "markdown");
});

test("candidates are the other formats that can open the file", () => {
  assert.deepEqual(candidatesOf("csv"), ["text"]);
  assert.deepEqual(candidatesOf("markdown"), ["text"]);
  assert.deepEqual(candidatesOf("image"), []);
  assert.deepEqual(candidatesOf("binary"), []);
  assert.deepEqual(candidatesOf("text"), []);
});

test("media types", () => {
  assert.equal(mediaTypeOf("a.csv"), "text/csv");
  assert.equal(mediaTypeOf("a.md"), "text/markdown");
  assert.equal(mediaTypeOf("a.png"), "image/png");
  assert.equal(mediaTypeOf("a.pdf"), "application/pdf");
  assert.equal(mediaTypeOf("a.mp4"), "video/mp4");
  assert.equal(mediaTypeOf("a.zip"), "application/zip");
  assert.equal(mediaTypeOf("a.unknown"), undefined);
});

test("validation per format: text formats need UTF-8, JSON formats need a valid document", () => {
  const canvas = (value: unknown) =>
    (value as { ok?: boolean }).ok === true ? [] : ["bad canvas"];
  const validators = { canvas };
  assert.deepEqual(validateContent("text", "anything", validators), []);
  assert.deepEqual(validateContent("csv", "a,b\n1,2\n", validators), []);
  assert.deepEqual(validateContent("canvas", '{"ok":true}', validators), []);
  assert.deepEqual(validateContent("canvas", '{"ok":false}', validators), ["bad canvas"]);
  assert.match(validateContent("canvas", "{not json", validators)[0] ?? "", /JSON/);
  assert.match(validateContent("ipynb", "{}", {})[0] ?? "", /validator/);
  assert.match(validateContent("text", "a\0b", validators)[0] ?? "", /NUL/);
  for (const format of ["image", "pdf", "media", "hdf5", "mesh", "fits", "binary"] as const)
    assert.match(validateContent(format, "x", validators)[0] ?? "", /text/);
});
