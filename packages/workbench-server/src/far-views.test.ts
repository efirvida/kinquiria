import assert from "node:assert/strict";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { revisionOf } from "./documents.js";
import { createFarViews } from "./far-views.js";
import type { PlaceFiles } from "./places/place-files.js";
import { validateEvent, validateResult } from "./protocol.js";
import { sshService } from "./services/ssh.js";

const SERVER = ["/usr/libexec/openssh", "/usr/lib/openssh", "/usr/lib/ssh", "/usr/libexec"].some(
  (folder) => existsSync(join(folder, "sftp-server")),
);
const FORCES = "time,thrust\n1,2184\n2,2190\n";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function rig(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kq-view-")));
  const program = installFakeCluster(home);
  const root = join(home, "home", "joint");
  mkdirSync(root, { recursive: true });
  const service = sshService({ env: { PATH: process.env.PATH ?? "" }, home, program });
  const files = service.backends[0]?.files?.("campus") as PlaceFiles;
  const told: { bytes: number; of: number }[] = [];
  let parts = 0;
  const dir = join(home, "project", "seen");
  const views = createFarViews({
    dir,
    at: (_, path, work) =>
      work(
        {
          ...files,
          readPart: (...asked) => {
            parts += 1;
            return files.readPart(...asked);
          },
        },
        join(root, path),
      ),
    reading: (data) => {
      assert.deepEqual(validateEvent({ event: "folders.reading", data }), []);
      told.push(data);
    },
  });
  t.after(async () => {
    await views.close();
    files.close();
    rmSync(home, { recursive: true, force: true });
  });
  const read = async (path: string) => {
    const answer = await views.read({ id: "F-1", path });
    if (answer !== undefined) assert.deepEqual(validateResult("folders.read", answer), []);
    return answer;
  };
  const view = (method: "files.read" | "files.rows", params: object) =>
    views.view({ id: "F-1", method, params }) as Promise<Record<string, unknown>>;
  return { root, dir, views, read, view, told, parts: () => parts };
}

describe("a file of another computer in its viewer", { skip: !SERVER && "no sftp-server" }, () => {
  it("is a table with its columns, that can be changed, and is another one when it changed there", async (t) => {
    const { root, dir, read, views } = rig(t);
    writeFileSync(join(root, "forces.csv"), FORCES);
    const table = await read("forces.csv");
    assert.ok(table?.format === "csv");
    assert.deepEqual(table.facts, { delimiter: ",", columns: ["time", "thrust"], totalRows: 2 });
    assert.deepEqual(
      [table.path, table.content, table.limit, table.revision],
      ["forces.csv", { text: FORCES }, undefined, revisionOf(Buffer.from(FORCES))],
    );
    // The same length, in the same second.
    writeFileSync(join(root, "forces.csv"), FORCES.replace("2184", "9999"));
    assert.match(JSON.stringify((await read("forces.csv"))?.content), /9999/);
    assert.equal(readdirSync(dir).length, 1);
    views.leave("F-1");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(readdirSync(dir), []);
  });

  it("is brought once, and a table that is too long to be changed gives its rows", async (t) => {
    const { root, read, view, parts } = rig(t);
    const rows = Array.from({ length: 300_000 }, (_, n) => `${n},${n * 2}`);
    writeFileSync(join(root, "long.csv"), `a,b\n${rows.join("\n")}\n`);
    const [one, two] = await Promise.all([read("long.csv"), read("long.csv")]);
    assert.ok(one?.format === "csv" && one.content === undefined && one.limit !== undefined);
    assert.equal(two?.revision, one.revision);
    assert.equal(one.facts.totalRows, 300_000);
    const brought = parts();
    const page = await view("files.rows", { path: "long.csv", from: 299_999, count: 5 });
    assert.deepEqual([page.rows, page.revision], [[["299999", "599998"]], one.revision]);
    assert.equal(parts(), brought);
    // A job goes on writing it: what is looked at is what was opened, until it is read again.
    appendFileSync(join(root, "long.csv"), "300000,600000\n");
    assert.equal(
      (await view("files.rows", { path: "long.csv", from: 0, count: 1 })).revision,
      one.revision,
    );
    assert.equal(parts(), brought);
    const again = await read("long.csv");
    assert.ok(again?.format === "csv" && again.facts.totalRows === 300_001);
    await assert.rejects(view("files.rows", { path: "long.csv" }), /params/);
  });

  it("is a picture; a script and what has no viewer here are not of this", async (t) => {
    const { root, read, view } = rig(t);
    writeFileSync(join(root, "wake.png"), PIXEL);
    writeFileSync(join(root, "run.slurm"), "#SBATCH -n 1\n");
    assert.equal((await read("wake.png"))?.format, "image");
    const { dataUrl } = await view("files.read", { path: "wake.png" });
    assert.equal(dataUrl, `data:image/png;base64,${PIXEL.toString("base64")}`);
    assert.equal(await read("run.slurm"), undefined);
  });

  it("stays there when it is very large, until the person asks, who can stop it", async (t) => {
    const { root, dir, read, views, told, parts } = rig(t);
    const of = 60 * 1024 * 1024;
    writeFileSync(join(root, "fields.h5"), Buffer.from("\x89HDF\r\n\x1a\n", "latin1"));
    truncateSync(join(root, "fields.h5"), of);
    const asked = { id: "F-1", path: "fields.h5" };
    const large = await read("fields.h5");
    assert.deepEqual([large?.format, large?.bytes, parts()], ["binary", of, 0]);
    assert.ok(large?.limit);
    const stopped = views.fetch(asked);
    while (parts() < 2) await new Promise((resolve) => setTimeout(resolve, 1));
    views.unfetch(asked);
    await assert.rejects(stopped, /stopped/);
    assert.deepEqual(readdirSync(dir), []);
    await views.fetch(asked);
    assert.equal((await read("fields.h5"))?.format, "hdf5");
    for (const one of told) assert.ok(one.bytes <= of && one.of === of);
    await views.close();
    assert.equal(existsSync(dir), false);
  });
});
