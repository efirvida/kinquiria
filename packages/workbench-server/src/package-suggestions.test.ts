import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { listPackageProposals, proposePackages } from "@kinquiria/harness";
import { createEnvironments, type Exec } from "./environments.js";
import { createPackageSuggestions } from "./package-suggestions.js";
import { validateResult } from "./protocol.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "kq-suggest-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

interface Pkg {
  name: string;
  version: string;
  size_bytes: number;
}

/** A pixi whose lock is the list of its packages. Adding meshio brings rich and moves numpy; `failure` makes it refuse. */
function world() {
  const base = mkdtempSync(join(dir, "w-"));
  const projectDir = join(base, "project");
  mkdirSync(projectDir);
  const calls: string[][] = [];
  let failure: string | undefined;
  const lockOf = (manifest: string) => join(dirname(manifest), "pixi.lock");
  const read = (manifest: string): Pkg[] =>
    existsSync(lockOf(manifest)) ? JSON.parse(readFileSync(lockOf(manifest), "utf8")) : [];
  const exec: Exec = async (_command, args) => {
    calls.push([...args]);
    const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
    if (args[0] === "--version") return ok("pixi 0.84.0\n");
    if (args[0] === "init") {
      mkdirSync(String(args.at(-1)), { recursive: true });
      writeFileSync(join(String(args.at(-1)), "pixi.toml"), "[dependencies]\n");
      return ok();
    }
    const at = args.indexOf("--manifest-path");
    const manifest = String(args[at + 1]);
    if (args[0] === "list") return ok(JSON.stringify(read(manifest)));
    if (args[0] !== "add") return { code: 1, stdout: "", stderr: "unknown" };
    if (failure !== undefined) return { code: 1, stdout: "", stderr: failure };
    const had = read(manifest);
    const next = new Map(had.map((pkg) => [pkg.name, pkg]));
    let text = readFileSync(manifest, "utf8");
    for (const name of args.slice(at + 2)) {
      text += `${name} = "*"\n`;
      next.set(name, { name, version: "1.0", size_bytes: 1000 });
      if (name === "meshio") {
        next.set("rich", { name: "rich", version: "13", size_bytes: 500 });
        if (next.has("numpy")) next.set("numpy", { name: "numpy", version: "2.0", size_bytes: 9 });
      }
    }
    writeFileSync(manifest, text);
    writeFileSync(lockOf(manifest), JSON.stringify([...next.values()]));
    if (!args.includes("--no-install")) {
      const bin = join(dirname(manifest), ".pixi", "envs", "default", "bin");
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, "python"), "");
    }
    return ok();
  };
  writeFileSync(join(base, "pixi"), "");
  const environments = createEnvironments({
    dataDir: base,
    projectDir,
    platform: "linux",
    exec,
    env: { KINQUIRIA_PIXI: join(base, "pixi") },
    home: base,
  });
  let told = 0;
  const service = createPackageSuggestions({
    projectDir,
    environments,
    person: () => "person:local",
    now: () => new Date("2026-12-26T10:00:00Z"),
    changed: () => told++,
  });
  const suggest = (packages: string[], more: object = {}) =>
    proposePackages(projectDir, { packages, reason: "It reads `a.msh`.", ...more }, { model: "m" });
  return {
    projectDir,
    environments,
    service,
    suggest,
    calls,
    told: () => told,
    fail: (words: string | undefined) => {
      failure = words;
    },
    filesOf: (name: string) =>
      ["pixi.toml", "pixi.lock"].map((file) =>
        readFileSync(join(environments.directoryOf(name), file), "utf8"),
      ),
  };
}

test("what would change is worked out without touching the environment, and accepting installs it", async () => {
  const w = world();
  await w.environments.create({ name: "mesh", packages: ["numpy"], makeDefault: true });
  const { id, environment } = w.suggest(["meshio"]);
  assert.equal(environment, "mesh", "the project's own environment when none is named");
  const list = w.service.list();
  assert.deepEqual(validateResult("environments.suggestions", list), []);
  assert.deepEqual(
    list.suggestions.map(({ exists, packages }) => [exists, packages]),
    [[true, ["meshio"]]],
  );
  const before = w.filesOf("mesh");
  const left = () => readdirSync(tmpdir()).filter((name) => name.startsWith("kinquiria-preview-"));
  const temporary = left();
  const preview = await w.service.preview({ id });
  assert.deepEqual(validateResult("environments.suggestion.preview", preview), []);
  assert.deepEqual(
    preview.added.map(({ name, sizeBytes }) => [name, sizeBytes]),
    [
      ["meshio", 1000],
      ["rich", 500],
    ],
  );
  assert.deepEqual(preview.changed, [{ name: "numpy", from: "1.0", to: "2.0" }]);
  assert.deepEqual(preview.removed, []);
  assert.match(preview.manifest.after, /meshio/);
  assert.doesNotMatch(preview.manifest.before, /meshio/);
  assert.deepEqual(w.filesOf("mesh"), before);
  assert.deepEqual(
    left().filter((name) => !temporary.includes(name)),
    [],
  );
  assert.ok(w.calls.at(-2)?.includes("--no-install"));

  await w.service.accept({ id });
  assert.match(w.filesOf("mesh")[0] ?? "", /meshio/);
  assert.deepEqual(w.service.list().suggestions, []);
  assert.equal(listPackageProposals(w.projectDir)[0]?.state, "accepted");
  assert.equal(w.told(), 1);
  await assert.rejects(w.service.accept({ id }), /does not wait any more/);
});

test("an environment that does not exist is made with what its cells need, and is not the default", async () => {
  const w = world();
  await w.environments.create({ name: "mesh", packages: [], makeDefault: true });
  const { id } = w.suggest(["r-ggplot2"], { environment: "plots", language: "r" });
  const preview = await w.service.preview({ id });
  assert.equal(preview.exists, false);
  assert.deepEqual(preview.added.map(({ name }) => name).sort(), [
    "jupyter_client",
    "r-ggplot2",
    "r-irkernel",
  ]);
  assert.ok(!existsSync(w.environments.directoryOf("plots")));
  await w.service.accept({ id });
  assert.ok(w.environments.ready("plots"));
  assert.equal(w.environments.defaultEnvironment()?.name, "mesh");
});

test("one that cannot be installed says why and waits again; a rejected one changes nothing", async () => {
  const w = world();
  await w.environments.create({ name: "mesh", packages: [], makeDefault: true });
  const before = w.filesOf("mesh");
  const { id } = w.suggest(["meshio"]);
  w.fail("No candidates were found for meshio");
  await assert.rejects(w.service.preview({ id }), /No candidates/);
  await assert.rejects(w.service.accept({ id }), /No candidates/);
  assert.deepEqual(
    w.service.list().suggestions.map((one) => [one.id, one.installing]),
    [[id, undefined]],
  );
  assert.deepEqual(w.filesOf("mesh"), before);
  w.fail(undefined);
  await w.service.reject({ id });
  assert.deepEqual(w.service.list().suggestions, []);
  assert.deepEqual(w.filesOf("mesh"), before);
  assert.throws(() => w.suggest(["meshio"]), /rejected these packages/);
});
