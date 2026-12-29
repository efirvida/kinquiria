import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** What ADR-0101 forbids, so that a server of several people stays possible. */
const packages = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sources = (folder: string): { path: string; text: string }[] =>
  readdirSync(join(packages, folder), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => join(packages, folder, name))
    .map((path) => ({
      path: relative(packages, path).split(sep).join("/"),
      text: readFileSync(path, "utf8"),
    }));
const having = (folder: string, what: RegExp): string[] =>
  sources(folder)
    .filter(({ text }) => what.test(text))
    .map(({ path }) => path);

test("the interface takes nothing of Node or of Electron", () => {
  assert.ok(sources("workbench-app/src/renderer").length > 100);
  assert.deepEqual(
    having("workbench-app/src/renderer", /(from|import\() ?"(node:[^"]+|electron)"/),
    [],
  );
});

test("the server takes nothing of Electron, but for the file that starts it there", () => {
  assert.deepEqual(
    having("workbench-server/src", /from "electron"|process\.parentPort/).filter(
      (path) => path !== "workbench-server/src/utility-entry.ts",
    ),
    [],
  );
});

test("one place asks the system who the person is", () => {
  const all = readdirSync(packages).flatMap((name) => {
    try {
      return having(`${name}/src`, /\buserInfo\(/);
    } catch {
      return [];
    }
  });
  assert.deepEqual(all, ["core/src/person.ts"]);
});
