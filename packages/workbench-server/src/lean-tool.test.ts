/** The managed Lean (ADR-0085), against a server on 127.0.0.1 with a small fake Lean and a few fake files of Mathlib. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { zstdCompressSync } from "node:zlib";
import { MATHLIB_FILES } from "./lean-mathlib-files.js";
import { createLeanTool, type LeanToolOptions, pinnedMathlib } from "./lean-tool.js";
import { assertRoom, type ReleaseAsset } from "./managed-tool.js";
import { sha256, tarTree } from "./managed-tool-fake.js";

const TOP = "lean-4.37.1-linux";
/** It "unpacks" a file as a module, with the C the real one leaves; the last is of a library that Mathlib needs. */
const LEANTAR = `#!/bin/sh
while read -r f; do n=$(basename "$f" .ltar); at="$3"
case "$n" in *27) at="$3/.lake/packages/batteries";; esac
mkdir -p "$at/.lake/build/lib/lean" "$at/.lake/build/ir"
cp "$f" "$at/.lake/build/lib/lean/$n.olean"; : > "$at/.lake/build/ir/$n.c"; done
`;
const archive = zstdCompressSync(
  tarTree([
    { name: `${TOP}/`, type: "5" },
    { name: `${TOP}/bin/`, type: "5" },
    { name: `${TOP}/bin/lean`, body: Buffer.from("#!/bin/sh\n"), mode: 0o755 },
    { name: `${TOP}/bin/leantar`, body: Buffer.from(LEANTAR), mode: 0o755 },
  ] as Parameters<typeof tarTree>[0]),
);
const files = new Map(
  Array.from({ length: 40 }, (_, n) => {
    const name = n.toString(16).padStart(16, "0");
    return [name, Buffer.from(`module ${n}`)] as const;
  }),
);
const digest = sha256(
  Buffer.concat([...files.values()].map((body) => Buffer.from(sha256(body), "hex"))),
);

let server: Server;
let origin = "";
/** What the store answers to a file, when it is not the file. */
let answer: (name: string, times: number) => number | Buffer | "hold" = () => 200;
const asked = new Map<string, number>();
before(async () => {
  server = createServer((request, response) => {
    if (request.url === "/lean") return void response.end(archive);
    const name = /^\/f\/(\w+)\.ltar$/.exec(request.url ?? "")?.[1] ?? "";
    const times = (asked.get(name) ?? 0) + 1;
    asked.set(name, times);
    const said = answer(name, times);
    if (said === "hold") return;
    if (typeof said === "number") {
      response.writeHead(said);
      response.end(said === 200 ? files.get(name) : "");
    } else response.end(said);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

describe("the managed Lean", {
  skip: process.platform === "win32" ? "a shell script" : false,
}, () => {
  let folder = "";
  let home = "";
  beforeEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
    folder = mkdtempSync(join(tmpdir(), "kq-lean-tool-"));
    home = join(folder, "lean");
    asked.clear();
    answer = () => 200;
  });
  after(() => rmSync(folder, { recursive: true, force: true }));
  const bytes = [...files.values()].reduce((sum, body) => sum + body.length, 0);
  const tool = (more: Partial<LeanToolOptions> = {}) =>
    createLeanTool({
      home,
      platform: "linux",
      arch: "x64",
      asset: {
        name: "lean.tar.zst",
        url: `${origin}/lean`,
        bytes: archive.length,
        sha256: sha256(archive),
        archive: "tar.zst",
      } satisfies ReleaseAsset,
      mathlib: { store: `${origin}/f`, names: [...files.keys()], bytes, digest },
      ...more,
    });
  const install = async (lean = tool()) => lean.wait(lean.download({ consent: true }).taskId);

  it("puts Lean and Mathlib in place, without the C, and counts both in the progress", async () => {
    const lean = tool();
    assert.equal(await lean.place(), undefined);
    const task = await install(lean);
    assert.equal(task.state, "done", task.error);
    assert.deepEqual(task.progress, {
      done: archive.length + bytes,
      total: archive.length + bytes,
    });
    const place = await lean.place();
    assert.equal(place?.root, join(home, TOP));
    assert.deepEqual(
      place?.libraries.map((folder) => readdirSync(folder).length),
      [files.size - 1, 1],
    );
    for (const folder of place?.libraries ?? [])
      assert.equal(existsSync(join(folder, "..", "..", "ir")), false);
    assert.deepEqual(readdirSync(home), [TOP]);
    assert.equal((await lean.status()).release?.bytes, archive.length + bytes);
    await lean.remove();
    assert.equal(existsSync(home), false);
  });
  it("asks again for a file the store did not give", async () => {
    answer = (_, times) => (times === 1 ? 503 : 200);
    assert.equal((await install()).state, "done");
  });
  it("one file that is another refuses them all and leaves nothing", async () => {
    answer = (name) => (name.endsWith("7") ? Buffer.from("module X") : 200);
    const task = await install();
    assert.equal(task.state, "failed");
    assert.equal(task.mismatch, true);
    assert.equal(existsSync(home), false);
  });
  it("a store that refuses is said by its name", async () => {
    answer = () => 404;
    assert.match((await install()).error ?? "", /127\.0\.0\.1.* answered 404/);
    assert.equal(existsSync(home), false);
  });
  it("is cancelled in the middle of Mathlib and leaves nothing", async () => {
    let held = () => {};
    const waiting = new Promise<void>((resolve) => {
      held = resolve;
    });
    answer = () => {
      held();
      return "hold";
    };
    const lean = tool();
    const { taskId } = lean.download({ consent: true });
    await waiting;
    lean.cancel({ taskId });
    assert.equal((await lean.wait(taskId)).state, "cancelled");
    assert.equal(existsSync(home), false);
  });
  it("names every file of the real Mathlib once", () => {
    const { names } = pinnedMathlib();
    assert.equal(names.length, MATHLIB_FILES.count);
    assert.equal(new Set(names).size, MATHLIB_FILES.count);
    assert.deepEqual([...names].sort(), names);
  });
});

describe("room on the disk", () => {
  it("refuses before anything is fetched, and says how much there is", async () => {
    await assert.rejects(
      assertRoom("/", 11e9, async () => 4.2e9),
      /needs 11\.0 GB of disk and there are 4\.2 GB free/,
    );
    await assertRoom("/", 11e9, async () => 12e9);
    await assertRoom("/", 11e9, async () => {
      throw new Error("no answer");
    });
  });
});
