/**
 * The managed Tectonic (ADR-0066 second amendment, M0): a pinned release, a download that only runs with the person's
 * consent, verified before anything is unpacked, kept in the application's own folder with its own package cache.
 * Everything here runs against a server on 127.0.0.1 serving a small fake archive; nothing leaves this machine.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { mkdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { good, PROGRAM, serveFakeRelease, sha, tarGz, zipOf } from "./tectonic-fake.js";
import {
  assetFor,
  createTectonicTool,
  overrideFrom,
  type ReleaseAsset,
  TECTONIC_RELEASE,
  type ToolTask,
} from "./tectonic-tool.js";

// ---- a server that plays GitHub ------------------------------------------------------------------------------------------

type Behaviour = (request: { url: string }) => {
  body: Buffer;
  cutAt?: number;
  hold?: boolean;
  redirectTo?: string;
  status?: number;
};
let server: Server;
let origin: string;
let behaviour: Behaviour = () => ({ body: good() });
let served = 0;
before(async () => {
  server = createServer((request, response) => {
    served++;
    const plan = behaviour({ url: request.url ?? "" });
    if (plan.redirectTo !== undefined) {
      response.writeHead(plan.status ?? 302, { location: plan.redirectTo });
      response.end();
      return;
    }
    response.writeHead(plan.status ?? 200, { "content-length": String(plan.body.length) });
    if (plan.hold === true) {
      // Sends a part and then waits for the client to give up.
      response.write(plan.body.subarray(0, Math.min(1024, plan.body.length)));
      request.on("close", () => response.destroy());
      return;
    }
    if (plan.cutAt !== undefined) {
      response.write(plan.body.subarray(0, plan.cutAt));
      setTimeout(() => request.socket.destroy(), 20);
      return;
    }
    response.end(plan.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const assetOf = (bytes: Buffer, over: Partial<ReleaseAsset> = {}): ReleaseAsset => ({
  name: "tectonic-fake.tar.gz",
  url: `${origin}/asset`,
  bytes: bytes.length,
  sha256: sha(bytes),
  archive: "tar.gz",
  ...over,
});

let scratch: string;
before(() => {
  scratch = mkdtempSync(join(tmpdir(), "wb-tectonic-"));
});
after(() => rmSync(scratch, { recursive: true, force: true }));

let counter = 0;
function newTool(asset: ReleaseAsset, platform: NodeJS.Platform = "linux") {
  const home = join(scratch, `t${++counter}`, "tools", "tectonic");
  const events: ToolTask[] = [];
  const tool = createTectonicTool({
    home,
    platform,
    arch: "x64",
    asset,
    version: "0.99.0",
    emit: (task) => events.push(task),
  });
  return { home, tool, events, parent: join(home, "..") };
}
const left = (home: string) => (existsSync(home) ? readdirSync(home) : []);

// ---- the pinned release --------------------------------------------------------------------------------------------------

describe("the pinned release", () => {
  const FACTS = {
    "linux-x64": [
      "tectonic-0.17.0-x86_64-unknown-linux-musl.tar.gz",
      10151914,
      "8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7",
    ],
    "linux-arm64": [
      "tectonic-0.17.0-aarch64-unknown-linux-musl.tar.gz",
      9926834,
      "b10954a95404f3ab2328d2fa59a5ebab8e657f893fab096f98be8db7c0c979b8",
    ],
    "darwin-x64": [
      "tectonic-0.17.0-x86_64-apple-darwin.tar.gz",
      21790177,
      "7c90ef5b6ddb1eb1937e4337add5237b79338e4b9676459fa91187d24d6cdf80",
    ],
    "darwin-arm64": [
      "tectonic-0.17.0-aarch64-apple-darwin.tar.gz",
      21704674,
      "a3f1cac7c5678f01661a92212f58480ae3b0634115d880dbc59e2953ded45667",
    ],
    "win32-x64": [
      "tectonic-0.17.0-x86_64-pc-windows-msvc.zip",
      21060223,
      "f61ce51f0b0ade1015b7de7ef368541c5424e9756ecbd0d7af97d6d48030845f",
    ],
  } as const;

  it("is version 0.17.0 with each platform's asset, size, sha256 and its one URL on github.com", () => {
    assert.equal(TECTONIC_RELEASE.version, "0.17.0");
    for (const [key, [name, bytes, hash]] of Object.entries(FACTS)) {
      const asset = TECTONIC_RELEASE.assets[key];
      assert.ok(asset, key);
      assert.equal(asset.name, name);
      assert.equal(asset.bytes, bytes);
      assert.equal(asset.sha256, hash);
      assert.equal(
        asset.url,
        `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.17.0/${name}`,
      );
    }
    assert.equal(Object.keys(TECTONIC_RELEASE.assets).length, 5);
  });

  it("picks the asset of the platform and has none for a platform it does not know", () => {
    assert.equal(assetFor("linux", "x64")?.name, FACTS["linux-x64"][0]);
    assert.equal(assetFor("win32", "x64")?.archive, "zip");
    assert.equal(assetFor("freebsd", "x64"), undefined);
    assert.equal(assetFor("linux", "ia32"), undefined);
  });
});

describe("the test-only release override", () => {
  const entry = { url: "http://127.0.0.1:9/a", bytes: 3, sha256: "a".repeat(64), name: "x.tar.gz" };
  it("reads one JSON entry from the server's own environment", () => {
    const got = overrideFrom({ KINQUIRIA_TEST_TECTONIC_RELEASE: JSON.stringify(entry) });
    assert.equal(got?.url, entry.url);
    assert.equal(got?.archive, "tar.gz");
  });
  it("is absent without the variable, and refuses what is not a plain http(s) loopback or https URL", () => {
    assert.equal(overrideFrom({}), undefined);
    assert.equal(overrideFrom({ KINQUIRIA_TEST_TECTONIC_RELEASE: "not json" }), undefined);
    for (const url of ["http://example.com/a", "file:///etc/passwd", "ftp://127.0.0.1/a"])
      assert.equal(
        overrideFrom({ KINQUIRIA_TEST_TECTONIC_RELEASE: JSON.stringify({ ...entry, url }) }),
        undefined,
        url,
      );
    assert.equal(
      overrideFrom({
        KINQUIRIA_TEST_TECTONIC_RELEASE: JSON.stringify({ ...entry, sha256: "short" }),
      }),
      undefined,
    );
  });
});

// ---- the download --------------------------------------------------------------------------------------------------------

describe("the download", () => {
  it("does nothing without the person's confirmation", async () => {
    const { tool, home } = newTool(assetOf(good()));
    served = 0;
    assert.throws(() => tool.download({} as never), /confirmation/);
    assert.throws(() => tool.download({ consent: false } as never), /confirmation/);
    assert.equal(served, 0);
    assert.equal(existsSync(home), false);
  });

  it("fetches, verifies, unpacks the one executable and moves it into place; progress is in bytes", async () => {
    const bytes = good();
    behaviour = () => ({ body: bytes });
    const { tool, home, events } = newTool(assetOf(bytes));
    const { taskId } = tool.download({ consent: true });
    const task = await tool.wait(taskId);
    assert.equal(task.state, "done", JSON.stringify(task));
    assert.deepEqual(task.progress, { done: bytes.length, total: bytes.length });
    assert.ok(events.some((e) => e.state === "running"));
    assert.ok(events.every((e) => e.kind === "managed_tool" && e.tool === "tectonic"));
    const binary = join(home, "bin", "tectonic");
    assert.equal(readFileSync(binary, "utf8"), PROGRAM.toString());
    // Windows has no such permission: there a program is known by its name.
    if (process.platform !== "win32")
      assert.ok((statSync(binary).mode & 0o111) !== 0, "executable");
    // Nothing else is left: no partial download, no archive.
    assert.deepEqual(left(home).sort(), ["bin"]);
    assert.deepEqual(readdirSync(join(home, "bin")), ["tectonic"]);
    const status = await tool.status();
    assert.equal(status.installed, true);
    // Nor does Windows run the stand-in, which is a script.
    if (process.platform !== "win32") assert.equal(status.version, "0.99.0");
    assert.equal(status.path, binary);
    assert.equal(status.programBytes, PROGRAM.length);
    assert.equal(status.cacheBytes, 0);
  });

  it("follows a redirect, as GitHub's release URL does", async () => {
    const bytes = good();
    behaviour = (request) =>
      request.url === "/asset"
        ? { body: Buffer.alloc(0), redirectTo: `${origin}/elsewhere` }
        : { body: bytes };
    const { tool } = newTool(assetOf(bytes));
    const task = await tool.wait(tool.download({ consent: true }).taskId);
    assert.equal(task.state, "done", JSON.stringify(task));
  });

  it("refuses a redirect to anything but https, or to a loopback http when the first URL was one", async () => {
    const bytes = good();
    behaviour = () => ({ body: Buffer.alloc(0), redirectTo: "file:///etc/passwd" });
    const { tool, home } = newTool(assetOf(bytes));
    const task = await tool.wait(tool.download({ consent: true }).taskId);
    assert.equal(task.state, "failed");
    assert.match(task.error ?? "", /redirect/i);
    assert.deepEqual(left(home), []);
  });

  it("a wrong hash fails before anything is unpacked, and leaves nothing", async () => {
    const bytes = good();
    behaviour = () => ({ body: bytes });
    const { tool, home } = newTool(assetOf(bytes, { sha256: "0".repeat(64) }));
    const task = await tool.wait(tool.download({ consent: true }).taskId);
    assert.equal(task.state, "failed");
    assert.match(task.error ?? "", /does not match/);
    assert.deepEqual(left(home), []);
    assert.equal((await tool.status()).installed, false);
  });

  it("a wrong size fails: too many bytes stop the transfer, too few are refused", async () => {
    const bytes = good();
    behaviour = () => ({ body: bytes });
    const bigger = newTool(assetOf(bytes, { bytes: bytes.length - 10 }));
    const a = await bigger.tool.wait(bigger.tool.download({ consent: true }).taskId);
    assert.equal(a.state, "failed");
    assert.match(a.error ?? "", /larger|size/i);
    assert.deepEqual(left(bigger.home), []);
    const smaller = newTool(assetOf(bytes, { bytes: bytes.length + 10 }));
    const b = await smaller.tool.wait(smaller.tool.download({ consent: true }).taskId);
    assert.equal(b.state, "failed");
    assert.deepEqual(left(smaller.home), []);
  });

  for (const [label, name] of [
    ["another name", "not-tectonic"],
    ["an absolute path", "/tmp/tectonic"],
    ["a parent directory", "../tectonic"],
    ["a nested path", "bin/tectonic"],
  ] as const)
    it(`refuses an archive entry with ${label} and writes nothing`, async () => {
      const bytes = tarGz([[name, PROGRAM]]);
      behaviour = () => ({ body: bytes });
      const { tool, home, parent } = newTool(assetOf(bytes));
      const task = await tool.wait(tool.download({ consent: true }).taskId);
      assert.equal(task.state, "failed");
      assert.match(task.error ?? "", /entry/i);
      assert.deepEqual(left(home), []);
      // Nothing was written beside the tool's folder either.
      assert.equal(existsSync(join(parent, "tectonic")), false);
      assert.equal(existsSync("/tmp/tectonic"), false);
    });

  it("refuses an archive that holds more than the one executable", async () => {
    const bytes = tarGz([
      ["tectonic", PROGRAM],
      ["extra", Buffer.from("x")],
    ]);
    behaviour = () => ({ body: bytes });
    const { tool, home } = newTool(assetOf(bytes));
    const task = await tool.wait(tool.download({ consent: true }).taskId);
    assert.equal(task.state, "failed");
    assert.deepEqual(left(home), []);
  });

  it("a connection dropped midway fails in words, with the bytes it had, and leaves nothing", async () => {
    const bytes = tarGz([["tectonic", randomBytes(200_000)]]);
    behaviour = () => ({ body: Buffer.concat([bytes, Buffer.alloc(50_000, 1)]), cutAt: 4000 });
    const { tool, home } = newTool(assetOf(bytes, { bytes: bytes.length + 50_000 }));
    const task = await tool.wait(tool.download({ consent: true }).taskId);
    assert.equal(task.state, "failed");
    assert.notEqual(task.offline, true);
    assert.match(task.error ?? "", /^The connection to 127\.0\.0\.1 closed after \d+ of \d+ MB\.$/);
    assert.deepEqual(left(home), []);
  });

  it("cancel stops the transfer and leaves nothing", async () => {
    const bytes = tarGz([["tectonic", randomBytes(300_000)]]);
    behaviour = () => ({ body: bytes, hold: true });
    const { tool, home } = newTool(assetOf(bytes));
    const { taskId } = tool.download({ consent: true });
    for (let i = 0; i < 100 && (tool.list()[0]?.progress?.done ?? 0) === 0; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok((tool.list()[0]?.progress?.done ?? 0) > 0, "bytes arrived");
    tool.cancel({ taskId });
    const task = await tool.wait(taskId);
    assert.equal(task.state, "cancelled");
    assert.deepEqual(left(home), []);
    assert.equal((await tool.status()).installed, false);
  });

  it("progress is the last bytes that arrived even when the transfer then stalls (the bar does not stop short)", async () => {
    const stand = await serveFakeRelease("slow");
    try {
      const asset = overrideFrom(stand.env) as ReleaseAsset;
      const { tool } = newTool(asset);
      const { taskId } = tool.download({ consent: true });
      const sent = Math.ceil(asset.bytes * 0.38);
      for (let i = 0; i < 100 && tool.list()[0]?.progress?.done !== sent; i++)
        await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(tool.list()[0]?.progress?.done, sent);
      tool.cancel({ taskId });
      assert.equal((await tool.wait(taskId)).state, "cancelled");
    } finally {
      await stand.close();
    }
  });

  it("no network says so, and is told from a dropped connection by the error", async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));
    const bytes = good();
    const { tool, home } = newTool(assetOf(bytes, { url: `http://127.0.0.1:${port}/asset` }));
    const task = await tool.wait(tool.download({ consent: true }).taskId);
    assert.equal(task.state, "failed");
    assert.equal(task.offline, true);
    assert.match(task.error ?? "", /127\.0\.0\.1/);
    assert.deepEqual(left(home), []);
  });

  it("a second request while one runs is the same task", async () => {
    const bytes = tarGz([["tectonic", randomBytes(300_000)]]);
    behaviour = () => ({ body: bytes, hold: true });
    const { tool } = newTool(assetOf(bytes));
    const first = tool.download({ consent: true });
    assert.equal(tool.download({ consent: true }).taskId, first.taskId);
    tool.cancel({ taskId: first.taskId });
    await tool.wait(first.taskId);
  });

  it("sweeps a partial download that an earlier crash left", async () => {
    const bytes = good();
    behaviour = () => ({ body: bytes });
    const { tool, home } = newTool(assetOf(bytes));
    await mkdir(join(home, ".partial-dead"), { recursive: true });
    writeFileSync(join(home, ".partial-dead", "asset"), "x");
    await tool.wait(tool.download({ consent: true }).taskId);
    assert.deepEqual(left(home).sort(), ["bin"]);
  });

  it("unpacks the zip of Windows: the one tectonic.exe", async () => {
    const bytes = zipOf("tectonic.exe", PROGRAM);
    behaviour = () => ({ body: bytes });
    const { tool, home } = newTool(assetOf(bytes, { archive: "zip" }), "win32");
    const task = await tool.wait(tool.download({ consent: true }).taskId);
    assert.equal(task.state, "done", JSON.stringify(task));
    assert.equal(readFileSync(join(home, "bin", "tectonic.exe"), "utf8"), PROGRAM.toString());
    const evil = zipOf("..\\tectonic.exe", PROGRAM);
    behaviour = () => ({ body: evil });
    const second = newTool(assetOf(evil, { archive: "zip" }), "win32");
    const failed = await second.tool.wait(second.tool.download({ consent: true }).taskId);
    assert.equal(failed.state, "failed");
    assert.deepEqual(left(second.home), []);
  });
});

// ---- what is kept and what is removed -------------------------------------------------------------------------------------

describe("the cache and the removal", () => {
  async function installed() {
    const bytes = good();
    behaviour = () => ({ body: bytes });
    const made = newTool(assetOf(bytes));
    await made.tool.wait(made.tool.download({ consent: true }).taskId);
    return made;
  }

  it("the cache is a folder of the application's own, and its size is what is in it", async () => {
    const { tool, home } = await installed();
    assert.equal(tool.cacheDir, join(home, "cache"));
    await mkdir(join(home, "cache", "files"), { recursive: true });
    writeFileSync(join(home, "cache", "files", "a"), Buffer.alloc(1000));
    writeFileSync(join(home, "cache", "b"), Buffer.alloc(234));
    assert.equal((await tool.status()).cacheBytes, 1234);
  });

  it("Clear package cache removes the cache and nothing else, and says what it freed", async () => {
    const { tool, home, parent } = await installed();
    await mkdir(join(home, "cache"), { recursive: true });
    writeFileSync(join(home, "cache", "a"), Buffer.alloc(500));
    writeFileSync(join(parent, "someone-else"), "keep");
    const freed = await tool.clearCache();
    assert.equal(freed.freedBytes, 500);
    assert.equal(existsSync(join(home, "cache")), false);
    assert.equal(existsSync(join(home, "bin", "tectonic")), true);
    assert.equal(readFileSync(join(parent, "someone-else"), "utf8"), "keep");
    assert.equal((await tool.status()).cacheBytes, 0);
  });

  it("Remove Tectonic removes the program, the cache and the folder it made, and nothing around it", async () => {
    const { tool, home, parent } = await installed();
    await mkdir(join(home, "cache"), { recursive: true });
    writeFileSync(join(home, "cache", "a"), "x");
    writeFileSync(join(parent, "someone-else"), "keep");
    await tool.remove();
    assert.equal(existsSync(home), false);
    assert.equal(readFileSync(join(parent, "someone-else"), "utf8"), "keep");
    assert.equal((await tool.status()).installed, false);
  });

  it("a file the person put in the folder is not deleted, and the folder stays", async () => {
    const { tool, home } = await installed();
    writeFileSync(join(home, "mine.txt"), "keep");
    await tool.remove();
    assert.deepEqual(left(home), ["mine.txt"]);
  });

  it("removing while a download runs is refused", async () => {
    const bytes = tarGz([["tectonic", randomBytes(300_000)]]);
    behaviour = () => ({ body: bytes, hold: true });
    const { tool } = newTool(assetOf(bytes));
    const { taskId } = tool.download({ consent: true });
    await assert.rejects(tool.remove(), /download/);
    tool.cancel({ taskId });
    await tool.wait(taskId);
  });

  it("status of a computer without it is plain: not installed, and what a download would be", async () => {
    const bytes = good();
    const { tool } = newTool(assetOf(bytes));
    const status = await tool.status();
    assert.deepEqual(
      { installed: status.installed, version: status.version, path: status.path },
      { installed: false, version: undefined, path: undefined },
    );
    assert.equal(status.release?.bytes, bytes.length);
    assert.equal(status.release?.version, "0.99.0");
    assert.equal(status.release?.host, "127.0.0.1");
    assert.equal(status.keptIn, tool.home);
  });
});
