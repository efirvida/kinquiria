#!/usr/bin/env node
// Build and open the workbench in one command: `pnpm ui [path/to/project.yaml] [options]`.
// With no project, the app opens on its Welcome screen and loads nothing by itself.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchPlan } from "./launch-plan.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);

if (flag("--help") || flag("-h")) {
  console.log(`Usage: pnpm ui [path/to/project.yaml] [options]

  project.yaml   The project to open (its folder is accepted too). Without it, the app opens on Welcome and no project
                 is loaded.
  --agent        Replay the recorded demo agent script (no model is called).
  --no-build     Skip the build and start what is already in dist/.
  --registry F   Libraries file (default: the data folder's, ~/.kinquiria/libraries.json).`);
  process.exit(0);
}

const plan = launchPlan(args);

const run = (cmd, cmdArgs, options = {}) => {
  const r = spawnSync(cmd, cmdArgs, { stdio: "inherit", cwd: root, ...options });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (!flag("--no-build")) run("pnpm", ["--filter", "@kinquiria/workbench-app", "build"]);

if (!existsSync(join(app, "node_modules/electron/dist"))) {
  console.log("Electron binary missing: fetching it once (needs network).");
  run("pnpm", ["--filter", "@kinquiria/workbench-app", "setup:electron"]);
}

const env = { ...process.env };
// An inherited WORKBENCH_PROJECT would open that project at launch: only an explicit request sets it.
delete env.WORKBENCH_PROJECT;
const project = plan.kind === "project" ? plan.project : undefined;
if (project) env.WORKBENCH_PROJECT = project;
if (plan.registry) env.WORKBENCH_REGISTRY = resolve(plan.registry);
if (flag("--agent")) {
  env.WORKBENCH_AGENT_SCRIPT = join(root, "packages/workbench-server/src/fixtures/agent-demo.json");
}

console.log(
  `${project ? `Opening ${join(project, "project.yaml")}` : "Opening Welcome"}${env.WORKBENCH_AGENT_SCRIPT ? " with the demo agent" : ""}`,
);
run("pnpm", ["--filter", "@kinquiria/workbench-app", "start"], { env });
