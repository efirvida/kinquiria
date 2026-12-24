import assert from "node:assert/strict";
import { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { createDisk } from "./disk.js";

const base = mkdtempSync(join(tmpdir(), "wb-disk-"));
after(() => rmSync(base, { recursive: true, force: true }));

function setup(busy = false) {
  const root = mkdtempSync(join(base, "one-"));
  const put = (path: string, bytes: number) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "x".repeat(bytes));
    return file;
  };
  put("environments/e1/meta.json", 10);
  put("tools/tectonic/bin/tectonic", 200);
  put("tools/tectonic/cache/bundle", 40);
  put("models/embeddings/model", 300);
  put("downloads/packages/archive", 7);
  // pixi links a package from its downloads into the environment: the same bytes with two names.
  const shared = put("downloads/packages/numpy/core.so", 1000);
  mkdirSync(join(root, "environments/e1/lib"), { recursive: true });
  linkSync(shared, join(root, "environments/e1/lib/core.so"));
  const disk = createDisk({
    environmentsDir: join(root, "environments"),
    toolDirs: [join(root, "tools"), join(root, "models/embeddings")],
    downloads: {
      packages: join(root, "downloads/packages"),
      latex: join(root, "tools/tectonic/cache"),
    },
    busy: () => busy,
    ownPixi: async () => false,
  });
  return { root, disk };
}

test("disk: each byte counts once, and a package an environment uses is the environment's", async () => {
  const { disk } = setup();
  assert.deepEqual(await disk.status(), {
    environments: 1010,
    tools: 500,
    downloads: [
      { what: "packages", bytes: 7 },
      { what: "latex", bytes: 40 },
    ],
    ownPixi: false,
  });
});

test("disk: cleaning deletes the downloads and nothing else", async () => {
  const { root, disk } = setup();
  const after = await disk.clean({ consent: true });
  assert.deepEqual(
    after.downloads.map(({ bytes }) => bytes),
    [0, 0],
  );
  assert.equal(after.environments, 1010);
  assert.equal(after.tools, 500);
  for (const kept of [
    "environments/e1/lib/core.so",
    "tools/tectonic/bin/tectonic",
    "models/embeddings/model",
  ])
    assert.ok(existsSync(join(root, kept)), kept);
});

test("disk: nothing is deleted without the person's word, nor while an environment is being installed", async () => {
  const { root, disk } = setup();
  await assert.rejects(disk.clean({} as never), { code: "confirmation_required" });
  const working = setup(true);
  await assert.rejects(working.disk.clean({ consent: true }), { code: "conflict" });
  for (const one of [root, working.root])
    assert.ok(existsSync(join(one, "downloads/packages/archive")));
});

test("disk: a computer where nothing was installed takes nothing", async () => {
  const none = join(base, "none");
  const disk = createDisk({
    environmentsDir: join(none, "environments"),
    toolDirs: [join(none, "tools")],
    downloads: { packages: join(none, "p"), latex: join(none, "l") },
    busy: () => false,
    ownPixi: async () => true,
  });
  const { environments, tools, ownPixi } = await disk.status();
  assert.deepEqual([environments, tools, ownPixi], [0, 0, true]);
});
