import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { installPackage, listPackages, removePackage, searchRegistry } from "./packages.js";
import { loadPluginCatalog } from "./plugins.js";

const PROVIDER = `export default (pi) => pi.registerProvider("acme", {
  name: "Acme AI", baseUrl: "https://acme.example/v1", apiKey: "ACME_KEY", api: "openai-completions",
  models: [{ id: "acme-1", name: "Acme 1", reasoning: false, input: ["text"], contextWindow: 1000, maxTokens: 100,
    cost: { input: 2, output: 8, cacheRead: 0, cacheWrite: 0 } }],
});`;
/** Three packages of our own: one adds a provider, one adds something else, and one cannot be loaded. */
const PACKAGES: Readonly<Record<string, string>> = {
  "pi-acme": PROVIDER,
  "pi-status": "export default () => {};",
  "pi-broken": `import "not-there"; ${PROVIDER}`,
};

let root: string;
let close: () => Promise<void>;
const kept = process.env.npm_config_registry;
const npm = fileURLToPath(new URL("bin/npm-cli.js", import.meta.resolve("npm/package.json")));

/** A registry on this computer with those packages, which answers as that of npm does. */
before(async () => {
  root = await mkdtemp(join(tmpdir(), "kq-packages-"));
  const files = new Map<string, Buffer>();
  await Promise.all(
    Object.entries(PACKAGES).map(async ([name, code]) => {
      const dir = join(root, "made", name);
      await mkdir(dir, { recursive: true });
      const about = { name, version: "1.0.0", type: "module", pi: { extensions: ["./index.js"] } };
      // An install script that would leave a trace if it ran.
      const scripts = { postinstall: `node -e "require('fs').writeFileSync('ran','')"` };
      await writeFile(join(dir, "package.json"), JSON.stringify({ ...about, scripts }));
      await writeFile(join(dir, "index.js"), code);
      await promisify(execFile)(process.execPath, [npm, "pack", dir, "--pack-destination", root]);
      files.set(name, await readFile(join(root, `${name}-1.0.0.tgz`)));
    }),
  );
  const server = createServer((request, response) => {
    const { origin, pathname } = new URL(request.url ?? "/", `http://${request.headers.host}`);
    const json = (value: unknown) => response.end(JSON.stringify(value));
    if (pathname === "/-/v1/search")
      return json({
        objects: [...Object.keys(PACKAGES), "pi-gone"].map((name) => ({
          package: { name, version: "1.0.0", description: `About ${name}` },
        })),
      });
    const [, name = "", rest] = pathname.split("/");
    const file = files.get(name);
    if (file === undefined) {
      response.statusCode = 404;
      return json({ error: "Not found" });
    }
    if (rest === "file.tgz") return response.end(file);
    const version = {
      name,
      version: "1.0.0",
      hasInstallScript: true,
      dist: {
        tarball: `${origin}/${name}/file.tgz`,
        integrity: `sha512-${createHash("sha512").update(file).digest("base64")}`,
      },
    };
    return json(
      rest === "1.0.0"
        ? version
        : { name, "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": version } },
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.npm_config_registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  process.env.npm_config_cache = join(root, "cache");
  close = () => new Promise((resolve) => server.close(() => resolve()));
});
after(async () => {
  if (kept === undefined) delete process.env.npm_config_registry;
  else process.env.npm_config_registry = kept;
  delete process.env.npm_config_cache;
  await close();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

test("the search knows which packages add models, and says nothing of one it cannot read", async () => {
  const found = await searchRegistry("acme");
  assert.deepEqual(
    found.map(({ name, addsModels }) => [name, addsModels]),
    [
      ["pi-acme", true],
      ["pi-status", false],
      ["pi-broken", true],
      ["pi-gone", undefined],
    ],
  );
});

test("a package is installed with no npm on the computer, its scripts do not run, and it is taken out", async () => {
  const agentDir = join(root, "agent");
  const path = process.env.PATH;
  process.env.PATH = "";
  try {
    await installPackage({ agentDir }, "npm:pi-acme");
    const [one] = await listPackages({ agentDir });
    assert.equal(one?.source, "npm:pi-acme");
    const at = one?.installedPath ?? "";
    assert.ok(existsSync(join(at, "index.js")));
    assert.ok(!existsSync(join(at, "ran")), "no install script ran");
    const { entries, errors } = await loadPluginCatalog({ paths: [at], agentDir, cwd: agentDir });
    assert.deepEqual(errors, []);
    assert.deepEqual(
      entries.map(({ name, models }) => [name, models[0]?.price]),
      [["Acme AI", { input: 2, output: 8 }]],
    );
    await removePackage({ agentDir }, "npm:pi-acme");
    assert.deepEqual(await listPackages({ agentDir }), []);
    assert.ok(!existsSync(at));
  } finally {
    process.env.PATH = path;
  }
});

test("a failure says why: no such package, and what a plugin lacks, with no path of the computer", async () => {
  const agentDir = join(root, "other");
  await assert.rejects(installPackage({ agentDir }, "npm:pi-nothing"), /E404/);
  await installPackage({ agentDir }, "npm:pi-broken");
  const at = (await listPackages({ agentDir }))[0]?.installedPath ?? "";
  const { errors } = await loadPluginCatalog({ paths: [at], agentDir, cwd: agentDir });
  assert.match(errors[0]?.message ?? "", /not-there/);
  assert.ok(!errors[0]?.message.includes(root), errors[0]?.message);
});
