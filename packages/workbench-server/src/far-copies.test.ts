import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { createCameFrom } from "./came-from.js";
import { createDocumentService } from "./documents.js";
import { createFarCopies } from "./far-copies.js";
import { PlaceError, type PlaceFiles } from "./places/place-files.js";
import { validateResult } from "./protocol.js";
import { sshService } from "./services/ssh.js";

const SERVER = ["/usr/libexec/openssh", "/usr/lib/openssh", "/usr/lib/ssh", "/usr/libexec"].some(
  (folder) => existsSync(join(folder, "sftp-server")),
);
const FORCES = "time,thrust\n1,2184\n";

function rig(t: TestContext, over: Partial<PlaceFiles> = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kq-copy-")));
  const project = join(home, "project");
  mkdirSync(project);
  const program = installFakeCluster(home);
  const root = join(home, "home", "joint");
  mkdirSync(join(root, "out", "deep"), { recursive: true });
  const put = (path: string, text: string | Buffer, at = "2026-12-29T10:00:00Z") => {
    writeFileSync(join(root, path), text);
    utimesSync(join(root, path), new Date(at), new Date(at));
  };
  put("out/forces-11.csv", FORCES);
  put("out/deep/log.txt", "level 1\n");
  const service = sshService({ env: { PATH: process.env.PATH ?? "" }, home, program });
  const files = service.backends[0]?.files?.("campus") as PlaceFiles;
  const cameFrom = createCameFrom({ projectDir: project });
  const documents = createDocumentService({
    projectDir: project,
    cameFrom,
    changed: () => undefined,
  });
  const told: number[] = [];
  const copies = createFarCopies({
    projectDir: project,
    folder: () => ({
      id: "F-1",
      computer: "campus",
      path: root,
      name: "joint",
      modules: [],
      before: "",
    }),
    at: (_, path, work) => {
      if (path.split("/").includes(".."))
        throw new Error("That is not a path inside of the folder.");
      return work({ ...files, ...over }, join(root, path));
    },
    ranBefore: () => ({ line: "sbatch mesh.slurm", number: "11", modules: ["gcc/12"] }),
    documents,
    cameFrom,
    now: () => new Date("2026-12-29T12:00:00Z"),
    copied: ({ bytes }) => told.push(bytes),
  });
  t.after(() => {
    copies.close();
    files.close();
    rmSync(home, { recursive: true, force: true });
  });
  const here = (path: string) => join(project, path);
  const bring = (path: string, to = "data/joint", copy = "c") =>
    copies.bring({ copy, id: "F-1", path, to });
  return { copies, bring, documents, cameFrom, put, root, here, told, files };
}
const refused = (words: RegExp) => (error: unknown) => {
  assert.match((error as Error).message, words);
  return true;
};

describe("a copy of what is in another computer", { skip: !SERVER && "no sftp-server" }, () => {
  it("has where it came from, and what was run before it was written", async (t) => {
    const { bring, documents, here, copies } = rig(t);
    assert.deepEqual(await copies.measure({ id: "F-1", path: "out" }), { files: 2, bytes: 27 });
    const { path } = await bring("out/forces-11.csv");
    assert.equal(path, "data/joint/forces-11.csv");
    assert.equal(readFileSync(here(path), "utf8"), FORCES);
    const read = await documents.read({ path });
    assert.deepEqual(validateResult("files.read2", read), []);
    assert.deepEqual(read.came && { ...read.came, path: read.came.path.split("/").at(-1) }, {
      computer: "campus",
      path: "forces-11.csv",
      at: "2026-12-29T12:00:00.000Z",
      changed: false,
      line: "sbatch mesh.slurm",
      number: "11",
      modules: ["gcc/12"],
    });
    // It goes with the file to its new name, and another file with the old one did not come from there.
    await documents.rename({ from: path, to: "data/forces.csv" });
    assert.equal((await documents.read({ path: "data/forces.csv" })).came?.number, "11");
    writeFileSync(here("data/forces.csv"), "mine\n");
    const changed = await documents.read({ path: "data/forces.csv" });
    assert.equal(changed.came?.changed, true);
    await documents.delete({ path: "data/forces.csv", revision: changed.revision });
    writeFileSync(here("data/forces.csv"), "another\n");
    assert.equal((await documents.read({ path: "data/forces.csv" })).came, undefined);
  });

  it("takes a whole folder, and again only what is new there", async (t) => {
    const { bring, put, root, here } = rig(t);
    symlinkSync(root, join(root, "out", "deep", "round"));
    symlinkSync(join(root, "nothing"), join(root, "out", "broken"));
    mkdirSync(join(root, "out", ".git"));
    writeFileSync(join(root, "out", ".git", "HEAD"), "ref");
    rmSync(join(root, "out", "deep", "round"));
    symlinkSync(join(root, "out"), join(root, "out", "deep", "round"));
    assert.deepEqual(await bring("out"), { path: "data/joint/out" });
    assert.deepEqual(readdirSync(here("data/joint/out"), { recursive: true }).sort(), [
      "deep",
      join("deep", "log.txt"),
      "forces-11.csv",
    ]);
    put("out/deep/log.txt", "level 1\nlevel 2\n", "2026-12-29T11:00:00Z");
    await bring("out");
    assert.equal(readFileSync(here("data/joint/out/deep/log.txt"), "utf8"), "level 1\nlevel 2\n");
  });

  it("writes over nothing of the project, and says which file it is", async (t) => {
    const { bring, put, here, cameFrom } = rig(t);
    mkdirSync(here("data/joint"), { recursive: true });
    writeFileSync(here("data/joint/forces-11.csv"), "of the person\n");
    await assert.rejects(bring("out/forces-11.csv"), refused(/data\/joint\/forces-11\.csv is ano/));
    // With the same length it is known only when it is here.
    writeFileSync(here("data/joint/forces-11.csv"), FORCES.replace("2184", "9999"));
    await assert.rejects(bring("out/forces-11.csv"), refused(/is another file/));
    assert.match(readFileSync(here("data/joint/forces-11.csv"), "utf8"), /9999/);
    assert.deepEqual(readdirSync(here("data/joint")), ["forces-11.csv"]);
    // One that is the same already is told where it comes from.
    writeFileSync(here("data/joint/forces-11.csv"), FORCES);
    await bring("out/forces-11.csv");
    assert.equal(cameFrom.of("data/joint/forces-11.csv")?.computer, "campus");
    // And one that was changed here is not replaced.
    writeFileSync(here("data/joint/forces-11.csv"), "1\n");
    put("out/forces-11.csv", `${FORCES}2,2190\n`, "2026-12-29T11:00:00Z");
    await assert.rejects(bring("out/forces-11.csv"), refused(/was changed here/));
    await assert.rejects(bring("out/forces-11.csv", "../out"), refused(/inside/));
    await assert.rejects(bring("out/forces-11.csv", ".git"), refused(/\.git/));
    await assert.rejects(bring("out/forces-11.csv", ".kinquiria/notes"), refused(/./));
  });

  it("is not half of a file: one that is being written is refused, and one that stops leaves nothing", async (t) => {
    const first = rig(t);
    const big = Buffer.alloc(9 * 1024 * 1024, "a");
    first.put("out/big.bin", big);
    await first.bring("out/big.bin");
    assert.equal(readFileSync(first.here("data/joint/big.bin")).equals(big), true);
    assert.equal(first.told.at(0), 4 * 1024 * 1024);

    let parts = 0;
    let meanwhile = () => {};
    const { bring, copies, put, here } = rig(t, {
      readPart: async (_, from, bytes) => {
        parts += 1;
        meanwhile();
        return Buffer.alloc(Math.min(bytes, 9 * 1024 * 1024 - from), "a");
      },
    });
    put("out/big.bin", big);
    meanwhile = () => put("out/big.bin", "new\n", "2026-12-29T11:00:00Z");
    await assert.rejects(bring("out/big.bin"), refused(/is being written on campus/));
    put("out/big.bin", big);
    parts = 0;
    meanwhile = () => void copies.leave({ copy: "stopped" });
    await assert.rejects(bring("out/big.bin", "data", "stopped"), refused(/was stopped/));
    assert.equal(parts, 1);
    assert.deepEqual(readdirSync(here("data"), { recursive: true }), ["joint"]);
    assert.equal(existsSync(layoutPath(here("."), "cameFrom")), false);
  });

  it("keeps what had come when the connection is lost, and goes on from there", async (t) => {
    let asked = 0;
    let broken = true;
    const { bring, here, files, cameFrom } = rig(t, {
      readPart: (path, from, bytes) => {
        asked += 1;
        if (broken && path.endsWith("log.txt"))
          return new Promise((_, reject) => setTimeout(() => reject(new PlaceError("gone")), 100));
        return files.readPart(path, from, bytes);
      },
    });
    await assert.rejects(bring("out"));
    assert.equal(existsSync(here("data/joint/out/forces-11.csv")), true);
    assert.ok(cameFrom.of("data/joint/out/forces-11.csv"));
    broken = false;
    asked = 0;
    await bring("out");
    assert.equal(asked, 1);
  });

  it("goes there from the project too, whole or not at all, and writes over nothing", async (t) => {
    const { copies, here, root, told } = rig(t);
    mkdirSync(here("data/coupons/raw"), { recursive: true });
    writeFileSync(here("data/coupons/c01.csv"), "a,b\n1,2\n");
    writeFileSync(here("data/coupons/raw/c01.bin"), Buffer.from([0, 255, 10]));
    writeFileSync(here("data/coupons/.env"), "KEY=secret\n");
    const send = (path: string, to: string) => copies.send({ copy: "s", id: "F-1", path, to });
    const sent = await send("data/coupons", "in/data");
    validateResult("folders.send", sent);
    assert.deepEqual(sent, { path: "in/data/coupons", files: 2 });
    const there = join(root, "in/data/coupons");
    assert.deepEqual(readFileSync(join(there, "raw/c01.bin")), Buffer.from([0, 255, 10]));
    // What begins with a dot can have a secret.
    assert.deepEqual(readdirSync(there).sort(), ["c01.csv", "raw"]);
    assert.equal(told.at(-1), 11);

    // Again, only what is new goes.
    writeFileSync(here("data/coupons/c02.csv"), "a,b\n");
    assert.equal((await send("data/coupons", "in/data")).files, 1);

    writeFileSync(join(there, "c01.csv"), "a,b\n9,9\n");
    writeFileSync(here("data/coupons/c03.csv"), "new\n");
    await assert.rejects(send("data/coupons", "in/data"), refused(/c01.csv is another file there/));
    assert.equal(readFileSync(join(there, "c01.csv"), "utf8"), "a,b\n9,9\n");
    assert.equal(existsSync(join(there, "c03.csv")), false);

    assert.equal((await send("data/coupons/c03.csv", "")).path, "c03.csv");
    await assert.rejects(send("data/none", ""), refused(/is not in the project/));
    await assert.rejects(send("data/coupons", "../out"), refused(/not a path inside/));
    await assert.rejects(send("../x", ""));
  });
});
