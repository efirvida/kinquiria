/**
 * The Engram that the application brings and runs (ADR-0024, amendment of 2026-12-29). Its release is a stand-in on
 * 127.0.0.1, and `KINQUIRIA_REAL_ENGRAM` names a real program to be tried in its place.
 */
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type EngramMemory, openMemory } from "@kinquiria/harness";
import { createEngram, ENGRAM_RELEASE } from "./engram-tool.js";
import { createFixtureProject } from "./fixture.js";
import { FAKE_ENGRAM, type FakeMode, serveFakeEngramRelease } from "./managed-tool-fake.js";
import { NOW } from "./test-support.js";

const REAL = process.env.KINQUIRIA_REAL_ENGRAM;

// The stand-in is a script with a first line that Windows does not read.
describe("the Engram of the application", { skip: process.platform === "win32" }, () => {
  let dir: string;
  let project: string;
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "wb-engram-"));
    project = (await createFixtureProject(join(dir, "project"), { now: () => NOW })).projectDir;
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  let counter = 0;
  const place = () => {
    const base = join(dir, `c${++counter}`);
    return { home: join(base, "tools", "engram"), data: join(base, "memory") };
  };
  const put = (home: string, program = FAKE_ENGRAM as Buffer | string) => {
    const at = join(home, "bin", "engram");
    mkdirSync(join(home, "bin"), { recursive: true });
    if (program === FAKE_ENGRAM && REAL !== undefined) copyFileSync(REAL, at);
    else writeFileSync(at, program);
    chmodSync(at, 0o755);
  };
  const env = { PATH: process.env.PATH };
  const memoryOf = (engram: ReturnType<typeof createEngram>) =>
    openMemory(project, { address: engram.address }) as EngramMemory;
  const saved = { title: "Units", content: "Prefers MPa", type: "preference" } as const;

  async function downloaded(mode: FakeMode) {
    const release = await serveFakeEngramRelease(mode);
    const at = place();
    const engram = createEngram({ ...at, env: { ...env, ...release.env } });
    try {
      const { taskId } = engram.download({ consent: true });
      return { task: await engram.wait(taskId), status: await engram.status(), at };
    } finally {
      await engram.close();
      await release.close();
    }
  }

  it("is fetched with a yes, and of its archive only the program is kept", async () => {
    const { task, status, at } = await downloaded("good");
    assert.equal(task.state, "done");
    assert.deepEqual([status.installed, status.version], [true, "3.9.0"]);
    assert.deepEqual(readdirSync(at.home), ["bin"]);
    assert.deepEqual(readdirSync(join(at.home, "bin")), ["engram"]);
  });

  it("is not kept when it is not the file expected, or holds something else", async () => {
    for (const mode of ["wrong-hash", "bad-entry"] as const) {
      const { task, status, at } = await downloaded(mode);
      assert.equal(task.state, "failed");
      assert.equal(status.installed, false);
      assert.equal(existsSync(at.home), false);
    }
  });

  it("keeps the memory in the folder of the application, and another start finds it", async () => {
    const at = place();
    put(at.home);
    const first = createEngram({ ...at, env });
    assert.equal((await memoryOf(first).save(saved)).status, "ok");
    const address = await first.address();
    assert.ok("baseUrl" in address);
    assert.match(address.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
    // Another program of this computer does not read it: it needs the key of this run.
    assert.equal((await fetch(`${address.baseUrl}/observations?project=x`)).status, 401);
    await first.close();
    await assert.rejects(fetch(`${address.baseUrl}/health`));
    assert.equal(existsSync(join(at.data, ".engram")), false);

    const second = createEngram({ ...at, env });
    const list = await memoryOf(second).list();
    assert.ok(list.status === "ok");
    assert.deepEqual(
      list.memories.map(({ title }) => title),
      ["Units"],
    );
    // Without its program there is no memory, and what it kept is not deleted.
    await second.remove();
    const none = await memoryOf(second).list();
    assert.ok(none.status === "unavailable" && none.missing === true);
    assert.ok(readdirSync(at.data).length > 0);
    await second.close();
  });

  it("is started again when it ended by itself", async () => {
    const at = place();
    put(at.home);
    const engram = createEngram({ ...at, env });
    assert.equal((await memoryOf(engram).save(saved)).status, "ok");
    const before = await engram.address();
    engram.kill();
    let now = before;
    for (let n = 0; n < 100 && now === before; n++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      now = await engram.address();
    }
    assert.notDeepEqual(now, before);
    assert.equal((await memoryOf(engram).list()).status, "ok");
    await engram.close();
  });

  it("says why when it cannot start, and does not hold a turn while it is slow", async () => {
    const broken = place();
    put(broken.home, "#!/bin/sh\nexit 3\n");
    const engram = createEngram({ ...broken, env });
    const answer = await memoryOf(engram).list();
    assert.ok(answer.status === "unavailable" && answer.missing === undefined);
    assert.match(answer.reason, /could not be started/);
    await engram.close();

    const slow = place();
    put(slow.home, "#!/bin/sh\nexec sleep 30\n");
    const waiting = createEngram({ ...slow, env });
    const quick = openMemory(project, { address: waiting.address, timeoutMs: 100 }) as EngramMemory;
    const late = await quick.available();
    assert.ok(late !== true && /still starting/.test(late.reason));
    await waiting.close();
  });

  it("says why when its folder cannot be made, and is not started while it is taken away", async () => {
    const at = place();
    put(at.home);
    mkdirSync(join(at.data, ".."), { recursive: true });
    writeFileSync(at.data, "a file");
    const refused = createEngram({ ...at, env });
    const none = await refused.address();
    assert.ok("status" in none && /could not be started/.test(none.reason));
    await refused.close();

    const other = place();
    put(other.home);
    const engram = createEngram({ ...other, env });
    assert.ok("baseUrl" in (await engram.address()));
    const removed = engram.remove();
    const meanwhile = await engram.address();
    assert.ok("status" in meanwhile);
    await removed;
    await engram.close();
  });

  it("uses the server that the person names, and has a build for the six computers", async () => {
    const engram = createEngram({
      ...place(),
      env: { KINQUIRIA_ENGRAM_URL: "http://127.0.0.1:9" },
    });
    assert.deepEqual(await engram.address(), { baseUrl: "http://127.0.0.1:9" });
    await engram.close();
    assert.equal(Object.keys(ENGRAM_RELEASE.assets).length, 6);
  });
});
