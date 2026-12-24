#!/usr/bin/env node
// The sentences of the interface (ADR-0076).
//   pnpm i18n:extract   reads them from the code into src/renderer/i18n/locales/*.po
//   pnpm i18n:check     fails when the files are not what the code says, or when Spanish lacks a sentence
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const folder = join(app, "src/renderer/i18n/locales");
const files = () => readdirSync(folder).filter((name) => name.endsWith(".po"));
const read = () =>
  Object.fromEntries(files().map((name) => [name, readFileSync(join(folder, name), "utf8")]));

const check = process.argv.includes("--check");
const before = read();
const run = spawnSync("pnpm", ["exec", "lingui", "extract", "--clean"], { cwd: app, encoding: "utf8" });
if (run.status !== 0) {
  console.error(run.stdout + run.stderr);
  process.exit(1);
}
// The date and the line numbers change with every edit and say nothing about the sentences.
for (const name of files()) {
  const path = join(folder, name);
  const text = readFileSync(path, "utf8")
    .replace(/^"POT-Creation-Date:.*\n/m, "")
    .replace(/^(#: .*?):\d+$/gm, "$1")
    .replace(/^(#: .*)\n(?:\1\n)+/gm, "$1\n");
  writeFileSync(path, text);
}
const after = read();
const missing = [...after["es.po"].matchAll(/^msgid "(.+)"\nmsgstr ""\n(?!")/gm)].map((m) => m[1]);
if (missing.length > 0) {
  console.error(`Spanish lacks ${missing.length} sentences:\n  ${missing.join("\n  ")}`);
  if (check) process.exitCode = 1;
}
if (check) {
  const changed = Object.keys(after).filter((name) => after[name] !== before[name]);
  for (const name of changed) writeFileSync(join(folder, name), before[name] ?? "");
  if (changed.length > 0) {
    console.error(`Out of date: ${changed.join(", ")}. Run pnpm --filter @kinquiria/workbench-app i18n:extract`);
    process.exitCode = 1;
  }
}
