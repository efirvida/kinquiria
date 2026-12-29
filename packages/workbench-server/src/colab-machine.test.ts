import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { installFakeColab } from "../test-fixtures/install-fake-colab.mjs";
import { COLAB } from "./colab-place.js";
import { withHarness } from "./test-support.js";

const SERVER = ["/usr/libexec/openssh", "/usr/lib/openssh", "/usr/lib/ssh", "/usr/libexec"].some(
  (folder) => existsSync(join(folder, "sftp-server")),
);
type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];

/** An application with Google Colab, whose machines are folders of `google`. */
async function withColab(work: (h: Harness, google: string) => Promise<void>): Promise<void> {
  const own = mkdtempSync(join(tmpdir(), "kq-colab-"));
  const google = join(own, "colab");
  const program = installFakeColab(google);
  const env = {
    PATH: process.env.PATH,
    HOME: join(own, "home"),
    KINQUIRIA_HOME: join(own, "settings"),
    KINQUIRIA_COLAB: program,
    KINQUIRIA_COLAB_SSH: `${program}-ssh`,
  };
  try {
    await withHarness(
      async (h) => {
        await h.call("computers.add", {
          service: "colab",
          name: COLAB,
          folder: "/content/kq",
          before: "",
        });
        await work(h, google);
      },
      { env, now: () => new Date() },
    );
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}
const ours = (google: string) =>
  readdirSync(join(google, "machines")).filter((one) => one !== "mine");
const refuses = async (
  h: Harness,
  [method, params]: readonly [string, object],
  code: string,
  words: RegExp,
) => {
  const answer = await h.raw(method, params);
  assert.ok("error" in answer && answer.error !== undefined, JSON.stringify(answer));
  assert.match(answer.error.message, words);
  assert.equal(answer.error.code, code);
};

describe("a machine of Google Colab as the folder of an analysis", {
  skip: process.platform !== "linux" || !SERVER ? "no sftp-server" : false,
}, () => {
  it("is made for the folder, holds its files and its runs, and is given back with it", async () => {
    await withColab(async (h, google) => {
      const { machines, computers } = await h.call("folders.list", {});
      assert.deepEqual(computers, [COLAB]);
      assert.deepEqual(
        machines[0]?.kinds.map(({ name }) => name),
        ["CPU", "T4", "L4", "A100"],
      );
      const { folder } = await h.call("folders.machine", { computer: COLAB, kind: "T4" });
      assert.equal(folder.name, "content");
      const [machine = "", ...others] = ours(google);
      assert.deepEqual(others, []);
      const there = join(google, "machines", machine);
      assert.equal(readFileSync(join(there, "hardware"), "utf8"), "T4\n");

      const { id } = folder;
      await h.call("folders.create", { id, path: "fit.py" });
      const { revision } = (await h.call("folders.read", { id, path: "fit.py" })) as {
        revision: string;
      };
      const text = "import os\nprint('in', os.path.basename(os.getcwd()))\n";
      await h.call("folders.write", { id, path: "fit.py", text, baseRevision: revision });
      assert.equal(readFileSync(join(there, "content/fit.py"), "utf8"), text);
      const { line = "" } = await h.call("folders.line", { id, path: "fit.py" });
      const { runs } = await h.call("folders.run", { id, path: "fit.py", line });
      const [run = ""] = runs;
      for (let n = 0; n < 100; n += 1) {
        const { runs: now } = await h.call("folders.runs", { id });
        if (now[0]?.state === "finished") break;
        await sleep(50);
        await h.call("folders.ask", { id });
      }
      const { printed } = await h.call("folders.printed", { run });
      assert.equal(printed, "in content\n");
      // What the application keeps is not among the files of the person.
      const { entries } = await h.call("folders.tree", { id });
      assert.deepEqual(
        entries.map(({ name }) => name),
        ["fit.py"],
      );

      await refuses(
        h,
        ["folders.machine", { computer: COLAB, kind: "CPU" }],
        "rejected",
        /has a machine already/,
      );
      await refuses(h, ["computers.remove", { name: COLAB }], "rejected", /Give it back first/);
      await h.call("folders.remove", { id });
      assert.deepEqual(ours(google), []);
      assert.equal(readFileSync(join(google, "stopped"), "utf8"), `${machine}\n`);
      assert.deepEqual((await h.call("folders.list", {})).folders, []);
      await h.call("computers.remove", { name: COLAB });
    });
  });

  it("is told as ended when Google ends it, is never made again by itself, and another takes its place", async () => {
    await withColab(async (h, google) => {
      const { folder } = await h.call("folders.machine", { computer: COLAB, kind: "CPU" });
      const [first] = ours(google);
      await h.call("folders.tree", { id: folder.id });
      rmSync(join(google, "machines", first ?? ""), { recursive: true });
      await sleep(500);
      const tree = ["folders.tree", { id: folder.id }] as const;
      await refuses(h, tree, "machine_ended", /ended, and its files with it/);
      assert.deepEqual(ours(google), []);
      const { folder: next } = await h.call("folders.machine", { computer: COLAB, kind: "CPU" });
      const { folders } = await h.call("folders.list", {});
      assert.deepEqual(
        folders.map(({ id }) => id),
        [next.id],
      );
      assert.notEqual(next.id, folder.id);
      assert.notDeepEqual(ours(google), [first]);
      assert.equal(ours(google).length, 1);
    });
  });

  it("is refused in the words of Google, and nothing is left behind", async () => {
    await withColab(async (h, google) => {
      await refuses(
        h,
        ["folders.machine", { computer: COLAB, kind: "A100" }],
        "rejected",
        /Colab says: .*rejected accelerator 'A100'/,
      );
      assert.deepEqual(ours(google), []);
      assert.deepEqual((await h.call("folders.list", {})).folders, []);
      await h.call("folders.machine", { computer: COLAB, kind: "CPU" });
    });
  });
});
