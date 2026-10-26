#!/usr/bin/env node
// Build and open the workbench in one command: `pnpm ui [project-dir] [options]`.
// With no project, it opens a demo project built from the test fixture (offline, no model).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);

if (flag("--help") || flag("-h")) {
  console.log(`Usage: pnpm ui [project-dir] [options]

  project-dir    Folder to open. Without it, a demo project is used (see --demo-dir).
  --agent        Replay the recorded demo agent script (no model is called).
  --no-build     Skip the build and start what is already in dist/.
  --registry F   Libraries file (default: the demo one, or Electron's user data).
  --demo-dir D   Where the demo project lives (default: ~/gs-demo). Created if missing.
  --reset-demo   Rebuild the demo project from the fixture.`);
  process.exit(0);
}

const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const valued = new Set(["--registry", "--demo-dir"].flatMap((n) => [n, value(n)]));
const projectArg = args.find((a) => !a.startsWith("-") && !valued.has(a));

const run = (cmd, cmdArgs, options = {}) => {
  const r = spawnSync(cmd, cmdArgs, { stdio: "inherit", cwd: root, ...options });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (!flag("--no-build")) run("pnpm", ["--filter", "@gentle-science/workbench-app", "build"]);

if (!existsSync(join(app, "node_modules/electron/dist"))) {
  console.log("Electron binary missing: fetching it once (needs network).");
  run("pnpm", ["--filter", "@gentle-science/workbench-app", "setup:electron"]);
}

const env = { ...process.env };
let project = projectArg ? resolve(projectArg) : undefined;
let registry = value("--registry");

if (!project) {
  const demo = resolve(value("--demo-dir") ?? join(homedir(), "gs-demo"));
  project = join(demo, "project");
  registry ??= join(demo, "user-data", "libraries.json");
  if (flag("--reset-demo") || !existsSync(project)) {
    if (flag("--reset-demo") && existsSync(demo)) {
      console.error(`--reset-demo: remove ${demo} yourself first; this script never deletes folders.`);
      process.exit(1);
    }
    const server = pathToFileURL(join(root, "packages/workbench-server/dist/index.js")).href;
    const { createFixtureProject } = await import(server);
    await createFixtureProject(demo, { now: () => new Date() });
    console.log(`Demo project created in ${demo}`);
  }
}

env.WORKBENCH_PROJECT = project;
if (registry) env.WORKBENCH_REGISTRY = resolve(registry);
if (flag("--agent")) {
  env.WORKBENCH_AGENT_SCRIPT = join(root, "packages/workbench-server/src/fixtures/agent-demo.json");
}

console.log(`Opening ${project}${env.WORKBENCH_AGENT_SCRIPT ? " with the demo agent" : ""}`);
run("pnpm", ["--filter", "@gentle-science/workbench-app", "start"], { env });
