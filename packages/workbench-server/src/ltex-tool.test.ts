/**
 * The managed LTeX+ (M8a of Phase M): a pinned release, a download that only runs with the person's consent, verified before
 * anything is unpacked, unpacked as a tree that cannot leave its folder, kept in `<app data>/tools/ltex-plus/`.
 * Everything runs against a server on 127.0.0.1 serving small fake archives; nothing leaves this machine.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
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
import { slashed } from "@kinquiria/core/slashes";
import {
  assetFor,
  createLtexTool,
  LTEX_RELEASE,
  overrideFrom,
  RELEASE_OVERRIDE_ENV,
  type ReleaseAsset,
  type ToolTask,
} from "./ltex-tool.js";
import { extractTarGz, extractZip } from "./managed-tool-archive.js";
import {
  serveArchive,
  sha256,
  type TarSpec,
  tarGzTree,
  type ZipSpec,
  zipTree,
} from "./managed-tool-fake.js";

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

const TOP = "ltex-ls-plus-19.0.0";
const LAUNCHER = `#!/bin/sh\necho '{"ltex-ls":"19.0.0","java":"21.0.10"}'\n`;
/** A tree like the real one: a launcher, jars, a runtime, and the links the JDK's legal folder is made of. */
const TREE: readonly TarSpec[] = [
  { name: "./" },
  { name: `./${TOP}/` },
  { name: `./${TOP}/bin/` },
  { name: `./${TOP}/bin/ltex-ls-plus`, body: LAUNCHER, mode: 0o755 },
  { name: `./${TOP}/lib/` },
  { name: `./${TOP}/lib/a.jar`, body: "jar-a" },
  { name: `./${TOP}/jdk/` },
  { name: `./${TOP}/jdk/legal/` },
  { name: `./${TOP}/jdk/legal/base/` },
  { name: `./${TOP}/jdk/legal/base/LICENSE`, body: "gpl" },
  { name: `./${TOP}/jdk/legal/desktop/` },
  { name: `./${TOP}/jdk/legal/desktop/LICENSE`, type: "2", link: "../base/LICENSE" },
  { name: `./${TOP}/LICENSE.md`, body: "mpl" },
];
const good = () => tarGzTree(TREE);
/** An archive bigger than the first kilobyte a held transfer sends, so the transfer is still going when a test acts. */
const big = (() => {
  let cached: Buffer | undefined;
  return () => {
    cached ??= tarGzTree([...TREE, { name: `./${TOP}/lib/big.bin`, body: randomBytes(300_000) }]);
    return cached;
  };
})();
const TREE_BYTES = "jar-a".length + "gpl".length + "mpl".length + LAUNCHER.length;

const assetOf = (bytes: Buffer, over: Partial<ReleaseAsset> = {}): ReleaseAsset => ({
  name: "ltex-fake.tar.gz",
  url: `${origin}/asset`,
  bytes: bytes.length,
  sha256: sha256(bytes),
  archive: "tar.gz",
  ...over,
});

const roots: string[] = [];
const fresh = () => {
  const root = mkdtempSync(join(tmpdir(), "kq-ltex-"));
  roots.push(root);
  return root;
};
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A tool over a fresh folder; `home` does not exist until something is fetched, as on a first run. */
function toolOver(asset: ReleaseAsset | undefined, over: { env?: Record<string, string> } = {}) {
  const root = fresh();
  const home = join(root, "tools", "ltex-plus");
  const tasks: ToolTask[] = [];
  const tool = createLtexTool({
    home,
    // No asset: a computer the release has no build for.
    platform: asset === undefined ? "freebsd" : "linux",
    arch: "x64",
    ...(asset === undefined ? {} : { asset }),
    ...(over.env === undefined ? {} : { env: over.env }),
    emit: (task) => tasks.push(task),
  });
  return { tool, home, root, tasks };
}
const downloadAndWait = async (tool: ReturnType<typeof createLtexTool>) => {
  const { taskId } = tool.download({ consent: true });
  return tool.wait(taskId);
};
const nothingLeft = (root: string) => {
  assert.equal(
    existsSync(join(root, "tools", "ltex-plus")),
    false,
    "the tool's folder was made and left",
  );
};

// ---- the pinned release --------------------------------------------------------------------------------------------------

describe("the pinned release", () => {
  const FACTS = {
    "linux-x64": [
      "ltex-ls-plus-19.0.0-linux-x64.tar.gz",
      321007604,
      "17a8e662883c9e55bae1549c491cd09b8dafbabe7d2778f4461470f577a0d80b",
    ],
    "linux-arm64": [
      "ltex-ls-plus-19.0.0-linux-aarch64.tar.gz",
      320101246,
      "bd3510582ef8ce5c12fdf3ebfe486e53da77d35cbd8b06650649cd82f570262a",
    ],
    "darwin-x64": [
      "ltex-ls-plus-19.0.0-mac-x64.tar.gz",
      318287250,
      "0cdd01ae4ccf9ef6869fb143a21b10cf27f6fbe25dd1f32d179e9e2065c6c998",
    ],
    "darwin-arm64": [
      "ltex-ls-plus-19.0.0-mac-aarch64.tar.gz",
      317090687,
      "9ad02da1bbbd784751ae18be7814013af9fb74539bdeebe5211acec4d2d85057",
    ],
    "win32-x64": [
      "ltex-ls-plus-19.0.0-windows-x64.zip",
      318290637,
      "d754234568443b1c93220bb34d09eded8ccab6db3e1c1655b932a252f5957a76",
    ],
    "win32-arm64": [
      "ltex-ls-plus-19.0.0-windows-aarch64.zip",
      316066313,
      "18c81f8f723d5c041317a7361b128767526213934a0bfd3471cb0c587482dc77",
    ],
  } as const;

  it("is 19.0.0 with each platform's asset (the one that bundles Java), size, sha256 and its URL on github.com", () => {
    assert.equal(LTEX_RELEASE.version, "19.0.0");
    for (const [key, [name, bytes, hash]] of Object.entries(FACTS)) {
      const asset = LTEX_RELEASE.assets[key];
      assert.ok(asset, key);
      assert.equal(asset.name, name);
      assert.equal(asset.bytes, bytes);
      assert.equal(asset.sha256, hash);
      assert.equal(
        asset.url,
        `https://github.com/ltex-plus/ltex-ls-plus/releases/download/19.0.0/${name}`,
      );
      assert.equal(asset.archive, name.endsWith(".zip") ? "zip" : "tar.gz");
    }
    assert.equal(Object.keys(LTEX_RELEASE.assets).length, 6);
  });

  it("picks the asset of the platform and has none for a platform it does not know", () => {
    assert.equal(assetFor("linux", "x64")?.name, FACTS["linux-x64"][0]);
    assert.equal(assetFor("win32", "x64")?.archive, "zip");
    assert.equal(assetFor("freebsd", "x64"), undefined);
    assert.equal(assetFor("linux", "ia32"), undefined);
  });

  it("is read from the server's own environment only, and only an https or loopback URL", () => {
    const entry = { url: "http://127.0.0.1:9/a", bytes: 3, sha256: "a".repeat(64) };
    assert.equal(overrideFrom({ [RELEASE_OVERRIDE_ENV]: JSON.stringify(entry) })?.url, entry.url);
    assert.equal(overrideFrom({}), undefined);
    assert.equal(
      overrideFrom({
        [RELEASE_OVERRIDE_ENV]: JSON.stringify({ ...entry, url: "http://example.com/a" }),
      }),
      undefined,
    );
  });
});

// ---- consent and the fetch -------------------------------------------------------------------------------------------------

describe("the download", () => {
  it("does nothing without the person's confirmation: no request, no folder", async () => {
    const { tool, root } = toolOver(assetOf(good()));
    served = 0;
    for (const params of [{}, { consent: false }, { consent: "yes" }, undefined])
      assert.throws(
        () => tool.download(params as never),
        (error: { code?: string }) => error.code === "confirmation_required",
      );
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(served, 0);
    assert.deepEqual(tool.list(), []);
    nothingLeft(root);
  });

  it("fetches, verifies, unpacks the whole tree and moves it into place; progress is in bytes", async () => {
    const archive = good();
    const { tool, home, tasks } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive });
    const task = await downloadAndWait(tool);
    assert.equal(task.state, "done", JSON.stringify(task));
    assert.equal(task.tool, "ltex-plus");
    assert.equal(task.host, "127.0.0.1");
    assert.deepEqual(tasks[0]?.state, "queued");
    assert.deepEqual(task.progress, { done: archive.length, total: archive.length });
    const top = join(home, TOP);
    assert.equal(readFileSync(join(top, "lib", "a.jar"), "utf8"), "jar-a");
    // Windows has no such modes.
    if (process.platform !== "win32") {
      assert.ok(
        (statSync(join(top, "bin", "ltex-ls-plus")).mode & 0o111) !== 0,
        "the launcher is executable",
      );
      assert.equal((statSync(join(top, "lib", "a.jar")).mode & 0o111) === 0, true);
    }
    // The link is a link, with its relative target, and it reads through.
    assert.equal(lstatSync(join(top, "jdk", "legal", "desktop", "LICENSE")).isSymbolicLink(), true);
    assert.equal(
      slashed(readlinkSync(join(top, "jdk", "legal", "desktop", "LICENSE"))),
      "../base/LICENSE",
    );
    assert.equal(readFileSync(join(top, "jdk", "legal", "desktop", "LICENSE"), "utf8"), "gpl");
    // Nothing but the install is left in the folder: no partial.
    assert.deepEqual(readdirSync(home), [TOP]);
  });

  it("status says what is on the disk, measured: version, launcher, the size of the tree", async () => {
    const { tool, home } = toolOver(assetOf(good()));
    behaviour = () => ({ body: good() });
    assert.equal((await tool.status()).installed, false);
    await downloadAndWait(tool);
    const status = await tool.status();
    assert.equal(status.installed, true);
    assert.equal(status.version, "19.0.0");
    assert.equal(status.path, join(home, TOP, "bin", "ltex-ls-plus"));
    assert.equal(status.keptIn, home);
    // The files and the link, each as the file system counts it (lstat), not a guess.
    let expected = 0;
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        const info = lstatSync(path);
        if (info.isDirectory()) walk(path);
        else expected += info.size;
      }
    };
    walk(join(home, TOP));
    assert.equal(status.diskBytes, expected);
    assert.ok((status.diskBytes ?? 0) >= TREE_BYTES);
  });

  it("status of a computer without it is plain: not installed, and what a download would be", async () => {
    const archive = good();
    const { tool, home } = toolOver(assetOf(archive, { programBytes: 123 }));
    // Without a copy the languages are those the application knows, so one can be chosen before the download.
    const { languages, ...status } = await tool.status();
    assert.ok(languages?.some(({ code, name }) => code === "fr" && name === "French"));
    assert.deepEqual(status, {
      installed: false,
      keptIn: home,
      release: { version: "19.0.0", host: "127.0.0.1", bytes: archive.length, programBytes: 123 },
    });
    assert.equal((await toolOver(undefined).tool.status()).release, undefined);
  });

  it("a release with no build for this computer is refused in words", () => {
    const { tool } = toolOver(undefined);
    assert.throws(
      () => tool.download({ consent: true }),
      (error: { code?: string; message: string }) =>
        error.code === "rejected" && /LTeX\+ has no build for freebsd/.test(error.message),
    );
  });

  it("follows a redirect, as GitHub's release URL does", async () => {
    const archive = good();
    const { tool } = toolOver(assetOf(archive, { url: `${origin}/start` }));
    behaviour = ({ url }) =>
      url === "/start"
        ? { body: Buffer.alloc(0), redirectTo: `${origin}/final` }
        : { body: archive };
    assert.equal((await downloadAndWait(tool)).state, "done");
    const host = `127.0.0.1:${new URL(origin).port}`;
    assert.deepEqual(tool.hosts(), [host, host]);
  });

  it("a wrong hash fails before anything is unpacked, and leaves nothing", async () => {
    const archive = good();
    const { tool, root } = toolOver(assetOf(archive, { sha256: "0".repeat(64) }));
    behaviour = () => ({ body: archive });
    const task = await downloadAndWait(tool);
    assert.equal(task.state, "failed");
    assert.match(task.error ?? "", /checksum/);
    assert.equal(task.mismatch, true);
    assert.match(task.error ?? "", /Nothing was installed/);
    nothingLeft(root);
  });

  it("a wrong size fails: too many bytes stop the transfer, too few are refused", async () => {
    const archive = good();
    behaviour = () => ({ body: archive });
    const small = toolOver(assetOf(archive, { bytes: archive.length - 5 }));
    const tooMany = await downloadAndWait(small.tool);
    assert.equal(tooMany.state, "failed");
    assert.match(tooMany.error ?? "", /larger than/);
    nothingLeft(small.root);
    const large = toolOver(assetOf(archive, { bytes: archive.length + 5 }));
    const tooFew = await downloadAndWait(large.tool);
    assert.equal(tooFew.state, "failed");
    assert.match(tooFew.error ?? "", /smaller than/);
    nothingLeft(large.root);
  });

  const REFUSED: readonly [string, readonly TarSpec[], RegExp][] = [
    [
      "a `..` name",
      [{ name: `${TOP}/../../evil`, body: "x" }],
      /entry this application will not unpack/,
    ],
    ["an absolute name", [{ name: "/tmp/kq-ltex-evil", body: "x" }], /will not unpack/],
    ["a drive letter", [{ name: "C:/evil", body: "x" }], /will not unpack/],
    [
      "a link to an absolute path",
      [{ name: `${TOP}/l`, type: "2", link: "/etc" }],
      /will not unpack/,
    ],
    [
      "a link that leaves the folder",
      [{ name: `${TOP}/l`, type: "2", link: "../../x" }],
      /will not unpack/,
    ],
    [
      "a file written through a link the archive made",
      [
        { name: `${TOP}/sub/` },
        { name: `${TOP}/l`, type: "2", link: "sub" },
        { name: `${TOP}/l/f`, body: "x" },
      ],
      /will not unpack/,
    ],
    [
      "a chain of links that leads out",
      [
        { name: `${TOP}/a/` },
        { name: `${TOP}/a/up`, type: "2", link: ".." },
        { name: `${TOP}/b`, type: "2", link: "a/up/../.." },
      ],
      /will not unpack/,
    ],
    ["a hard link", [{ name: `${TOP}/h`, type: "1", link: "x" }], /will not unpack/],
    ["a device", [{ name: `${TOP}/dev`, type: "3" }], /will not unpack/],
    [
      "the same file twice",
      [
        { name: `${TOP}/f`, body: "1" },
        { name: `${TOP}/f`, body: "2" },
      ],
      /twice/,
    ],
  ];
  // Windows takes ".." away before it follows a link, so that chain stays inside there.
  for (const [label, entries, message] of REFUSED)
    it(`refuses an archive with ${label}, and installs nothing`, {
      skip: process.platform === "win32" && label.startsWith("a chain"),
    }, async () => {
      const archive = tarGzTree(entries);
      const { tool, root } = toolOver(assetOf(archive));
      behaviour = () => ({ body: archive });
      const task = await downloadAndWait(tool);
      assert.equal(task.state, "failed", JSON.stringify(task));
      assert.match(task.error ?? "", message);
      assert.match(task.error ?? "", /Nothing was installed/);
      assert.equal(existsSync("/tmp/kq-ltex-evil"), false);
      nothingLeft(root);
    });

  it("an archive that is not a gzip, or that ends inside a file, is damaged: said in words, nothing installed", async () => {
    for (const archive of [
      Buffer.from("this is not an archive at all"),
      (() => {
        const tar = tarGzTree([{ name: `${TOP}/big`, body: randomBytes(5000) }]);
        return Buffer.concat([tar.subarray(0, 40)]);
      })(),
    ]) {
      const { tool, root } = toolOver(assetOf(archive));
      behaviour = () => ({ body: archive });
      const task = await downloadAndWait(tool);
      assert.equal(task.state, "failed");
      assert.match(task.error ?? "", /damaged/);
      assert.match(task.error ?? "", /Nothing was installed/);
      nothingLeft(root);
    }
  });

  it("a connection dropped midway fails in words, with the bytes it had, and leaves nothing", async () => {
    const archive = good();
    const { tool, root } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive, cutAt: Math.floor(archive.length / 2) });
    const task = await downloadAndWait(tool);
    assert.equal(task.state, "failed");
    assert.match(task.error ?? "", /closed after/);
    assert.notEqual(task.offline, true);
    nothingLeft(root);
  });

  it("and is restartable: the same tool fetches again from the beginning after a failure", async () => {
    const archive = good();
    const { tool, home } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive, cutAt: 100 });
    assert.equal((await downloadAndWait(tool)).state, "failed");
    behaviour = () => ({ body: archive });
    assert.equal((await downloadAndWait(tool)).state, "done");
    assert.equal(existsSync(join(home, TOP, "bin", "ltex-ls-plus")), true);
  });

  it("cancel stops the transfer and leaves nothing", async () => {
    const archive = big();
    const { tool, root } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive, hold: true });
    const { taskId } = tool.download({ consent: true });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(tool.cancel({ taskId }).taskId, taskId);
    const task = await tool.wait(taskId);
    assert.equal(task.state, "cancelled");
    nothingLeft(root);
  });

  it("no network says so, and is told from a dropped connection by the error", async () => {
    const archive = good();
    const dead = await serveArchive({
      archive,
      mode: "offline",
      envName: RELEASE_OVERRIDE_ENV,
      name: "x.tar.gz",
    });
    const { tool, root } = toolOver(overrideFrom(dead.env) as ReleaseAsset);
    const task = await downloadAndWait(tool);
    assert.equal(task.state, "failed");
    assert.equal(task.offline, true);
    assert.match(task.error ?? "", /cannot reach 127\.0\.0\.1/);
    nothingLeft(root);
  });

  it("a second request while one runs is the same task", async () => {
    const archive = big();
    const { tool } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive, hold: true });
    const first = tool.download({ consent: true });
    const second = tool.download({ consent: true });
    assert.equal(second.taskId, first.taskId);
    tool.cancel(first);
    await tool.wait(first.taskId);
  });

  it("sweeps a partial download that an earlier crash left", async () => {
    const archive = good();
    const { tool, home } = toolOver(assetOf(archive));
    await mkdir(join(home, ".partial-deadbeef"), { recursive: true });
    writeFileSync(join(home, ".partial-deadbeef", "asset"), "half");
    behaviour = () => ({ body: archive });
    assert.equal((await downloadAndWait(tool)).state, "done");
    assert.deepEqual(readdirSync(home), [TOP]);
  });

  it("a second download over an installed one replaces it whole", async () => {
    const archive = good();
    const { tool, home } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive });
    await downloadAndWait(tool);
    writeFileSync(join(home, TOP, "stale.txt"), "left from before");
    assert.equal((await downloadAndWait(tool)).state, "done");
    assert.equal(existsSync(join(home, TOP, "stale.txt")), false);
    assert.equal(existsSync(join(home, TOP, "lib", "a.jar")), true);
    assert.deepEqual(readdirSync(home), [TOP]);
  });

  it("an archive that is not one folder named for the version is refused", async () => {
    const archive = tarGzTree([{ name: "other/bin/ltex-ls-plus", body: LAUNCHER }]);
    const { tool, root } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive });
    const task = await downloadAndWait(tool);
    assert.equal(task.state, "failed");
    assert.match(task.error ?? "", new RegExp(`does not hold ${TOP}`));
    nothingLeft(root);
  });

  it("a name too long for the header, in a pax header, unpacks", async () => {
    const long = `${TOP}/${"d".repeat(60)}/${"e".repeat(60)}/file.txt`;
    const archive = tarGzTree([...TREE, { name: long, body: "long", pax: true }]);
    const { tool, home } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive });
    assert.equal((await downloadAndWait(tool)).state, "done");
    assert.equal(readFileSync(join(home, long), "utf8"), "long");
  });

  it("an archive with more entries or more bytes than the limits is refused", async () => {
    const archive = good();
    const file = join(fresh(), "a.tar.gz");
    writeFileSync(file, archive);
    for (const limits of [
      { maxEntries: 3, maxBytes: 1e9 },
      { maxEntries: 100, maxBytes: 5 },
    ]) {
      const out = fresh();
      await assert.rejects(extractTarGz(file, out, limits, new AbortController().signal), /more/);
    }
  });
});

// ---- the zip of Windows ----------------------------------------------------------------------------------------------------

describe("the zip of Windows", () => {
  const ZIP: readonly ZipSpec[] = [
    { name: `${TOP}/` },
    { name: `${TOP}/bin/` },
    { name: `${TOP}/bin/ltex-ls-plus.bat`, body: "@echo off\r\n", mode: 0o755 },
    { name: `${TOP}/lib/a.jar`, body: Buffer.concat([Buffer.from("jar"), randomBytes(5000)]) },
    { name: `${TOP}/lib/stored.txt`, body: "stored", stored: true },
  ];
  const write = (entries: readonly ZipSpec[]) => {
    const file = join(fresh(), "a.zip");
    writeFileSync(file, zipTree(entries));
    return file;
  };

  it("unpacks directories, deflated and stored files", async () => {
    const out = fresh();
    await extractZip(
      write(ZIP),
      out,
      { maxBytes: 1e9, maxEntries: 100 },
      new AbortController().signal,
    );
    assert.equal(readFileSync(join(out, TOP, "lib", "stored.txt"), "utf8"), "stored");
    assert.equal(readFileSync(join(out, TOP, "bin", "ltex-ls-plus.bat"), "utf8"), "@echo off\r\n");
    assert.equal(readFileSync(join(out, TOP, "lib", "a.jar")).length, 3 + 5000);
  });

  it("is fetched and installed through the tool, the launcher being the .bat", async () => {
    const archive = zipTree(ZIP);
    const root = fresh();
    const home = join(root, "tools", "ltex-plus");
    const tool = createLtexTool({
      home,
      platform: "win32",
      arch: "x64",
      asset: assetOf(archive, { archive: "zip" }),
    });
    behaviour = () => ({ body: archive });
    const task = await downloadAndWait(tool);
    assert.equal(task.state, "done", JSON.stringify(task));
    assert.equal((await tool.status()).path, join(home, TOP, "bin", "ltex-ls-plus.bat"));
  });

  for (const [label, entries] of [
    ["a `..` name", [{ name: `${TOP}/../../evil`, body: "x" }]],
    ["a backslash traversal", [{ name: `${TOP}\\..\\..\\evil`, body: "x" }]],
    ["a symbolic link", [{ name: `${TOP}/l`, body: "/etc", mode: 0o120777 }]],
  ] as const)
    it(`refuses ${label}`, async () => {
      const out = fresh();
      await assert.rejects(
        extractZip(
          write(entries),
          out,
          { maxBytes: 1e9, maxEntries: 100 },
          new AbortController().signal,
        ),
        /will not unpack/,
      );
    });

  it("refuses a file that is not the size or the checksum the directory states", async () => {
    const bytes = zipTree([{ name: `${TOP}/f`, body: "hello world", stored: true }]);
    const at = bytes.indexOf("hello world");
    bytes.write("HELLO world", at);
    const file = join(fresh(), "bad.zip");
    writeFileSync(file, bytes);
    await assert.rejects(
      extractZip(file, fresh(), { maxBytes: 1e9, maxEntries: 100 }, new AbortController().signal),
      /not what the archive states/,
    );
  });
});

// ---- removal ---------------------------------------------------------------------------------------------------------------

describe("the removal", () => {
  it("Remove LTeX+ deletes the tree and the folder it made, and nothing around it", async () => {
    const archive = good();
    const { tool, home, root } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive });
    await downloadAndWait(tool);
    writeFileSync(join(root, "tools", "neighbour.txt"), "mine");
    await tool.remove();
    assert.equal(existsSync(home), false);
    assert.equal(readFileSync(join(root, "tools", "neighbour.txt"), "utf8"), "mine");
    assert.equal((await tool.status()).installed, false);
  });

  it("a file the person put in the folder is not deleted, and the folder stays", async () => {
    const archive = good();
    const { tool, home } = toolOver(assetOf(archive));
    behaviour = () => ({ body: archive });
    await downloadAndWait(tool);
    writeFileSync(join(home, "mine.txt"), "keep");
    await tool.remove();
    assert.deepEqual(readdirSync(home), ["mine.txt"]);
  });

  it("removing while a download runs is refused; removing what is not there is not an error", async () => {
    const archive = big();
    const { tool } = toolOver(assetOf(archive));
    await tool.remove();
    behaviour = () => ({ body: archive, hold: true });
    const { taskId } = tool.download({ consent: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await assert.rejects(tool.remove(), (error: { code?: string }) => error.code === "conflict");
    tool.cancel({ taskId });
    await tool.wait(taskId);
  });
});
