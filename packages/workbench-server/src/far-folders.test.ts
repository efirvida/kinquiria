import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { createFarFolders } from "./far-folders.js";
import { parseNotebook } from "./ipynb.js";
import type { PlaceFiles } from "./places/place-files.js";
import { validateResult } from "./protocol.js";
import { sshService } from "./services/ssh.js";

const SERVER = ["/usr/libexec/openssh", "/usr/lib/openssh", "/usr/lib/ssh", "/usr/libexec"].some(
  (folder) => existsSync(join(folder, "sftp-server")),
);

/** A cluster that answers here, reached as in the application: by the `ssh` of its service. */
function rig(t: TestContext, idleMs?: number) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kq-far-")));
  const program = installFakeCluster(home);
  const there = join(home, "home");
  mkdirSync(join(there, "joint", "scripts"), { recursive: true });
  mkdirSync(join(there, "joint", "logs"));
  mkdirSync(join(there, ".config"));
  writeFileSync(join(there, "joint", "scripts", "mesh.slurm"), "#!/bin/bash\n#SBATCH -p cpu\n");
  const service = sshService({ env: { PATH: process.env.PATH ?? "" }, home, program });
  const names = ["campus"];
  let opened = 0;
  let closed = 0;
  const folders = createFarFolders({
    machineOf: () => undefined,
    gone: () => undefined,
    toolsOf: () => ({ modules: undefined, queue: undefined, before: "" }),
    knownFile: join(home, "known.json"),
    now: () => new Date(),
    listFile: join(home, "folders.json"),
    computers: () => names,
    open: (name) => {
      opened += 1;
      const files = service.backends[0]?.files?.(name) as PlaceFiles;
      return {
        ...files,
        close: () => {
          closed += 1;
          files.close();
        },
      };
    },
    ...(idleMs === undefined ? {} : { idleMs }),
  });
  t.after(() => {
    folders.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { folders, there, home, names, counts: () => ({ opened, closed }) };
}
const says = (words: RegExp, code?: string) => (error: unknown) => {
  assert.match((error as Error).message, words);
  if (code !== undefined) assert.equal((error as { code?: string }).code, code);
  return true;
};

describe("an analysis in a folder of another computer", {
  skip: !SERVER && "no sftp-server",
}, () => {
  it("is chosen from where the person begins there, and kept with the project", async (t) => {
    const { folders, there, names } = rig(t);
    const start = await folders.look({ computer: "campus" });
    assert.deepEqual(validateResult("folders.look", start), []);
    assert.equal(start.path, there);
    // What begins with a dot is not where anybody works.
    assert.deepEqual(start.folders, ["joint"]);
    assert.equal(
      (await folders.look({ computer: "campus", path: start.above ?? "" })).path,
      join(there, ".."),
    );
    const { folder } = await folders.add({ computer: "campus", path: `${there}/joint/` });
    assert.equal(folder.path, join(there, "joint"));
    assert.equal(folder.name, "joint");
    // The same one again is the one that there is.
    assert.equal(
      (await folders.add({ computer: "campus", path: join(there, "joint") })).folder.id,
      folder.id,
    );
    assert.deepEqual(folders.list(), { folders: [folder], computers: ["campus"], machines: [] });
    await assert.rejects(
      folders.look({ computer: "campus", path: "/none" }),
      says(/There is no such folder on campus/, "not_found"),
    );
    // Whoever begins has no folder yet: it is made there, with the one above it.
    const made = await folders.look({ computer: "campus", path: "~/studies/new/", make: true });
    assert.equal(made.path, join(there, "studies", "new"));
    assert.deepEqual(made.folders, []);
    // The same words open it as look at it.
    const written = await folders.add({ computer: "campus", path: "~/studies/new/" });
    assert.equal(written.folder.path, made.path);
    await folders.remove({ id: written.folder.id });
    assert.deepEqual((await folders.look({ computer: "campus", path: "~" })).folders, [
      "joint",
      "studies",
    ]);
    await assert.rejects(
      folders.add({ computer: "campus", path: join(there, "joint/scripts/mesh.slurm") }),
      says(/That is a file/),
    );
    await folders.remove({ id: folder.id });
    assert.deepEqual(folders.list().folders, []);
    assert.ok(existsSync(join(there, "joint", "scripts", "mesh.slurm")));
    names.length = 0;
    await assert.rejects(folders.look({ computer: "campus" }), says(/not in the list/));
  });

  it("shows its files, folders first, and what a link goes to", async (t) => {
    const { folders, there } = rig(t);
    writeFileSync(join(there, "joint", "case-10.txt"), "");
    writeFileSync(join(there, "joint", "case-9.txt"), "123");
    symlinkSync("logs", join(there, "joint", "last"));
    symlinkSync("nowhere", join(there, "joint", "lost"));
    const { folder } = await folders.add({ computer: "campus", path: join(there, "joint") });
    const tree = await folders.tree({ id: folder.id });
    assert.deepEqual(validateResult("folders.tree", tree), []);
    assert.deepEqual(
      tree.entries.map(({ name, kind }) => `${kind} ${name}`),
      ["dir last", "dir logs", "dir scripts", "file case-9.txt", "file case-10.txt", "file lost"],
    );
    const inside = await folders.tree({ id: folder.id, dir: "scripts" });
    assert.equal(inside.entries[0]?.path, "scripts/mesh.slurm");
    for (const dir of ["..", "scripts/../..", "/etc", "a//b"])
      assert.throws(() => folders.tree({ id: folder.id, dir }), says(/not a path inside/));
  });

  it("opens a text and saves it there, never over what somebody changed", async (t) => {
    const { folders, there } = rig(t);
    const file = join(there, "joint", "scripts", "mesh.slurm");
    const { folder } = await folders.add({ computer: "campus", path: join(there, "joint") });
    const one = { id: folder.id, path: "scripts/mesh.slurm" };
    const read = await folders.read(one);
    assert.deepEqual(validateResult("folders.read", read), []);
    assert.equal(read.format, "text");
    assert.deepEqual(read.content, { text: "#!/bin/bash\n#SBATCH -p cpu\n" });
    const { revision } = await folders.write({
      ...one,
      text: "año\n",
      baseRevision: read.revision,
    });
    assert.equal(readFileSync(file, "utf8"), "año\n");
    assert.equal((await folders.read(one)).revision, revision);
    writeFileSync(file, "of somebody else");
    await assert.rejects(
      folders.write({ ...one, text: "mine", baseRevision: revision }),
      (error) => {
        assert.equal((error as { code?: string }).code, "conflict");
        return true;
      },
    );
    assert.equal(readFileSync(file, "utf8"), "of somebody else");
    // A text in the encoding of old programs keeps it.
    writeFileSync(file, Buffer.from("a\xf1o", "latin1"));
    const old = await folders.read(one);
    assert.equal(old.encoding, "latin1");
    await folders.write({ ...one, text: "caña", encoding: "latin1", baseRevision: old.revision });
    assert.deepEqual(readFileSync(file), Buffer.from("ca\xf1a", "latin1"));
  });

  it("shows the end of a very long text, only to read, and says what is no text", async (t) => {
    const { folders, there } = rig(t);
    const { folder } = await folders.add({ computer: "campus", path: join(there, "joint") });
    const lines = Array.from({ length: 200_000 }, (_, n) => `Time = ${n} residual ñ`);
    writeFileSync(join(there, "joint", "logs", "solver.log"), `${lines.join("\n")}\n`);
    writeFileSync(join(there, "joint", "mesh.bin"), Buffer.from([0, 1, 2, 0, 255, 254]));
    const log = await folders.read({ id: folder.id, path: "logs/solver.log" });
    assert.deepEqual(validateResult("folders.read", log), []);
    assert.equal(log.limit?.editable, false);
    const shown = (log.content as { text: string }).text;
    assert.match(shown, /^Time = \d+ residual ñ\n/);
    assert.ok(shown.endsWith("Time = 199999 residual ñ\n"));
    await assert.rejects(
      folders.write({
        id: folder.id,
        path: "logs/solver.log",
        text: "",
        baseRevision: log.revision,
      }),
      says(/only to read/),
    );
    const mesh = await folders.read({ id: folder.id, path: "mesh.bin" });
    assert.deepEqual(validateResult("folders.read", mesh), []);
    assert.equal(mesh.format, "binary");
    await assert.rejects(folders.read({ id: folder.id, path: "logs" }), says(/not a file/));
  });

  it("makes, renames and deletes there, and takes the place of nothing", async (t) => {
    const { folders, there } = rig(t);
    const { folder } = await folders.add({ computer: "campus", path: join(there, "joint") });
    const { id } = folder;
    await folders.create({ id, path: "notes.md" });
    await assert.rejects(folders.create({ id, path: "notes.md" }), says(/already something/));
    await folders.mkdir({ id, path: "results" });
    writeFileSync(join(there, "joint", "results", "f.csv"), "a\n1\n");
    const copies = [
      await folders.duplicate({ id, path: "results/f.csv" }),
      await folders.duplicate({ id, path: "results/f.csv" }),
    ].map(({ path }) => path);
    assert.deepEqual(copies, ["results/f-copy.csv", "results/f-copy-2.csv"]);
    for (const path of ["results/f.csv", ...copies]) {
      assert.equal(readFileSync(join(there, "joint", path), "utf8"), "a\n1\n");
      await folders.delete({ id, path });
    }
    await folders.rename({ id, from: "notes.md", to: "results/notes.md" });
    await assert.rejects(folders.delete({ id, path: "results" }), says(/not empty/));
    await folders.delete({ id, path: "results/notes.md" });
    await folders.delete({ id, path: "results" });
    assert.ok(!existsSync(join(there, "joint", "results")));
    // A new notebook is one with nothing in it, and not an empty file.
    await folders.create({ id, path: "forces.ipynb" });
    assert.equal(
      parseNotebook(readFileSync(join(there, "joint", "forces.ipynb"), "utf8")).nbformat,
      4,
    );
    // The folder itself is never what is deleted.
    assert.throws(() => folders.delete({ id, path: "" }), says(/not a path inside/));
  });

  it("says that the computer does not answer, and goes on when it does", async (t) => {
    const { folders, there, home } = rig(t, 50);
    const { folder } = await folders.add({ computer: "campus", path: join(there, "joint") });
    // The connection that nobody uses was closed: the next thing opens another.
    await new Promise((resolve) => setTimeout(resolve, 150));
    writeFileSync(join(home, "down"), "");
    await assert.rejects(
      folders.tree({ id: folder.id }),
      says(/campus does not answer.*timed out/),
    );
    rmSync(join(home, "down"));
    assert.equal((await folders.tree({ id: folder.id })).entries.length, 2);
  });

  it("uses one connection for a computer, and closes it with its last folder", async (t) => {
    const { folders, there, counts } = rig(t);
    const { folder } = await folders.add({ computer: "campus", path: join(there, "joint") });
    await Promise.all(["", "scripts", "logs"].map((dir) => folders.tree({ id: folder.id, dir })));
    assert.deepEqual(counts(), { opened: 1, closed: 0 });
    await folders.remove({ id: folder.id });
    assert.deepEqual(counts(), { opened: 1, closed: 1 });
  });
});
