import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type CopyPermission,
  type FoldersPort,
  folderTools,
  type LinePermission,
} from "./folder-tools.js";

const LINE = { folder: "F-1", path: "mesh.slurm", line: "LEVEL=1 sbatch mesh.slurm" };
function rig(options: { answers?: boolean[]; codes?: string[]; sizes?: number[] } = {}) {
  const asked: (LinePermission | CopyPermission)[] = [];
  const done: unknown[] = [];
  const answers = [...(options.answers ?? [true])];
  const codes = [...(options.codes ?? [])];
  const sizes = [...(options.sizes ?? [])];
  const port: FoldersPort = {
    analyses: () => {
      throw new Error("no analyses here");
    },
    list: async () => ({ folders: [] }),
    look: async (request) => request,
    run: async (id) =>
      id === "R-1" ? { run: { id }, printed: "x".repeat(9_000), errors: "" } : undefined,
    planLine: async ({ path, line }) => ({
      computer: "campus",
      folder: "/home/a/joint",
      path,
      line,
      modules: ["gcc/12"],
      code: codes.shift() ?? "srun true",
    }),
    start: async (request) => {
      done.push(request);
      return ["R-1-1"];
    },
    planCopy: async ({ path, to }) => ({
      computer: "campus",
      path,
      to: `${to}/${path}`,
      files: 2,
      bytes: sizes.shift() ?? 10,
    }),
    copy: async (request) => {
      done.push(request);
      return { path: "data/logs" };
    },
    planSend: async ({ path, to }) => ({
      computer: "campus",
      path,
      to: `/home/a/joint/${to}/${path}`,
      files: 1,
      bytes: sizes.shift() ?? 10,
    }),
    send: async (request) => {
      done.push(request);
      return { path: "scripts/peel.py" };
    },
  };
  const ui = {
    hasUI: true,
    confirm: async () => false,
    permit: async (_: string, __: string, permission: LinePermission | CopyPermission) => {
      asked.push(permission);
      return answers.shift() ?? false;
    },
  };
  const tools = folderTools(port);
  const run = async (name: string, params: object, context: object = { ui }) => {
    const answer = await tools
      .find((one) => one.name === name)
      ?.execute(params as never, context as never);
    return JSON.parse(answer?.content[0]?.text ?? "") as Record<string, unknown>;
  };
  return { run, asked, done };
}

it("a line runs only after the person saw it with its file, and again when the file changed", async () => {
  const { run, asked, done } = rig({
    answers: [true, true],
    codes: ["srun a", "srun b", "srun b"],
  });
  assert.deepEqual(await run("folders_run", LINE), { status: "started", runs: ["R-1-1"] });
  assert.deepEqual(
    asked.map((one) => one.kind === "line" && [one.line, one.code, one.moved ?? false]),
    [
      [LINE.line, "srun a", false],
      [LINE.line, "srun b", true],
    ],
  );
  assert.deepEqual(done, [LINE]);
});

it("nothing runs or is copied without an answer, nor a line that hides what it runs", async () => {
  const { run, asked, done } = rig({ answers: [false, false] });
  assert.equal((await run("folders_run", LINE)).status, "declined");
  const copy = { folder: "F-1", path: "logs", to: "data" };
  assert.equal((await run("folders_copy", copy)).status, "declined");
  assert.equal(asked.length, 2);
  assert.equal((await run("folders_run", { ...LINE, line: "sbatch other" })).status, "refused");
  const two = `${LINE.line}\nrm -r .`;
  assert.equal((await run("folders_run", { ...LINE, line: two })).status, "refused");
  for (const [name, params] of [["folders_run", LINE] as const, ["folders_copy", copy] as const])
    assert.equal((await run(name, params, {})).status, "unavailable");
  assert.equal(asked.length, 2);
  assert.deepEqual(done, []);
});

it("a file of the project goes there only when the person says so", async () => {
  const { run, asked, done } = rig({ answers: [false, true] });
  const peel = { folder: "F-1", path: "peel.py", to: "scripts" };
  assert.equal((await run("folders_send", peel)).status, "declined");
  assert.deepEqual(done, []);
  assert.deepEqual(await run("folders_send", peel), { status: "copied", path: "scripts/peel.py" });
  const [first] = asked;
  assert.ok(first?.kind === "copy" && first.there === true);
  assert.equal(first.to, "/home/a/joint/scripts/peel.py");
  assert.deepEqual(done, [peel]);
  assert.equal((await run("folders_send", peel, {})).status, "unavailable");
});

it("a run is read by its last part, and one that is not there is said", async () => {
  const { run } = rig();
  assert.match(String((await run("folders_read", { run: "R-1" })).printed), /^\(cut\) … x{8000}$/);
  assert.equal((await run("folders_read", { run: "R-2" })).status, "not_found");
  assert.deepEqual(await run("folders_read", { folder: "F-1", path: "a.log", end: true }), {
    folder: "F-1",
    path: "a.log",
    end: true,
  });
});

it("what is copied is what the person saw: when it changed meanwhile, they are asked again", async () => {
  for (const name of ["folders_send", "folders_copy"]) {
    const { run, asked, done } = rig({ answers: [true, true], sizes: [10, 90, 90] });
    const params = { folder: "F-1", path: "data", to: "x" };
    assert.equal((await run(name, params)).status, "copied");
    assert.deepEqual(
      asked.map((one) => one.kind === "copy" && [one.bytes, one.moved ?? false]),
      [
        [10, false],
        [90, true],
      ],
    );
    assert.deepEqual(done, [params]);
  }
});
