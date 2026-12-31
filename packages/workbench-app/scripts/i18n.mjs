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

// The sentences the server refuses with (`refusal(code, "sentence with {names}", values)` in its code), and the others that
// it marks to be said in the person's language (`toSay("sentence with {names}")`, `factSays("…", values)`), are written into a file of the
// interface, so that they are translated with the rest (ADR-0076 decision 5).
const serverSrc = resolve(app, "../workbench-server/src");
const listed = join(app, "src/renderer/i18n/server-sentences.ts");
function serverSentences() {
  const found = new Set();
  const problems = [];
  for (const name of readdirSync(serverSrc, { recursive: true })) {
    if (!name.endsWith(".ts") || name.endsWith(".test.ts") || name.endsWith(".d.ts")) continue;
    const code = readFileSync(join(serverSrc, name), "utf8");
    for (const call of code.matchAll(/(?<![\w.])refusal\(\s*/g)) {
      const rest = code.slice(call.index + call[0].length);
      // The code, then the sentence: both written as they are, never built.
      const args = rest.match(
        /^(?:"(?:[^"\\\n]|\\.)*"|[\w.]+)\s*,\s*("(?:[^"\\\n]|\\.)*"|`(?:[^`\\$]|\\.)*`)\s*[,)]/,
      );
      if (/^code: string/.test(rest)) continue; // the definition itself
      if (!args) {
        const line = code.slice(0, call.index).split("\n").length;
        problems.push(`${name}:${line}: the sentence of a refusal is written as one plain text`);
        continue;
      }
      found.add(args[1].startsWith("`") ? args[1].slice(1, -1).replace(/\\`/g, "`") : JSON.parse(args[1]));
    }
    for (const call of code.matchAll(/(?<![\w.])(?:toSay|factSays)\(\s*/g)) {
      const text = code.slice(call.index + call[0].length).match(/^("(?:[^"\\\n]|\\.)*")\s*[,)]/);
      if (text) found.add(JSON.parse(text[1]));
      else {
        const line = code.slice(0, call.index).split("\n").length;
        problems.push(`${name}:${line}: a sentence to be said is written as one plain text`);
      }
    }
  }
  // What the packages under the server refuse in words: of the ledger, and of the steps of a review.
  const TEXT = String.raw`\s*("(?:[^"\\\n]|\\.)*"|\x60)`;
  for (const [folder, calls] of [
    ["../ledger/src", ["new ClaimRefusal\\("]],
    ["../discovery/src", ["\\{\\s*text:"]],
    ["../core/src", ["(?<![\\w.])refuse\\(", '(?<![\\w.])at\\(review, "\\w+",', "\\{\\s*text:"]],
  ]) {
    const from = resolve(app, folder);
    const names = folder.includes("core")
      ? ["review.ts"]
      : folder.includes("discovery")
        ? ["openalex-limit.ts"]
        : readdirSync(from);
    for (const name of names) {
      if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
      const code = readFileSync(join(from, name), "utf8");
      for (const call of code.matchAll(new RegExp(`(?:${calls.join("|")})${TEXT}`, "g"))) {
        if (call[1].startsWith('"')) found.add(JSON.parse(call[1]));
        else {
          const line = code.slice(0, call.index).split("\n").length;
          problems.push(`${name}:${line}: the sentence of a refusal is written as one plain text`);
        }
      }
    }
  }
  // What the main process refuses with of its own: the opening, the making and the migration of a project.
  const lifecycle = readFileSync(join(app, "src/main/project-lifecycle.ts"), "utf8");
  for (const call of lifecycle.matchAll(/new ProjectError\(\s*"(\w+)",\s*("[A-Z](?:[^"\\\n]|\\.)*")/g))
    if (call[1] !== "invalid_params") found.add(JSON.parse(call[2]));
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  return [...found].sort();
}
const sentencesFile = (sentences) =>
  [
    "// biome-ignore-all format: written by scripts/i18n.mjs from the sentences the server refuses with",
    'import type { MessageDescriptor } from "@lingui/core";',
    ...(sentences.length > 0 ? ['import { msg } from "@lingui/core/macro";'] : []),
    "",
    "export const SERVER_SENTENCES: Readonly<Record<string, MessageDescriptor>> = {",
    ...sentences.map((text) => `  ${JSON.stringify(text)}: msg({ message: ${JSON.stringify(text)} }),`),
    "};",
    "",
  ].join("\n");
const wanted = sentencesFile(serverSentences());
let had = "";
try {
  had = readFileSync(listed, "utf8");
} catch {}
if (had !== wanted) {
  if (check) {
    console.error(
      "Out of date: src/renderer/i18n/server-sentences.ts. Run pnpm --filter @kinquiria/workbench-app i18n:extract",
    );
    process.exitCode = 1;
  } else writeFileSync(listed, wanted);
}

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
