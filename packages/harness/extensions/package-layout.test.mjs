import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).pi;

// Pi loads every top-level .md file of a `prompts` directory as a prompt template
// (observed with `pi -e ./packages/harness`, RPC get_commands: README.md became a
// command named "README"). Documentation must live outside the prompt directories.
test("prompt directories hold only prompt templates, not documentation", () => {
  for (const dir of manifest.prompts) {
    const markdown = readdirSync(join(root, dir)).filter((name) => name.endsWith(".md"));
    assert.deepEqual(
      markdown.filter((name) => /^readme/i.test(name)),
      [],
      `${dir} would expose README as a Pi prompt`,
    );
  }
});

test("the manifest's resource directories exist, even while empty", () => {
  for (const dir of [...manifest.prompts, ...manifest.skills, ...manifest.subagents.agents]) {
    assert.ok(readdirSync(join(root, dir)).length >= 1, `${dir} must exist and be tracked`);
  }
});
