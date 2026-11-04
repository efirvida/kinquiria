import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createEnvironments, type Exec } from "./environments.js";
import { MethodError } from "./errors.js";
import { createFixtureProject } from "./fixture.js";
import { validateEvent, validateResult } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { NOW } from "./test-support.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "wb-env-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** A pixi that makes what the real one makes: the manifest, the environment with its interpreter, the lock. */
function fakePixi(options: { failAdd?: string } = {}) {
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
    if (args[0] === "add") {
      if (options.failAdd !== undefined) return { code: 1, stdout: "", stderr: options.failAdd };
      const manifest = String(args[args.indexOf("--manifest-path") + 1]);
      const root = dirname(manifest);
      const prefix = join(root, ".pixi", "envs", "default");
      mkdirSync(join(prefix, "bin"), { recursive: true });
      mkdirSync(join(prefix, "conda-meta"), { recursive: true });
      writeFileSync(join(prefix, "bin", "python"), "");
      writeFileSync(join(prefix, "conda-meta", "python-3.12.4-h1234_0.json"), "{}");
      writeFileSync(join(root, "pixi.lock"), "version: 6\n");
      opts?.onLine?.("Installing python");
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
        ?.python?.endsWith(join(".pixi", "envs", "default", "bin", "python")),
      true,
    );
    assert.deepEqual(validateResult("environments.status", status as never), []);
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
    assert.equal(
      JSON.parse(readFileSync(join(root, ".workbench", "environment.json"), "utf8")).default,
      "two",
    );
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

describe("a notebook's kernel", () => {
  it("says no environment exists, and runs nothing, until there is one; then names the environment", async () => {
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
    } finally {
      await server.close();
    }
  });
});
