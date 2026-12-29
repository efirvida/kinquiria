import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { type Running, startProgram } from "../remote-shell.js";
import type { PlaceProblem } from "./place-files.js";
import { sftpFiles } from "./sftp-files.js";

/** The program that `ssh` speaks to on the other side, here with no `ssh` between. */
const SERVER = [
  "/usr/libexec/openssh/sftp-server",
  "/usr/lib/openssh/sftp-server",
  "/usr/lib/ssh/sftp-server",
  "/usr/libexec/sftp-server",
].find((path) => existsSync(path));

const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const said = (problem: PlaceProblem) => (error: unknown) =>
  (error as { problem?: string }).problem === problem;

function rig(t: TestContext, start?: (stop: AbortSignal) => Running, more: readonly string[] = []) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "kq-sftp-")));
  const stops: AbortController[] = [];
  const files = sftpFiles({
    answerMs: 2000,
    start: async () => {
      const stop = new AbortController();
      stops.push(stop);
      return (
        start?.(stop.signal) ??
        startProgram(SERVER ?? "", ["-u", "022", ...more], {
          env: {},
          keep: false,
          signal: stop.signal,
        })
      );
    },
  });
  t.after(() => {
    files.close();
    for (const stop of stops) stop.abort();
    rmSync(folder, { recursive: true, force: true });
  });
  return { files, folder, cut: () => stops.at(-1)?.abort(), connections: () => stops.length };
}

describe("the files of another computer", {
  skip: SERVER === undefined && "no sftp-server",
}, () => {
  it("lists a folder, and tells a link as a link", async (t) => {
    const { files, folder } = rig(t);
    writeFileSync(join(folder, "día ñ.txt"), "12345");
    mkdirSync(join(folder, "runs"));
    symlinkSync("runs", join(folder, "last"));
    for (let n = 0; n < 300; n += 1) writeFileSync(join(folder, "runs", `case-${n}`), "");
    const all = (await files.list(folder)).sort((a, b) => (a.name < b.name ? -1 : 1));
    assert.deepEqual(
      all.map(({ name, kind }) => [name, kind]),
      [
        ["día ñ.txt", "file"],
        ["last", "link"],
        ["runs", "folder"],
      ],
    );
    assert.equal(all[0]?.bytes, 5);
    assert.ok(Math.abs((all[0]?.changed ?? 0) - Date.now()) < 60_000);
    assert.equal((await files.list(join(folder, "last"))).length, 300);
    assert.equal(await files.real(join(folder, "last")), join(folder, "runs"));
    await assert.rejects(files.list(join(folder, "none")), said("not_found"));
  });

  it("reads a whole file, a part of it, and refuses one that is too large", async (t) => {
    const { files, folder } = rig(t);
    const path = join(folder, "field.dat");
    const data = Buffer.from(Array.from({ length: 1_000_003 }, (_, n) => (n * 31) % 251));
    writeFileSync(path, data);
    writeFileSync(join(folder, "empty"), "");
    assert.ok((await files.read(path, 2_000_000)).equals(data));
    assert.equal((await files.read(join(folder, "empty"), 100)).length, 0);
    assert.ok((await files.readPart(path, 999_990, 500)).equals(data.subarray(999_990)));
    assert.ok((await files.readPart(path, 40_000, 70_000)).equals(data.subarray(40_000, 110_000)));
    assert.equal((await files.readPart(path, 2_000_000, 10)).length, 0);
    await assert.rejects(files.read(path, 1000), said("too_large"));
    await assert.rejects(files.read(folder, 1000), said("failed"));
  });

  it("writes a file whole, and never over what changed there", async (t) => {
    const { files, folder } = rig(t);
    const path = join(folder, "run.slurm");
    writeFileSync(path, "one");
    chmodSync(path, 0o775);
    const long = Buffer.alloc(300_000, "x");
    await files.write(path, long, sha("one"));
    assert.ok(readFileSync(path).equals(long));
    // Who can run it is as it was, whatever the mask of the account is.
    assert.equal(statSync(path).mode & 0o777, 0o775);
    writeFileSync(path, "somebody else");
    await assert.rejects(files.write(path, Buffer.from("mine"), sha(long)), said("changed"));
    assert.equal(readFileSync(path, "utf8"), "somebody else");
    await assert.rejects(files.write(path, Buffer.from("mine"), "new"), said("exists"));
    await files.write(join(folder, "new.py"), Buffer.from("print(1)"), "new");
    assert.equal(readFileSync(join(folder, "new.py"), "utf8"), "print(1)");
    symlinkSync("run.slurm", join(folder, "link"));
    await files.write(join(folder, "link"), Buffer.from("by the link"), sha("somebody else"));
    assert.ok(lstatSync(join(folder, "link")).isSymbolicLink());
    assert.equal(readFileSync(path, "utf8"), "by the link");
    // Nothing is left beside them.
    assert.deepEqual(readdirSync(folder).sort(), ["link", "new.py", "run.slurm"]);
  });

  it("takes the place of a file also where that is not done at once, and leaves nothing beside it", async (t) => {
    const { files, folder } = rig(t, undefined, ["-P", "posix-rename"]);
    const path = join(folder, "a.txt");
    writeFileSync(path, "old");
    await files.write(path, Buffer.from("new"), sha("old"));
    assert.equal(readFileSync(path, "utf8"), "new");
    assert.deepEqual(readdirSync(folder), ["a.txt"]);
  });

  // A server that can copy, and one that is told that it cannot: then it goes by way of this computer.
  for (const more of [[], ["-P", "copy-data"]])
    it(`copies a file with what may be done with it, and takes the place of nothing (${more.join(" ")})`, async (t) => {
      const { files, folder } = rig(t, undefined, more);
      const at = (name: string) => join(folder, name);
      const data = Buffer.alloc(1_300_000, "kinquiria ");
      writeFileSync(at("run.sh"), data);
      chmodSync(at("run.sh"), 0o555);
      await files.copy(at("run.sh"), at("run-copy.sh"));
      assert.ok(readFileSync(at("run-copy.sh")).equals(data));
      assert.equal(statSync(at("run-copy.sh")).mode & 0o777, 0o755);
      await assert.rejects(files.copy(at("run.sh"), at("run-copy.sh")), said("exists"));
      await assert.rejects(files.copy(at("none"), at("other")), said("not_found"));
      writeFileSync(at("empty"), "");
      await files.copy(at("empty"), at("empty-copy"));
      assert.equal(readFileSync(at("empty-copy"), "utf8"), "");
      assert.deepEqual(readdirSync(folder).sort(), [
        "empty",
        "empty-copy",
        "run-copy.sh",
        "run.sh",
      ]);
    });

  it("moves, makes and removes, and takes the place of nothing", async (t) => {
    const { files, folder } = rig(t);
    const at = (name: string) => files.join(folder, name);
    await files.makeFolder(at("a"));
    writeFileSync(at("f"), "f");
    writeFileSync(at("g"), "g");
    await assert.rejects(files.makeFolder(at("a")), said("exists"));
    await assert.rejects(files.move(at("f"), at("g")), said("exists"));
    await files.move(at("f"), files.join(at("a"), "f"));
    await assert.rejects(files.remove(at("a")), said("not_empty"));
    await files.remove(files.join(at("a"), "f"));
    await files.remove(at("a"));
    // A link goes, and what it goes to stays.
    mkdirSync(at("kept"));
    symlinkSync("kept", at("link"));
    await files.remove(at("link"));
    assert.deepEqual(readdirSync(folder).sort(), ["g", "kept"]);
    for (const name of ["..", "", "a/b"]) assert.throws(() => files.join(folder, name));
    const space = await files.space(folder);
    assert.ok(space !== undefined && space.total >= space.free && space.free > 0);
  });

  it("says that it was cut, and connects again by itself", async (t) => {
    const { files, folder, cut, connections } = rig(t);
    writeFileSync(join(folder, "f"), "f");
    await Promise.all([files.list(folder), files.list(folder), files.stat(folder)]);
    assert.equal(connections(), 1);
    const reading = files.readPart("/dev/zero", 0, 200_000_000);
    setTimeout(cut, 30);
    await assert.rejects(reading, said("gone"));
    assert.equal((await files.read(join(folder, "f"), 10)).toString(), "f");
    assert.equal(connections(), 2);
    files.close();
    await assert.rejects(files.list(folder), said("gone"));
  });
});

describe("a computer that does not speak as it should", {
  skip: process.platform === "win32",
}, () => {
  const program = (line: string) => (signal: AbortSignal) =>
    startProgram("sh", ["-c", line], { env: { PATH: "/usr/bin:/bin" }, keep: false, signal });

  it("says what it printed, when a greeting comes before the files", async (t) => {
    const { files } = rig(t, program("echo 'Welcome to the cluster'; cat"));
    await assert.rejects(files.list("/"), /Welcome to the cluster/);
  });
  it("says why it could not connect", async (t) => {
    const { files } = rig(t, program("echo 'Permission denied (publickey).' >&2; exit 255"));
    await assert.rejects(files.list("/"), /gone: Permission denied \(publickey\)\./);
  });
  it("does not wait for ever for one that says nothing", async (t) => {
    const { files } = rig(t, program("sleep 60"));
    await assert.rejects(files.list("/"), said("silent"));
  });
});
