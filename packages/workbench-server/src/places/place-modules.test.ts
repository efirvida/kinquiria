import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { installFakeCluster } from "../../test-fixtures/install-fake-cluster.mjs";
import { withHarness } from "../test-support.js";
import { modulesOf, partsBefore } from "./place-modules.js";

type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];
const NAME = "campus-cluster";

async function withFolder(work: (h: Harness, id: string, study: string) => Promise<void>) {
  const own = await mkdtemp(join(tmpdir(), "kq-modules-"));
  const cluster = join(own, "cluster");
  const env = {
    PATH: process.env.PATH,
    HOME: join(own, "home"),
    KINQUIRIA_HOME: join(own, "settings"),
    KINQUIRIA_SSH: installFakeCluster(cluster),
  };
  const study = join(cluster, "scratch", "joint");
  mkdirSync(study, { recursive: true });
  writeFileSync(join(study, "tools.sh"), "export TOOLS=ready\n");
  writeFileSync(join(study, "show.sh"), 'echo "$LOADED, $TOOLS"\n');
  writeFileSync(
    join(study, "show.slurm"),
    '#!/bin/bash\n#SBATCH -p cpu\n#SBATCH -o out.txt\necho "$LOADED, $TOOLS"\n',
  );
  try {
    await withHarness(
      async (h) => {
        await h.call("computers.add", {
          service: "ssh",
          name: NAME,
          folder: `${cluster}/scratch/kq`,
          before: "",
        });
        const { folder } = await h.call("folders.add", { computer: NAME, path: study });
        await work(h, folder.id, study);
      },
      { env, now: () => new Date() },
    );
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}
async function printed(h: Harness, id: string, path: string, line: string): Promise<string> {
  const { runs } = await h.call("folders.run", { id, path, line });
  const run = runs[0] as string;
  for (let tries = 0; tries < 200; tries++) {
    await h.call("folders.ask", { id });
    const one = (await h.call("folders.runs", { id })).runs.find((each) => each.id === run);
    if (one?.state === "finished" || one?.state === "failed")
      return `${one.state} ${one.why ?? ""} ${(await h.call("folders.printed", { run })).printed}`;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("it did not end");
}

// The stand-in cluster is of Linux, as the ones it stands for.
describe("the modules of a computer", { skip: process.platform !== "linux" }, () => {
  it("are listed once and kept, tried, and loaded before a line and before a batch script", async () => {
    await withFolder(async (h, id) => {
      const first = await h.call("folders.modules", { id });
      assert.deepEqual(first.modules?.slice(0, 4), [
        "broken/1.0",
        "gcc/9.4.0",
        "gcc/12.2.0",
        "openfoam/v2312",
      ]);
      assert.deepEqual(await h.call("folders.modules", { id }), first);
      assert.notEqual((await h.call("folders.modules", { id, again: true })).at, first.at);

      const wanted = { id, modules: ["gcc/12.2.0", "openfoam/v2312"], before: "source tools.sh" };
      assert.deepEqual(await h.call("folders.attempt", wanted), {
        loaded: ["gcc/12.2.0", "openmpi/4.1.4", "openfoam/v2312"],
      });
      await h.call("folders.prepare", wanted);
      const [folder] = (await h.call("folders.list", {})).folders;
      assert.deepEqual([folder?.modules, folder?.before], [wanted.modules, wanted.before]);
      const all = "gcc/12.2.0 openmpi/4.1.4 openfoam/v2312, ready\n";
      assert.equal(await printed(h, id, "show.sh", "bash show.sh"), `finished   ${all}`);
      assert.equal(await printed(h, id, "show.slurm", "sbatch show.slurm"), `finished   ${all}`);
    });
  });

  it("one that cannot be loaded is said in the words of there, and nothing runs after it", async () => {
    await withFolder(async (h, id, study) => {
      const wanted = { id, modules: ["broken/1.0"], before: "" };
      const tried = await h.call("folders.attempt", wanted);
      assert.match(tried.said ?? "", /unknown: "hdf5\/1\.8"/);
      await h.call("folders.prepare", wanted);
      assert.match(await printed(h, id, "show.sh", "touch ran; bash show.sh"), /^failed before /);
      assert.throws(() => readFileSync(join(study, "ran")));
      await assert.rejects(
        h.call("folders.prepare", { id, modules: ["gcc; rm x"], before: "" }),
        /not the name of a module/,
      );
    });
  });

  it("a list is read without its folders, its families and its marks", () => {
    const lines = ["/apps/core:", "gcc/", "gcc/9.4.0(default)", "  R/4.1 (L,D)", "gcc/12.2", ""];
    assert.deepEqual(modulesOf([...lines, "No module(s) or extension(s) found!", "gcc/12.2"]), [
      "gcc/9.4.0",
      "gcc/12.2",
      "R/4.1",
    ]);
    assert.throws(() => partsBefore({ before: "", modules: ["-f"], after: "" }));
  });
});
