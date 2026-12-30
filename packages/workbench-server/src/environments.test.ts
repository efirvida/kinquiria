import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { pythonPath } from "@kinquiria/compute";
import { layoutPath } from "@kinquiria/core";
import { createEnvironments, type Exec } from "./environments.js";
import { MethodError } from "./errors.js";
import { createFixtureProject } from "./fixture.js";
import { FAKE_LAB } from "./jupyterlab-fake.js";
import { validateEvent, validateResult } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { NOW } from "./test-support.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "wb-env-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** The interpreter where the system of the test has it, and where the one a test names does. */
function putInterpreters(prefix: string) {
  for (const platform of ["linux", process.platform]) {
    const python = pythonPath(prefix, platform);
    mkdirSync(dirname(python), { recursive: true });
    writeFileSync(python, "");
  }
}

/** A pixi that makes what the real one makes: the manifest, the environment with its interpreter, the lock. */
function fakePixi(options: { failAdd?: string; failSearch?: string; gate?: Promise<void> } = {}) {
  const calls: string[][] = [];
  const exec: Exec = async (_command, args, opts) => {
    calls.push([...args]);
    if (args[0] === "--version") return { code: 0, stdout: "pixi 0.84.0\n", stderr: "" };
    if (args[0] === "init") {
      const target = String(args.at(-1));
      mkdirSync(target, { recursive: true });
      writeFileSync(join(target, "pixi.toml"), "[workspace]\n");
      opts?.onLine?.("Created pixi.toml");
      return { code: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "search") {
      if (options.failSearch !== undefined)
        return { code: 1, stdout: "", stderr: options.failSearch };
      const record = (name: string, version: string, timestamp: number) => ({
        name,
        version,
        timestamp,
        subdir: "noarch",
      });
      return {
        code: 0,
        stdout: JSON.stringify({
          noarch: [
            record("meshio", "5.3.4", 1000),
            record("meshio", "5.3.5", 2000),
            record("meshio-gmsh", "0.4.1", 1500),
            record("numpy-meshio", "1.0", 1),
          ],
          "linux-64": [record("pygmsh", "7.1.17", 3000)],
        }),
        stderr: "Using channels: conda-forge\n",
      };
    }
    if (args[0] === "add") {
      await options.gate;
      if (options.failAdd !== undefined) return { code: 1, stdout: "", stderr: options.failAdd };
      const manifest = String(args[args.indexOf("--manifest-path") + 1]);
      const root = dirname(manifest);
      const prefix = join(root, ".pixi", "envs", "default");
      mkdirSync(join(prefix, "bin"), { recursive: true });
      mkdirSync(join(prefix, "conda-meta"), { recursive: true });
      putInterpreters(prefix);
      writeFileSync(join(prefix, "conda-meta", "python-3.12.4-h1234_0.json"), "{}");
      writeFileSync(join(root, "pixi.lock"), "version: 6\n");
      opts?.onLine?.("Installing python");
      return { code: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "install") {
      const root = dirname(String(args[args.indexOf("--manifest-path") + 1]));
      const prefix = join(root, ".pixi", "envs", "default");
      mkdirSync(join(prefix, "bin"), { recursive: true });
      putInterpreters(prefix);
      if (!args.includes("--frozen")) writeFileSync(join(root, "pixi.lock"), "solved here\n");
      return { code: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "list")
      return {
        code: 0,
        stdout: JSON.stringify([
          {
            name: "numpy",
            version: "2.1.3",
            source: "conda-forge",
            kind: "conda",
            size_bytes: 31000000,
          },
          { name: "pyvista", version: "0.44.2", kind: "pypi" },
          { name: "ipykernel", version: "6.29.5", source: "conda-forge", kind: "conda" },
        ]),
        stderr: "",
      };
    return { code: 1, stdout: "", stderr: "unknown" };
  };
  return { exec, calls };
}

function make(exec: Exec, name: string) {
  const root = mkdtempSync(join(dir, `${name}-`));
  const project = join(root, "project");
  mkdirSync(project, { recursive: true });
  const environments = createEnvironments({
    dataDir: join(root, "data"),
    projectDir: project,
    home: join(root, "home"),
    env: {},
    platform: "linux",
    exec,
  });
  return { environments };
}

describe("the environments", () => {
  it("say pixi is not found, and why, when it is not", async () => {
    const { environments } = make(async () => ({ code: null, stdout: "", stderr: "" }), "nopixi");
    const status = await environments.status();
    assert.equal(status.pixi.found, false);
    assert.match(status.pixi.reason ?? "", /pixi was not found/);
    assert.deepEqual(status.environments, []);
    assert.equal(status.default, undefined);
  });

  it("say that pixi is gone when the program they had found is not there any more", async () => {
    const root = mkdtempSync(join(dir, "gone-"));
    const program = join(root, "pixi");
    writeFileSync(program, "");
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      projectDir: root,
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: program },
      platform: "linux",
      exec: fakePixi().exec,
    });
    assert.equal((await environments.status()).pixi.found, true);
    rmSync(program);
    assert.equal((await environments.status()).pixi.found, false);
  });

  it("are created from the packages asked for plus the kernel, and the first becomes the default", async () => {
    const fake = fakePixi();
    const root = mkdtempSync(join(dir, "create-"));
    writeFileSync(join(root, "pixi"), "");
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      projectDir: root,
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: join(root, "pixi") },
      platform: "linux",
      exec: fake.exec,
      now: () => new Date("2026-11-04T10:00:00Z"),
    });
    assert.equal(environments.defaultEnvironment(), undefined);
    await environments.create({
      name: "fatigue-fe",
      packages: ["python", "numpy>=2"],
      makeDefault: false,
    });
    const add = fake.calls.find((call) => call[0] === "add") ?? [];
    assert.deepEqual(add.slice(3), ["ipykernel", "python", "numpy>=2"]);
    const status = await environments.status();
    assert.equal(
      status.default,
      "fatigue-fe",
      "the first environment is the default whatever was asked",
    );
    const [only] = status.environments;
    assert.equal(only?.ready, true);
    assert.equal(only?.pythonVersion, "3.12.4");
    assert.match(only?.lockDigest ?? "", /^[0-9a-f]{8}$/);
    assert.equal(only?.createdAt, "2026-11-04T10:00:00.000Z");
    assert.deepEqual(only?.requested, ["ipykernel", "python", "numpy>=2"]);
    assert.equal(
      environments
        .defaultEnvironment()
        ?.python?.endsWith(pythonPath(join(".pixi", "envs", "default"), "linux")),
      true,
    );
    assert.deepEqual(validateResult("environments.status", status as never), []);
  });

  it("answer at once without the sizes, and say when they are counted", async () => {
    const root = mkdtempSync(join(dir, "size-"));
    writeFileSync(join(root, "pixi"), "");
    const prefix = join(root, "data", "environments", "big", ".pixi", "envs", "default");
    mkdirSync(join(prefix, "bin"), { recursive: true });
    writeFileSync(join(prefix, "bin", "python"), "x".repeat(1000));
    writeFileSync(join(prefix, "library"), "x".repeat(500));
    let told = () => {};
    const counted = new Promise<void>((resolve) => {
      told = resolve;
    });
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: join(root, "pixi") },
      platform: "linux",
      exec: fakePixi().exec,
      changed: () => told(),
    });
    assert.equal((await environments.status()).environments[0]?.sizeBytes, undefined);
    await counted;
    assert.equal((await environments.status()).environments[0]?.sizeBytes, 1500);
  });

  it("fetch pixi first when the person agreed to it, and only then", async () => {
    const root = mkdtempSync(join(dir, "fetch-"));
    const program = join(root, "pixi");
    let fetched = 0;
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: program },
      platform: "linux",
      exec: fakePixi().exec,
      fetchPixi: async (signal) => {
        fetched++;
        if (fetched === 1) throw new Error("the host cannot be reached");
        if (fetched === 2)
          await new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve());
            environments.cancel();
          });
        else writeFileSync(program, "");
      },
    });
    const input = { name: "sn", packages: ["python"], makeDefault: false };
    await assert.rejects(environments.create(input), /pixi was not found/);
    assert.equal(fetched, 0);
    const agreed = { ...input, fetchPixi: true };
    await assert.rejects(environments.create(agreed), /the host cannot be reached/);
    await assert.rejects(environments.create(agreed), /cancelled/);
    assert.deepEqual((await environments.status()).environments, []);
    await environments.create(agreed);
    assert.deepEqual(
      (await environments.status()).environments.map(({ name }) => name),
      ["sn"],
    );
    await environments.create({ ...agreed, name: "two" });
    assert.equal(fetched, 3);
  });

  it("leave nothing behind when pixi fails, and say what pixi said", async () => {
    const fake = fakePixi({ failAdd: "error: no match for `nosuchpackage`" });
    const root = mkdtempSync(join(dir, "fail-"));
    writeFileSync(join(root, "pixi"), "");
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      projectDir: root,
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: join(root, "pixi") },
      platform: "linux",
      exec: fake.exec,
    });
    await assert.rejects(
      () => environments.create({ name: "bad", packages: ["nosuchpackage"], makeDefault: true }),
      (error) => error instanceof MethodError && /no match for `nosuchpackage`/.test(error.message),
    );
    assert.equal(existsSync(environments.directoryOf("bad")), false);
    assert.equal((await environments.status()).creating, undefined);
  });

  it("refuse a name or a package that is not one, and a name already taken", async () => {
    const fake = fakePixi();
    const root = mkdtempSync(join(dir, "bad-"));
    writeFileSync(join(root, "pixi"), "");
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      projectDir: root,
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: join(root, "pixi") },
      platform: "linux",
      exec: fake.exec,
    });
    const refused = (input: { name: string; packages: string[] }) =>
      assert.rejects(() => environments.create({ ...input, makeDefault: true }), MethodError);
    await refused({ name: "../escape", packages: [] });
    await refused({ name: "Has Space", packages: [] });
    await refused({ name: "ok", packages: ["numpy; rm -rf /"] });
    await refused({ name: "ok", packages: ["--channel=evil"] });
    assert.equal(fake.calls.filter((call) => call[0] === "add").length, 0);
    await environments.create({ name: "taken", packages: [], makeDefault: true });
    await refused({ name: "taken", packages: [] });
  });

  it("choose the default among the ones that exist, and list a package's name, version and channel", async () => {
    const fake = fakePixi();
    const root = mkdtempSync(join(dir, "default-"));
    writeFileSync(join(root, "pixi"), "");
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      projectDir: root,
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: join(root, "pixi") },
      platform: "linux",
      exec: fake.exec,
    });
    await environments.create({ name: "one", packages: [], makeDefault: true });
    await environments.create({ name: "two", packages: [], makeDefault: false });
    assert.equal((await environments.status()).default, "one");
    await environments.setDefault("two");
    assert.equal((await environments.status()).default, "two");
    assert.equal(JSON.parse(readFileSync(layoutPath(root, "environment"), "utf8")).default, "two");
    await assert.rejects(() => environments.setDefault("three"), MethodError);
    const packages = await environments.packages("two");
    assert.deepEqual(
      packages.map((p) => [p.name, p.version, p.channel]),
      [
        ["ipykernel", "6.29.5", "conda-forge"],
        ["numpy", "2.1.3", "conda-forge"],
        ["pyvista", "0.44.2", "pypi"],
      ],
    );
  });
});

function ready(name: string, fake: ReturnType<typeof fakePixi>, extra: object = {}) {
  const root = mkdtempSync(join(dir, `${name}-`));
  writeFileSync(join(root, "pixi"), "");
  const changes: number[] = [];
  const environments = createEnvironments({
    dataDir: join(root, "data"),
    projectDir: root,
    home: join(root, "home"),
    env: { KINQUIRIA_PIXI: join(root, "pixi") },
    platform: "linux",
    arch: "x64",
    exec: fake.exec,
    changed: () => changes.push(1),
    fetchJson: async (url) =>
      url.endsWith("/conda-forge/meshio")
        ? { summary: "I/O for many mesh formats" }
        : Promise.reject(new Error("no summary")),
    ...extra,
  });
  return { environments, changes };
}

describe("searching conda-forge", () => {
  it("answers the latest version of each name, the exact name first, with the summary when there is one", async () => {
    const fake = fakePixi();
    const { environments } = ready("search", fake);
    await environments.create({ name: "fe", packages: [], makeDefault: true });
    const { packages: found, lastDependency } = await environments.search({
      name: "fe",
      query: "meshio",
    });
    assert.deepEqual(found, [
      { name: "meshio", version: "5.3.5", summary: "I/O for many mesh formats" },
      { name: "meshio-gmsh", version: "0.4.1" },
      { name: "numpy-meshio", version: "1.0" },
      { name: "pygmsh", version: "7.1.17" },
    ]);
    // The name and what starts with it first; fewer than the cap, so what contains it is asked too.
    assert.deepEqual(
      fake.calls.filter((c) => c[0] === "search").map((c) => c.at(-1)),
      ["meshio*", "*meshio*"],
    );
    assert.equal(lastDependency, undefined, "the fake manifest has no dependencies");
    writeFileSync(
      join(environments.directoryOf("fe"), "pixi.toml"),
      '[workspace]\nname = "fe"\n\n[dependencies]\n# the kernel\nipykernel = "*"\nfenics-dolfinx = ">=0.9"\n\n[tasks]\nx = "y"\n',
    );
    const again = await environments.search({ name: "fe", query: "meshio" });
    assert.equal(again.lastDependency, 'fenics-dolfinx = ">=0.9"');
    assert.deepEqual(validateResult("environments.search", again as never), []);
  });

  it("leaves out what the environment already has, and caps the answer", async () => {
    const fake = fakePixi();
    const { environments } = ready("search-has", fake);
    await environments.create({ name: "fe", packages: [], makeDefault: true });
    // The fake `pixi list` has numpy, pyvista and ipykernel; a name the environment has is not offered again.
    const { packages: found } = await environments.search({ name: "fe", query: "numpy" });
    assert.equal(
      found.some((p) => p.name === "numpy"),
      false,
    );
    const many = fakePixi();
    const wide = many.exec;
    const { environments: capped } = ready("search-cap", {
      calls: many.calls,
      exec: async (command, args, opts) => {
        if (args[0] === "search") many.calls.push([...args]);
        return args[0] === "search"
          ? {
              code: 0,
              stdout: JSON.stringify({
                noarch: Array.from({ length: 50 }, (_, i) => ({
                  name: `pkg-${String(i).padStart(2, "0")}`,
                  version: "1",
                  timestamp: i,
                })),
              }),
              stderr: "",
            }
          : wide(command, args, opts);
      },
    });
    assert.equal((await capped.search({ query: "pkg" })).packages.length, 20);
    assert.deepEqual(
      many.calls.filter((c) => c[0] === "search").map((c) => c.at(-1)),
      ["pkg*"],
      "20 or more answers to the prefix: the contains search is not made",
    );
  });

  it("says why when conda-forge cannot be reached, and refuses what is not a search", async () => {
    const down = ready("search-down", fakePixi({ failSearch: "error sending request: dns error" }));
    await assert.rejects(
      () => down.environments.search({ query: "meshio" }),
      (error) =>
        error instanceof MethodError && /could not be reached.*network/.test(error.message),
    );
    const { environments } = ready("search-bad", fakePixi());
    for (const query of ["", "a b", "x; rm -rf /", "--help"])
      await assert.rejects(() => environments.search({ query }), MethodError, query);
  });
});

describe("the summaries of a search", () => {
  it("are asked once per name, and a row whose summary cannot be had stays honestly empty", async () => {
    const urls: string[] = [];
    const { environments } = ready("summaries", fakePixi(), {
      fetchJson: async (url: string) => {
        urls.push(url);
        if (url.endsWith("/meshio")) return { summary: "I/O for many mesh formats" };
        throw new Error("offline");
      },
    });
    const first = await environments.search({ query: "meshio" });
    assert.equal(first.packages[0]?.summary, "I/O for many mesh formats");
    assert.equal(
      first.packages.slice(1).every((p) => p.summary === undefined),
      true,
    );
    assert.equal(first.packages.length, 4, "the search still answers");
    const asked = urls.length;
    await environments.search({ query: "meshio" });
    assert.equal(
      urls.length - asked,
      first.packages.length - 1,
      "the one that was read is not asked again; the ones that failed are",
    );
    assert.ok(urls.every((u) => u.startsWith("https://api.anaconda.org/package/conda-forge/")));
  });
});

describe("stopping an installation, and what was asked for", () => {
  it("undoes a creation that is cancelled and tells whoever asked; with none there is nothing to stop", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { exec } = fakePixi({ gate });
    const home = join(dir, "cancel");
    const service = createEnvironments({
      dataDir: join(home, "data"),
      projectDir: join(home, "project"),
      home,
      env: { KINQUIRIA_PIXI: process.execPath },
      exec,
    });
    assert.equal(service.cancel(), false);
    const creating = service.create({ name: "stats", packages: [], makeDefault: true });
    while ((await service.status()).creating?.phase !== "installing")
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(service.cancel(), true);
    release();
    await assert.rejects(creating, /cancelled/);
    assert.equal(existsSync(service.directoryOf("stats")), false);
    assert.equal((await service.status()).creating, undefined);
    await assert.rejects(service.manifest("stats"), MethodError);
    await service.create({ name: "stats", packages: [], makeDefault: true });
    assert.match(await service.manifest("stats"), /\[workspace\]/);
    assert.match(service.list()[0]?.changedAt ?? "", /^\d{4}-/);
  });
});

describe("adding a package", () => {
  it("runs pixi add in the environment, reports the lines, and keeps what was asked", async () => {
    const fake = fakePixi();
    const { environments, changes } = ready("add", fake);
    await environments.create({ name: "fe", packages: ["python"], makeDefault: true });
    changes.length = 0;
    await environments.add({ name: "fe", packages: ["meshio", " meshio ", "h5py>=3"] });
    const add = fake.calls.filter((c) => c[0] === "add").at(-1) ?? [];
    assert.deepEqual(add.slice(1), [
      "--manifest-path",
      join(environments.directoryOf("fe"), "pixi.toml"),
      "meshio",
      "h5py>=3",
    ]);
    assert.ok(changes.length >= 3, "the view is told as it advances");
    const status = await environments.status();
    assert.equal(status.creating, undefined);
    assert.deepEqual(status.environments[0]?.requested, [
      "ipykernel",
      "python",
      "meshio",
      "h5py>=3",
    ]);
    assert.equal(status.environments[0]?.ready, true);
  });

  it("shows the installation while it runs and refuses a second one", async () => {
    const options: { gate?: Promise<void> } = {};
    const { environments } = ready("add-busy", fakePixi(options));
    await environments.create({ name: "fe", packages: [], makeDefault: true });
    let open: () => void = () => undefined;
    options.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const first = environments.add({ name: "fe", packages: ["meshio"] });
    const conflict = (error: unknown) => error instanceof MethodError && error.code === "conflict";
    await assert.rejects(() => environments.add({ name: "fe", packages: ["h5py"] }), conflict);
    await assert.rejects(
      () => environments.create({ name: "other", packages: [], makeDefault: false }),
      conflict,
    );
    assert.equal((await environments.status()).creating?.name, "fe");
    open();
    await first;
    assert.equal((await environments.status()).creating, undefined);
  });

  it("leaves the environment as it was when pixi fails, and says what pixi said", async () => {
    const good = fakePixi();
    const { environments } = ready("add-fail", good);
    await environments.create({ name: "fe", packages: ["python"], makeDefault: true });
    const folder = environments.directoryOf("fe");
    const files = ["pixi.toml", "pixi.lock", "meta.json"];
    const before = files.map((file) => readFileSync(join(folder, file), "utf8"));
    // A pixi that edits the manifest and the lock and then fails: the service puts both back.
    const messy: Exec = async (command, args, opts) => {
      if (args[0] !== "add" || args.includes("--manifest-path") === false)
        return good.exec(command, args, opts);
      writeFileSync(join(folder, "pixi.toml"), "[workspace]\nbroken = 1\n");
      writeFileSync(join(folder, "pixi.lock"), "half\n");
      return { code: 1, stdout: "", stderr: "error: no candidates were found for nosuchpkg" };
    };
    const root = mkdtempSync(join(dir, "add-fail2-"));
    writeFileSync(join(root, "pixi"), "");
    const again = createEnvironments({
      dataDir: join(folder, "..", ".."),
      projectDir: root,
      home: join(root, "home"),
      env: { KINQUIRIA_PIXI: join(root, "pixi") },
      platform: "linux",
      exec: messy,
    });
    await assert.rejects(
      () => again.add({ name: "fe", packages: ["nosuchpkg"] }),
      (error) =>
        error instanceof MethodError &&
        /no candidates were found for nosuchpkg/.test(error.message),
    );
    assert.deepEqual(
      files.map((file) => readFileSync(join(folder, file), "utf8")),
      before,
    );
    const status = await again.status();
    assert.equal(status.creating, undefined);
    assert.equal(status.environments[0]?.ready, true);
  });

  it("refuses an environment that does not exist and a package that is not one", async () => {
    const fake = fakePixi();
    const { environments } = ready("add-bad", fake);
    await environments.create({ name: "fe", packages: [], makeDefault: true });
    await assert.rejects(() => environments.add({ name: "nope", packages: ["x"] }), MethodError);
    await assert.rejects(() => environments.add({ name: "fe", packages: [] }), MethodError);
    await assert.rejects(
      () => environments.add({ name: "fe", packages: ["--channel=evil"] }),
      MethodError,
    );
    assert.equal(
      fake.calls.filter((c) => c[0] === "add").length,
      1,
      "only the creation ran pixi add",
    );
  });
});

/** A program that says it is ready and ends every cell, where the environment's Python would be. */
const writeInterpreter = (path: string): void => {
  writeFileSync(
    path,
    `#!${process.execPath}
const say = (body) => console.log(JSON.stringify(body));
say({ ready: true });
require("node:readline").createInterface({ input: process.stdin })
  .on("line", (line) => say({ id: JSON.parse(line).id, done: true, usage: {} }));
`,
  );
  chmodSync(path, 0o755);
};

describe("a notebook's kernel", () => {
  it("says no environment exists, and runs nothing, until there is one; then names the environment", {
    skip: process.platform === "win32" && "the stand-in program is a script of the shell",
  }, async () => {
    const fake = fakePixi();
    const root = mkdtempSync(join(dir, "kernel-"));
    writeFileSync(join(root, "pixi"), "");
    const fixture = await createFixtureProject(join(root, "fx"), { now: () => NOW });
    const events: { event: string }[] = [];
    const server = createWorkbenchServer({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      now: () => NOW,
      watch: false,
      pythonKernel: {},
      environments: {
        exec: fake.exec,
        env: { KINQUIRIA_PIXI: join(root, "pixi") },
        home: join(root, "home"),
      },
    });
    server.subscribe((event) => events.push(event as { event: string }));
    const call = async (method: string, params: unknown) => {
      const answer = await server.handle({ id: "e", method, params });
      assert.equal(answer.ok, true, JSON.stringify(answer));
      return (answer as { result: Record<string, unknown> }).result;
    };
    try {
      const before = (await call("notebook.read", { path: fixture.notebook })) as {
        kernel: Record<string, unknown>;
      };
      assert.equal(before.kernel.available, false);
      assert.equal(before.kernel.needsEnvironment, true);
      assert.match(String(before.kernel.reason), /no environment/);
      const refused = await call("notebook.run", { path: fixture.notebook, cellId: "load" });
      assert.equal(refused.status, "kernel_unavailable");

      await call("environments.create", { name: "fatigue-fe", packages: ["python"] });
      assert.ok(events.some((e) => e.event === "environments.changed"));
      for (const event of events) assert.deepEqual(validateEvent(event as never), [], event.event);
      const after = (await call("notebook.read", { path: fixture.notebook })) as {
        kernel: Record<string, unknown>;
      };
      assert.equal(after.kernel.available, true);
      assert.equal(after.kernel.environment, "fatigue-fe");
      assert.equal(after.kernel.python, "3.12.4");
      assert.match(String(after.kernel.lockfile), /^[0-9a-f]{8}$/);
      assert.equal(after.kernel.needsEnvironment, undefined);
      assert.equal(after.kernel.running, false, "nothing ran yet, so there is no process");
      assert.equal(after.kernel.idleSeconds, 1800);

      // An interpreter that answers the worker's protocol and nothing else: a process, with no ipykernel.
      const status = (await call("environments.status", {})) as {
        environments: { python: string }[];
      };
      writeInterpreter(String(status.environments[0]?.python));
      const kernel = async () =>
        ((await call("notebook.read", { path: fixture.notebook })) as typeof after).kernel;
      const heard = () => events.filter((e) => e.event === "notebook.kernel").length;
      await call("notebook.run", { path: fixture.notebook, cellId: "load" });
      while (heard() === 0) await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal((await kernel()).running, true);
      assert.match(String((await kernel()).startedAt), /^\d{4}-/);
      // Another default does not move a kernel that is running: it says where it was started.
      await call("environments.create", { name: "other", packages: [], makeDefault: true });
      assert.equal((await kernel()).environment, "fatigue-fe");
      assert.deepEqual(await call("notebook.shutdown", { path: fixture.notebook }), {
        stopped: true,
      });
      assert.equal(heard(), 2);
      assert.equal((await kernel()).running, false);
      assert.equal((await kernel()).environment, "other");
      for (const event of events) assert.deepEqual(validateEvent(event as never), [], event.event);
    } finally {
      await server.close();
    }
  });
});

describe("the kernels of other languages, and JupyterLab", () => {
  it("a notebook runs in its language's kernel, says when there is none, and opens in JupyterLab when it is there", {
    skip: process.platform === "win32" && "the stand-in program is a script of the shell",
  }, async () => {
    const root = mkdtempSync(join(dir, "languages-"));
    writeFileSync(join(root, "pixi"), "");
    const fixture = await createFixtureProject(join(root, "fx"), { now: () => NOW });
    const fake = fakePixi();
    const server = createWorkbenchServer({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      now: () => NOW,
      watch: false,
      pythonKernel: {},
      environments: { exec: fake.exec, env: { KINQUIRIA_PIXI: join(root, "pixi") }, home: root },
    });
    const ask = (method: string, params: unknown) => server.handle({ id: "e", method, params });
    const call = async (method: string, params: unknown) => {
      const answer = await ask(method, params);
      assert.equal(answer.ok, true, JSON.stringify(answer));
      const { result } = answer as { result: Record<string, unknown> };
      assert.deepEqual(validateResult(method as never, result as never), [], method);
      return result;
    };
    const path = "analysis/model.ipynb";
    writeFileSync(
      join(fixture.projectDir, path),
      JSON.stringify({
        nbformat: 4,
        nbformat_minor: 5,
        metadata: { kernelspec: { name: "ir", language: "R", display_name: "R" } },
        cells: [
          {
            id: "a",
            cell_type: "code",
            source: "1",
            metadata: {},
            outputs: [],
            execution_count: null,
          },
        ],
      }),
    );
    const kernel = async () =>
      ((await call("notebook.read", { path })) as { kernel: Record<string, unknown> }).kernel;
    try {
      assert.equal((await kernel()).needsEnvironment, true);
      await call("environments.create", { name: "stats-r", packages: ["r-base"], language: "r" });
      assert.deepEqual(fake.calls.find((args) => args[0] === "add")?.slice(3), [
        "r-irkernel",
        "jupyter_client",
        "r-base",
      ]);
      // The kernel's package is not there: the notebook says which language is missing, and nothing runs.
      const without = await kernel();
      assert.equal(without.available, false);
      assert.equal(without.missingLanguage, "r");
      assert.equal(without.environment, "stats-r");
      const refused = await call("notebook.run", { path, cellId: "a" });
      assert.equal(refused.reason, "the environment stats-r has no kernel for r");
      const lab = await ask("notebook.openLab", { path });
      assert.match(JSON.stringify(lab), /JupyterLab is not in the environment stats-r/);

      const { environments } = (await call("environments.status", {})) as {
        environments: { python: string }[];
      };
      const prefix = dirname(dirname(String(environments[0]?.python)));
      const spec = join(prefix, "share", "jupyter", "kernels", "ir");
      mkdirSync(spec, { recursive: true });
      writeFileSync(
        join(spec, "kernel.json"),
        JSON.stringify({ language: "R", display_name: "R" }),
      );
      writeFileSync(join(prefix, "conda-meta", "r-base-4.4.2-h1_0.json"), "{}");
      writeFileSync(join(prefix, "bin", "jupyter-lab"), "");
      const found = await kernel();
      assert.equal(found.available, true);
      assert.equal(found.language, "r");
      assert.equal(found.version, "4.4.2");
      assert.equal(found.python, undefined);
      assert.equal(found.jupyterLab, true);
      // An environment with kernels and none of Python's says so to a notebook in Python; a new one is written in R.
      const python = (await call("notebook.read", { path: fixture.notebook })) as {
        kernel: Record<string, unknown>;
      };
      assert.equal(python.kernel.missingLanguage, "python");
      const made = await call("notebook.create", {});
      const { notebook } = (await call("notebook.read", { path: made.path })) as {
        notebook: { metadata: { kernelspec: unknown } };
      };
      assert.deepEqual(notebook.metadata.kernelspec, {
        display_name: "R",
        language: "R",
        name: "ir",
      });
      const interpreter = String(environments[0]?.python);
      writeFileSync(interpreter, `#!${process.execPath}\n${FAKE_LAB}`);
      chmodSync(interpreter, 0o755);
      const { url } = await call("notebook.openLab", { path });
      assert.match(
        await (await fetch(String(url))).text(),
        /^JupyterLab \/lab\/tree\/analysis\/model\.ipynb of /,
      );
      const outside = await ask("notebook.openLab", { path: "../other.ipynb" });
      assert.equal(outside.ok, false);
    } finally {
      await server.close();
    }
  });
});

describe("the mirror of the packages", () => {
  const setup = (name: string) => {
    const root = mkdtempSync(join(dir, `${name}-`));
    const managed = join(root, "tools", "pixi");
    mkdirSync(dirname(managed), { recursive: true });
    writeFileSync(managed, "");
    const fake = fakePixi();
    const seen: { args: readonly string[]; cwd?: string; cache?: string }[] = [];
    const mirror: { address: string | undefined } = { address: undefined };
    const asked: string[] = [];
    const environments = createEnvironments({
      dataDir: join(root, "data"),
      projectDir: root,
      home: join(root, "home"),
      env: {},
      platform: "linux",
      arch: "x64",
      managedPixi: managed,
      packageCache: join(root, "data", "downloads", "packages"),
      mirror: () => mirror.address,
      fetchJson: async (url) => {
        asked.push(url);
        return {};
      },
      exec: async (command, args, opts) => {
        const cache = opts?.env?.["PIXI_CACHE_DIR"];
        seen.push({
          args,
          ...(opts?.cwd === undefined ? {} : { cwd: opts.cwd }),
          ...(cache === undefined ? {} : { cache }),
        });
        return fake.exec(command, args, opts);
      },
    });
    const config = join(environments.home, "e1", ".pixi", "config.toml");
    return { root, environments, mirror, asked, seen, config };
  };
  const last = <T extends { args: readonly string[] }>(seen: readonly T[], what: string) =>
    seen.filter(({ args }) => args[0] === what).at(-1);

  it("is told to pixi inside each environment, and goes when the setting is emptied", async () => {
    const { environments, mirror, config } = setup("mirror");
    mirror.address = "https://packages.example.org/conda/";
    await environments.create({ name: "e1", packages: ["python"], makeDefault: false });
    assert.equal(
      readFileSync(config, "utf8"),
      '[mirrors]\n"https://conda.anaconda.org" = ["https://packages.example.org/conda"]\n',
    );
    mirror.address = undefined;
    await environments.add({ name: "e1", packages: ["numpy"] });
    assert.equal(existsSync(config), false);
  });

  it("answers a search too, and then the public server is asked for nothing", async () => {
    const { environments, mirror, asked, seen } = setup("mirror-search");
    await environments.search({ query: "meshio" });
    assert.equal(last(seen, "search")?.cwd, undefined);
    assert.ok(asked.length > 0);
    asked.length = 0;
    mirror.address = "https://packages.example.org/conda";
    await environments.search({ query: "meshio" });
    const cwd = last(seen, "search")?.cwd ?? "";
    assert.match(readFileSync(join(cwd, ".pixi", "config.toml"), "utf8"), /packages\.example\.org/);
    assert.deepEqual(asked, []);
    // The place of the search is not an environment.
    assert.deepEqual((await environments.status()).environments, []);
  });

  it("keeps what the application's own pixi downloads in the application's folder", async () => {
    const { root, environments, seen } = setup("mirror-cache");
    await environments.create({ name: "e1", packages: ["python"], makeDefault: false });
    assert.equal(last(seen, "add")?.cache, join(root, "data", "downloads", "packages"));
  });

  it("is tried with one request, and an address with a password is refused", async () => {
    const { environments } = setup("mirror-test");
    const paths: string[] = [];
    const server = createServer((request, response) => {
      paths.push(`${request.method} ${request.url}`);
      response.statusCode = request.url?.startsWith("/conda/") ? 200 : 404;
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      assert.deepEqual(await environments.testMirror(`${at}/conda/`), {
        works: true,
        reached: true,
      });
      assert.deepEqual(paths, ["HEAD /conda/conda-forge/noarch/repodata.json"]);
      assert.deepEqual(await environments.testMirror(`${at}/other`), {
        works: false,
        reached: true,
      });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    assert.deepEqual(await environments.testMirror(`${at}/conda`), {
      works: false,
      reached: false,
    });
    await assert.rejects(environments.testMirror("https://me:secret@packages.example.org"));
  });
});

describe("the environment of a project on another computer", () => {
  const FORGE = "https://conda.anaconda.org/conda-forge";
  const MANIFEST = `[workspace]\nchannels = ['conda-forge']\nname = "fatigue"\nplatforms = ['linux-64']\nversion = "0.1.0"\n\n[tasks]\n\n[dependencies]\nipykernel = ">=7.4.0,<8"\npython = "3.12.*"\n`;
  const lockOf = (address = `${FORGE}/linux-64/python-3.12.4-h1_0.conda`) =>
    `version: 7\nenvironments:\n  default:\n    channels:\n    - url: ${FORGE}/\n    packages:\n      linux-64:\n      - conda: ${address}\npackages:\n- conda: ${address}\n  sha256: ab\n`;

  /** A computer with its own environments, that opens the project. */
  function computer(project: string, arch = "x64") {
    const root = mkdtempSync(join(dir, "computer-"));
    const { exec, calls } = fakePixi();
    const open = () =>
      createEnvironments({
        dataDir: join(root, "data"),
        projectDir: project,
        home: join(root, "home"),
        env: { KINQUIRIA_PIXI: process.execPath },
        platform: "linux",
        arch,
        exec,
      });
    return { open, calls, folder: (name: string) => join(root, "data", "environments", name) };
  }
  function received(manifest = MANIFEST, lock = lockOf()): string {
    const project = mkdtempSync(join(dir, "received-"));
    mkdirSync(layoutPath(project, "environmentCopy"), { recursive: true });
    writeFileSync(layoutPath(project, "environmentCopy", "pixi.toml"), manifest);
    writeFileSync(layoutPath(project, "environmentCopy", "pixi.lock"), lock);
    writeFileSync(layoutPath(project, "environment"), JSON.stringify({ default: "fatigue" }));
    return project;
  }
  const kept = (project: string) =>
    readFileSync(layoutPath(project, "environmentCopy", "pixi.lock"), "utf8");

  it("goes with the project from when it is made, and again when a package is added", async () => {
    const project = mkdtempSync(join(dir, "own-"));
    const here = computer(project);
    const environments = here.open();
    await environments.create({ name: "main", packages: ["numpy"], makeDefault: true });
    assert.equal(kept(project), "version: 6\n");
    // Another project adds a package to it on this computer: this one follows it when it is opened.
    const other = mkdtempSync(join(dir, "other-"));
    writeFileSync(join(here.folder("main"), "pixi.lock"), "before\n");
    await environments.setDefault("main");
    assert.equal(kept(project), "before\n");
    const meta = join(here.folder("main"), "meta.json");
    await environments.add({ name: "main", packages: ["scipy"] });
    assert.equal(kept(project), "version: 6\n");
    assert.equal(JSON.parse(readFileSync(meta, "utf8")).was.length, 1);
    writeFileSync(layoutPath(project, "environmentCopy", "pixi.lock"), "before\n");
    assert.equal(here.open().defaultEnvironment()?.name, "main");
    assert.equal(kept(project), "version: 6\n");
    assert.equal(existsSync(layoutPath(other, "environmentCopy")), false);
  });

  it("is made with the same lock, from a manifest written again, and the project does not change", async () => {
    const project = received();
    const there = computer(project);
    const environments = there.open();
    assert.equal(environments.defaultEnvironment(), undefined);
    const { carried } = await environments.status();
    assert.deepEqual(carried, {
      name: "fatigue",
      packages: ["ipykernel >=7.4.0,<8", "python 3.12.*"],
      exact: true,
      total: 1,
      platforms: ["linux-64"],
      another: false,
    });
    await environments.restore();
    assert.equal(environments.defaultEnvironment()?.name, "fatigue");
    assert.equal(readFileSync(join(there.folder("fatigue"), "pixi.lock"), "utf8"), lockOf());
    assert.ok(there.calls.some((call) => call[0] === "install" && call.includes("--frozen")));
    assert.equal(kept(project), lockOf());
    assert.equal((await environments.status()).carried, undefined);
    const command = environments.commandEnvironment();
    assert.equal(command?.prefix, join(there.folder("fatigue"), ".pixi", "envs", "default"));
    assert.equal(
      command?.lock,
      `# platform: linux-64\n@EXPLICIT\n${FORGE}/linux-64/python-3.12.4-h1_0.conda\n`,
    );
  });

  it("leaves another environment of its name alone, unless the person takes that one", async () => {
    const project = received();
    const there = computer(project);
    await there.open().create({ name: "fatigue", packages: [], makeDefault: false });
    const environments = there.open();
    assert.equal(environments.defaultEnvironment(), undefined, "other versions, so not the same");
    assert.equal((await environments.status()).carried?.another, true);
    assert.equal(kept(project), lockOf());
    await environments.restore();
    assert.equal(environments.defaultEnvironment()?.name, "fatigue-2");
    await environments.setDefault("fatigue");
    assert.equal(environments.defaultEnvironment()?.name, "fatigue");
    assert.equal(kept(project), "version: 6\n");
  });

  it("has the nearest versions on another system, and the project keeps its own", async () => {
    const project = received();
    const there = computer(project, "arm64");
    const environments = there.open();
    assert.equal((await environments.status()).carried?.exact, false);
    await environments.restore();
    assert.match(
      readFileSync(join(there.folder("fatigue"), "pixi.toml"), "utf8"),
      /"linux-aarch64"/,
    );
    assert.equal(there.open().defaultEnvironment()?.name, "fatigue");
    assert.equal(kept(project), lockOf());
  });

  it("is not made when it takes packages from anywhere but conda-forge, or runs something", async () => {
    for (const [manifest, lock, problem] of [
      [
        MANIFEST,
        lockOf("https://example.org/conda-forge/linux-64/python-3.12.4-h1_0.conda"),
        "elsewhere",
      ],
      [MANIFEST, lockOf(`${FORGE}/../evil/linux-64/python-3.12.4-h1_0.conda`), "elsewhere"],
      [`${MANIFEST}\n[pypi-dependencies]\nx = "*"\n`, lockOf(), "elsewhere"],
      [`${MANIFEST}\n[activation]\nscripts = ["run.sh"]\n`, lockOf(), "elsewhere"],
      [`${MANIFEST}evil = { path = "../x" }\n`, lockOf(), "elsewhere"],
      [MANIFEST.replace("['conda-forge']", "['https://example.org/x']"), lockOf(), "elsewhere"],
      [MANIFEST.replace('"fatigue"', '"../../x"'), lockOf(), "unreadable"],
      [MANIFEST, "not: a lock\n", "unreadable"],
    ] as const) {
      const there = computer(received(manifest, lock));
      const environments = there.open();
      assert.equal((await environments.status()).carriedProblem, problem, manifest);
      await assert.rejects(environments.restore(), MethodError);
      assert.ok(!there.calls.some((call) => call[0] === "install"));
    }
  });
});
