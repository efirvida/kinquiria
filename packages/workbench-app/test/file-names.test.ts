import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("no two modules have names that Windows and macOS take for one", () => {
  const root = join(import.meta.dirname, "..", "src");
  const first = new Map<string, string>();
  const clashes: string[] = [];
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
    // An import does not say the ending, so `Groups.tsx` and `groups.ts` are one name too.
    const module = join(entry.parentPath, entry.name).replace(/\.tsx?$/, "");
    const other = first.get(module.toLowerCase());
    if (other !== undefined && other !== module) clashes.push(`${other} and ${module}`);
    first.set(module.toLowerCase(), module);
  }
  assert.deepEqual(clashes, []);
});
