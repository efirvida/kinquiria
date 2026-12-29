import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { createFarTerminals } from "./far-terminals.js";
import { sshService } from "./services/ssh.js";

/** A folder of the stand-in cluster, with a module and a line of its own. */
function rig(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kq-terminal-")));
  const program = installFakeCluster(home);
  const study = join(home, "home", "it's a joint");
  mkdirSync(study, { recursive: true });
  const env = { PATH: process.env.PATH ?? "" };
  const service = sshService({ env, home, program });
  let said = "";
  const over: string[] = [];
  const folder = { computer: "campus", path: study, modules: ["gcc/12.2.0"], before: "A=ready" };
  const terminals = createFarTerminals({
    folder: () => folder,
    place: () => ({ terminals: service.backends[0]?.terminals, before: "" }),
    said: ({ text }) => {
      said += text;
    },
    ended: ({ terminal }) => over.push(terminal),
  });
  t.after(() => {
    terminals.close();
    rmSync(home, { recursive: true, force: true });
  });
  const until = async (done: () => boolean) => {
    for (let tries = 0; tries < 200 && !done(); tries++)
      await new Promise((resolve) => setTimeout(resolve, 25));
    assert.ok(done(), JSON.stringify(said.slice(-600)));
  };
  return { terminals, over, study, until, said: () => said };
}
const SIZE = { cols: 80, rows: 24 };

describe("a terminal in a folder of another computer", {
  skip: process.platform !== "linux",
}, () => {
  it("is in the folder with its modules, takes the size of its window, and ends", async (t) => {
    const { terminals, over, study, until, said } = rig(t);
    const { terminal } = await terminals.open({ id: "F", ...SIZE });
    await terminals.type({ terminal, text: 'echo "[$PWD|$LOADED|$A]"\r' });
    await until(() => said().includes(`[${study}| gcc/12.2.0|ready]`));
    await terminals.resize({ terminal, cols: 61, rows: 17 });
    await terminals.type({ terminal, text: "stty size\r" });
    await until(() => said().includes("17 61"));
    await terminals.type({ terminal, text: "exit\r" });
    await until(() => over.includes(terminal));
    await assert.rejects(terminals.type({ terminal, text: "x" }), /That terminal ended/);
  });

  it("is the same one when the page is drawn again, and closing it ends what runs in it", async (t) => {
    const { terminals, over, study, until, said } = rig(t);
    const { terminal } = await terminals.open({ id: "F", ...SIZE });
    writeFileSync(
      join(study, "wait.sh"),
      'trap "echo bye > gone; exit" HUP\necho wai""ts\nwhile :; do sleep 0.05; done\n',
    );
    await terminals.type({ terminal, text: "bash wait.sh\r" });
    await until(() => said().includes("waits"));
    const again = await terminals.open({ id: "F", ...SIZE });
    assert.equal(again.terminal, terminal);
    assert.match(again.printed, /waits/);
    terminals.leave({ computer: "campus" });
    assert.deepEqual(over, [terminal]);
    const { existsSync } = await import("node:fs");
    await until(() => existsSync(join(study, "gone")));
  });

  it("one that prints without end is slowed, and can be stopped", async (t) => {
    const { terminals, until, said } = rig(t);
    const { terminal } = await terminals.open({ id: "F", ...SIZE });
    await terminals.type({ terminal, text: "yes 0123456789\r" });
    await until(() => said().length > 500_000);
    await terminals.type({ terminal, text: "\u0003" });
    await terminals.type({ terminal, text: "echo sto''pped\r" });
    await until(() => said().includes("stopped"));
  });
});
