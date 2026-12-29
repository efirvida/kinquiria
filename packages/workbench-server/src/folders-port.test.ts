/** What the agent reads of a folder of another computer, and what it does not: what is outside of it, and what is hidden. */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { FoldersPort } from "@kinquiria/harness";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { createFarFolders } from "./far-folders.js";
import { createFoldersPort } from "./folders-port.js";
import type { PlaceFiles } from "./places/place-files.js";
import { sshService } from "./services/ssh.js";

const SERVER = ["/usr/libexec/openssh", "/usr/lib/openssh", "/usr/lib/ssh", "/usr/libexec"].some(
  (folder) => existsSync(join(folder, "sftp-server")),
);

it("reads what is in the folder and nothing else", {
  skip: !SERVER && "no sftp-server",
}, async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kq-port-")));
  const program = installFakeCluster(home);
  const root = join(home, "home", "joint");
  mkdirSync(join(root, ".ssh"), { recursive: true });
  mkdirSync(join(home, "home", "joint-other"));
  writeFileSync(join(root, "long.log"), `${"a".repeat(30_000)}end`);
  writeFileSync(join(root, "case.bin"), Buffer.from([1, 0, 2]));
  writeFileSync(join(root, ".ssh", "id"), "secret");
  writeFileSync(join(home, "home", "joint-other", "x.txt"), "outside");
  symlinkSync(join(home, "home", "joint-other", "x.txt"), join(root, "out.txt"));
  symlinkSync(join(root, ".ssh", "id"), join(root, "id.txt"));
  symlinkSync(join(home, "home", "joint-other"), join(root, "other"));
  const service = sshService({ env: { PATH: process.env.PATH ?? "" }, home, program });
  const folders = createFarFolders({
    machineOf: () => undefined,
    gone: () => undefined,
    toolsOf: () => ({ modules: undefined, queue: undefined, before: "" }),
    knownFile: join(home, "known.json"),
    now: () => new Date(),
    listFile: join(home, "folders.json"),
    computers: () => ["campus"],
    open: (name) => service.backends[0]?.files?.(name) as PlaceFiles,
  });
  t.after(() => {
    folders.close();
    rmSync(home, { recursive: true, force: true });
  });
  const portOf = createFoldersPort({
    folders,
    runs: { runs: () => ({ runs: [] }) } as never,
    analyses: (() => ({})) as never,
    copies: {
      weigh: async ({ path, to }: { path: string; to: string }) => ({
        to: [to, path].filter(Boolean).join("/"),
        files: 1,
        bytes: 3,
        folders: path === "data" ? ["raw", "raw/old"] : [],
      }),
    } as never,
  });
  assert.equal(portOf(), undefined);
  const { folder } = await folders.add({ computer: "campus", path: root });
  const port = portOf() as FoldersPort;
  const look = (path: string, more: object = {}) =>
    port.look({ folder: folder.id, path, end: false, ...more }) as Promise<Record<string, unknown>>;
  assert.deepEqual(
    ((await look("")).entries as { name: string }[]).map(({ name }) => name),
    ["case.bin", "id.txt", "long.log", "other", "out.txt"],
  );
  const first = await look("long.log");
  assert.deepEqual([first.bytes, first.next], [30_003, 24_000]);
  assert.equal((await look("long.log", { from: 24_000 })).next, undefined);
  assert.match(String((await look("long.log", { end: true })).text), /a+end$/);
  await assert.rejects(look("case.bin"), /not a text/);
  await assert.rejects(look("out.txt"), /outside of the folder/);
  await assert.rejects(look("id.txt"), /begins with a dot/);
  await assert.rejects(look(".ssh/id"), /begins with a dot/);
  await assert.rejects(look("../joint-other/x.txt"), /./);
  await assert.rejects(
    port.planLine({ folder: folder.id, path: "out.txt", line: "bash out.txt" }),
    /outside of the folder/,
  );
  // What goes there stays in the folder too.
  const send = (path: string, to: string) => port.planSend({ folder: folder.id, path, to });
  assert.deepEqual(await send("peel.py", "scripts/new"), {
    computer: "campus",
    path: "peel.py",
    to: `${root}/scripts/new/peel.py`,
    files: 1,
    bytes: 3,
  });
  assert.equal((await send("peel.py", "")).to, `${root}/peel.py`);
  await assert.rejects(send("peel.py", "other"), /outside of the folder/);
  await assert.rejects(send("peel.py", ".ssh"), /begins with a dot/);
  await assert.rejects(send(".env", "scripts"), /begins with a dot/);
  await assert.rejects(send(" .env", "scripts"), /begins with a dot/);
  // Nor where it lands, or one of its folders, is a link to another place.
  assert.equal((await send("data", "")).to, `${root}/data`);
  await assert.rejects(send("other", ""), /outside of the folder/);
  mkdirSync(join(root, "data"));
  symlinkSync(join(home, "home", "joint-other"), join(root, "data", "raw"));
  await assert.rejects(send("data", ""), /outside of the folder/);
});
