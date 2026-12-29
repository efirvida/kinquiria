import { readFileSync } from "node:fs";
import { changePackageInProcess } from "./packages.js";
import { loadPluginCatalogInProcess } from "./plugins.js";
import type { ChildAnswer, ChildWork } from "./plugins-child.js";

/** Child-process entry: the work as argument, its input as JSON on stdin, and the answer as the last line of stdout. */
const input = JSON.parse(readFileSync(0, "utf8"));
const work = process.argv[2] as ChildWork;
let answer: ChildAnswer;
try {
  const value =
    work === "catalog"
      ? await loadPluginCatalogInProcess(input)
      : await changePackageInProcess(input, work);
  answer = { value: value ?? null };
} catch (error) {
  answer = { problem: error instanceof Error ? error.message : String(error) };
}
process.stdout.write(`\n${JSON.stringify(answer)}\n`, () => process.exit(0));
