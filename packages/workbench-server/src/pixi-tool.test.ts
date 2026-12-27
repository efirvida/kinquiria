/**
 * The pixi the application keeps (ADR-0061, amendment of 2026-12-23): offered when there is none, downloaded only after a
 * yes, checked, used last, and removed without touching an environment. The release is a stand-in on 127.0.0.1.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createFixtureProject } from "./fixture.js";
import { programFromTarGz } from "./managed-program.js";
import { type FakeMode, serveFakePixiRelease, tarGzTree } from "./managed-tool-fake.js";
import { PIXI_RELEASE } from "./pixi-tool.js";
import { createWorkbenchServer } from "./server.js";
import { NOW } from "./test-support.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "wb-pixi-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

let counter = 0;
/** A server on a computer whose only pixi is what the test puts in `bin`. */
async function computer(mode: FakeMode, own = false) {
  const base = join(dir, `c${++counter}`);
  const bin = join(base, "bin");
  mkdirSync(bin, { recursive: true });
  if (own) {
    writeFileSync(join(bin, "pixi"), "#!/bin/sh\necho pixi 0.50.0\n");
    chmodSync(join(bin, "pixi"), 0o755);
  }
  const release = await serveFakePixiRelease(mode);
  const dataDir = join(base, "data");
  const fixture = await createFixtureProject(join(base, "project"), { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    dataDir,
    now: () => NOW,
    watch: false,
    env: { ...process.env, ...release.env },
    environments: { home: join(base, "home"), env: { PATH: bin } },
  });
  const call = async (method: string, params: unknown) => {
    const answer = await server.handle({ id: "1", method, params });
    if ("error" in answer && answer.error !== undefined) throw new Error(answer.error.message);
    return (answer as { result: unknown }).result as never;
  };
  type Status = {
    pixi: { found: boolean; managed?: boolean; version?: string; release?: { bytes: number } };
  };
  const status = async () => (await call("environments.status", {})) as Status;
  const download = async () => {
    const { taskId } = (await call("environments.pixi.download", { consent: true })) as {
      taskId: string;
    };
    for (;;) {
      const { tasks } = (await call("tasks.list", {})) as {
        tasks: { id: string; state: string; error?: string; offline?: boolean }[];
      };
      const task = tasks.find((one) => one.id === taskId);
      if (task !== undefined && task.state !== "queued" && task.state !== "running") return task;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  const close = async () => {
    await server.close();
    await release.close();
  };
  return { call, status, download, close, release, kept: join(dataDir, "tools", "pixi") };
}

describe("the pixi the application keeps", () => {
  it("pins one build, with its checksum, for every computer the application runs on", () => {
    for (const [key, asset] of Object.entries(PIXI_RELEASE.assets)) {
      assert.match(asset.sha256, /^[0-9a-f]{64}$/, key);
      assert.ok(asset.url.includes(`/v${PIXI_RELEASE.version}/`), key);
      assert.equal(asset.archive, key.startsWith("win32") ? "zip" : "tar.gz");
    }
  });

  it("is offered, not fetched, until the person says yes; then it is found, and can be removed", {
    skip: process.platform === "win32" && "the stand-in program is a script of the shell",
  }, async () => {
    const pc = await computer("good");
    try {
      const before = await pc.status();
      assert.equal(before.pixi.found, false);
      assert.ok((before.pixi.release?.bytes ?? 0) > 0);
      await assert.rejects(pc.call("environments.pixi.download", {}));
      await assert.rejects(pc.call("environments.pixi.download", { consent: false }));
      assert.equal(pc.release.served(), 0);
      assert.equal(existsSync(pc.kept), false);
      assert.equal((await pc.download()).state, "done");
      const after = await pc.status();
      assert.deepEqual(
        [after.pixi.found, after.pixi.managed, after.pixi.version],
        [true, true, "0.87.0"],
      );
      await pc.call("environments.pixi.remove", {});
      assert.equal((await pc.status()).pixi.found, false);
      assert.equal(existsSync(pc.kept), false);
    } finally {
      await pc.close();
    }
  });

  it("gives way to the person's own pixi, which removing leaves alone", {
    skip: process.platform === "win32" && "the stand-in program is a script of the shell",
  }, async () => {
    const pc = await computer("good", true);
    try {
      await pc.download();
      for (const step of ["downloaded", "removed"]) {
        const { pixi } = await pc.status();
        assert.deepEqual([pixi.version, pixi.managed], ["0.50.0", undefined], step);
        await pc.call("environments.pixi.remove", {});
      }
    } finally {
      await pc.close();
    }
  });

  for (const mode of ["wrong-hash", "bad-entry", "drop", "offline"] as const)
    it(`a download that goes wrong (${mode}) says so and leaves nothing`, async () => {
      const pc = await computer(mode);
      try {
        const task = await pc.download();
        assert.equal(task.state, "failed");
        assert.ok((task.error ?? "").length > 0);
        assert.equal(task.offline === true, mode === "offline");
        assert.equal((await pc.status()).pixi.found, false);
        assert.equal(existsSync(join(pc.kept, "bin")), false);
      } finally {
        await pc.close();
      }
    });
});

it("a header that says only the time of the file is read past, and one that renames it is refused", () => {
  const read = (pax: true | "time") =>
    programFromTarGz(tarGzTree([{ name: "pixi", body: "program", pax }]), "pixi").toString();
  assert.equal(read("time"), "program");
  assert.throws(() => read(true), /will not unpack/);
});
