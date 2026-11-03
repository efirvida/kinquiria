import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, symlink, truncate, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { storeAsset } from "@kinquiria/library";
import { fixturePdf } from "./fixture.js";
import { assetFile } from "./reader.js";
import { READER_MAX_CHUNK } from "./reader-methods.js";
import { errorOf, withHarness } from "./test-support.js";

const sha = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

test("a project PDF opens with its size and hash, and its chunks add up to its bytes", () =>
  withHarness(async ({ call, fixture }) => {
    const path = "papers/known.pdf";
    const disk = await readFile(join(fixture.projectDir, path));
    const opened = await call("reader.open", { path });
    assert.equal(opened.byteHash, sha(disk));
    assert.equal(opened.bytes, disk.length);
    assert.equal(opened.name, "known.pdf");
    const parts: Buffer[] = [];
    for (let offset = 0; offset < opened.bytes; offset += 100) {
      const chunk = await call("reader.read", { handle: opened.handle, offset, length: 100 });
      assert.equal(chunk.offset, offset);
      parts.push(Buffer.from(chunk.data, "base64"));
      assert.equal(parts.at(-1)?.length, chunk.length);
    }
    assert.ok(Buffer.concat(parts).equals(disk));
    const past = await call("reader.read", {
      handle: opened.handle,
      offset: opened.bytes,
      length: 10,
    });
    assert.deepEqual(past, { offset: opened.bytes, length: 0, data: "" });
  }));

test("a library reference opens its newest PDF, with the reference's title", () =>
  withHarness(async ({ call }) => {
    const detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    const opened = await call("reader.open", { qualifiedRef: "thesis:S-0001" });
    assert.equal(opened.title, detail.metadata.title);
    const stored = detail.fullText?.byteHash;
    assert.equal(opened.byteHash, stored);
    const chunk = await call("reader.read", { handle: opened.handle, offset: 0, length: 5 });
    assert.equal(Buffer.from(chunk.data, "base64").toString("latin1"), "%PDF-");
    // The named file of a reference.
    const named = await call("reader.open", {
      qualifiedRef: "thesis:S-0001",
      byteHash: opened.byteHash,
    });
    assert.equal(named.byteHash, opened.byteHash);
  }));

test("a reference with no PDF, an unknown reference and an unknown file are refused in words", () =>
  withHarness(async ({ raw }) => {
    const none = errorOf(await raw("reader.open", { qualifiedRef: "thesis:S-0005" }));
    assert.equal(none?.code, "not_found");
    assert.match(none?.message ?? "", /no PDF/);
    assert.equal(
      errorOf(await raw("reader.open", { qualifiedRef: "thesis:S-9999" }))?.code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("reader.open", { qualifiedRef: "nolibrary:S-1" }))?.code !== undefined,
      true,
    );
    const wrong = errorOf(
      await raw("reader.open", {
        qualifiedRef: "thesis:S-0001",
        byteHash: `sha256:${"0".repeat(64)}`,
      }),
    );
    assert.equal(wrong?.code, "not_found");
    assert.equal(
      errorOf(await raw("reader.open", { qualifiedRef: "thesis:S-0001", path: "papers/known.pdf" }))
        ?.code,
      "invalid_params",
    );
    assert.equal(errorOf(await raw("reader.open", {}))?.code, "invalid_params");
  }));

test("a missing file, a file that is not a PDF and a path outside the project are refused", () =>
  withHarness(async ({ raw, fixture }) => {
    const missing = errorOf(await raw("reader.open", { path: "papers/gone.pdf" }));
    assert.equal(missing?.code, "not_found");
    assert.match(missing?.message ?? "", /not there/);
    const text = errorOf(await raw("reader.open", { path: "papers/broken.pdf" }));
    assert.equal(text?.code, "rejected");
    assert.match(text?.message ?? "", /not a PDF/);
    assert.equal(errorOf(await raw("reader.open", { path: "papers" }))?.code, "rejected");
    assert.equal(errorOf(await raw("reader.open", { path: "../outside.pdf" }))?.code, "rejected");
    assert.equal(errorOf(await raw("reader.open", { path: "/etc/passwd" }))?.code, "rejected");
    await symlink(
      join(fixture.projectDir, "papers", "known.pdf"),
      join(fixture.projectDir, "papers", "link.pdf"),
    );
    assert.equal(errorOf(await raw("reader.open", { path: "papers/link.pdf" }))?.code, "rejected");
  }));

test("a handle is refused when unknown, when the chunk is out of bounds, and after the file changed", () =>
  withHarness(async ({ raw, call, fixture }) => {
    assert.equal(
      errorOf(await raw("reader.read", { handle: "nope", offset: 0, length: 1 }))?.code,
      "not_found",
    );
    const path = "papers/mine.pdf";
    await writeFile(join(fixture.projectDir, path), fixturePdf("first"));
    const opened = await call("reader.open", { path });
    assert.equal(
      errorOf(await raw("reader.read", { handle: opened.handle, offset: 0, length: 0 }))?.code,
      "invalid_params",
    );
    assert.equal(
      errorOf(await raw("reader.read", { handle: opened.handle, offset: -1, length: 4 }))?.code,
      "invalid_params",
    );
    assert.equal(
      errorOf(
        await raw("reader.read", {
          handle: opened.handle,
          offset: 0,
          length: READER_MAX_CHUNK + 1,
        }),
      )?.code,
      "invalid_params",
    );
    await writeFile(join(fixture.projectDir, path), fixturePdf("second, longer text"));
    await utimes(join(fixture.projectDir, path), new Date(), new Date(Date.now() + 5000));
    const changed = errorOf(
      await raw("reader.read", { handle: opened.handle, offset: 0, length: 8 }),
    );
    assert.equal(changed?.code, "rejected");
    assert.match(changed?.message ?? "", /changed/);
    // Reopening gives the new revision, with another hash.
    assert.notEqual((await call("reader.open", { path })).byteHash, opened.byteHash);
  }));

test("a PDF of more than 50 MB opens and is read in chunks without being sent whole", () =>
  withHarness(async ({ call, fixture }) => {
    const path = join(fixture.projectDir, "papers", "big.pdf");
    await writeFile(path, "%PDF-1.4\n");
    const size = 52 * 1024 * 1024 + 123;
    await truncate(path, size);
    const opened = await call("reader.open", { path: "papers/big.pdf" });
    assert.equal(opened.bytes, size);
    const last = await call("reader.read", {
      handle: opened.handle,
      offset: size - 10,
      length: READER_MAX_CHUNK,
    });
    assert.equal(last.length, 10);
    assert.equal(Buffer.from(last.data, "base64").toString("hex"), "00".repeat(10));
    const full = await call("reader.read", {
      handle: opened.handle,
      offset: 0,
      length: READER_MAX_CHUNK,
    });
    assert.equal(full.length, READER_MAX_CHUNK);
    assert.equal(Buffer.from(full.data, "base64").subarray(0, 5).toString("latin1"), "%PDF-");
  }));

test("a stored asset's file is where the library puts it", () =>
  withHarness(async ({ fixture }) => {
    const stored = storeAsset(fixture.thesisRoot, fixturePdf("layout check"));
    const bytes = await readFile(assetFile(fixture.thesisRoot, stored.byteHash));
    assert.equal(sha(bytes), stored.byteHash);
    assert.throws(() => assetFile(fixture.thesisRoot, "sha256:short"), /sha256/);
  }));

test("a document waiting in Documents to review opens its stored PDF copy as the path inbox:<id>", () =>
  withHarness(async ({ call, raw }) => {
    const stored = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    const excluded = await call("library.source.exclude", { qualifiedRef: "thesis:S-0001" });
    const opened = await call("reader.open", { path: `inbox:${excluded.id}` });
    assert.equal(opened.byteHash, stored.fullText?.byteHash);
    const chunk = await call("reader.read", { handle: opened.handle, offset: 0, length: 5 });
    assert.equal(Buffer.from(chunk.data, "base64").toString("latin1"), "%PDF-");
    assert.equal(errorOf(await raw("reader.open", { path: "inbox:D-9999" }))?.code, "not_found");
    assert.equal(
      errorOf(await raw("reader.open", { path: `inbox:${excluded.id}`, byteHash: opened.byteHash }))
        ?.code,
      "invalid_params",
    );
  }));
