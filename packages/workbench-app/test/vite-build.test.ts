import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("production renderer builds without warnings or Node runtime modules", (t) => {
  const output = mkdtempSync(join(tmpdir(), "workbench-vite-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const result = spawnSync("pnpm", ["exec", "vite", "build", "--outDir", output], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, NO_COLOR: "1" },
  });
  const log = `${result.stdout}\n${result.stderr}`;
  assert.equal(result.error, undefined, log);
  assert.equal(result.status, 0, log);
  assert.equal(result.stderr, "", log);
  assert.doesNotMatch(
    result.stdout,
    /warning|externalized for browser|INEFFECTIVE_DYNAMIC_IMPORT|chunks.*larger/i,
  );
  const inspect = (directory: string) => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      if (statSync(path).isDirectory()) inspect(path);
      // pdf.js's own worker is 1.2 MB and cannot be split; it is a worker asset, not a chunk of ours.
      else if (name.endsWith(".js") && !/^pdf\.worker/.test(name)) {
        const code = readFileSync(path, "utf8");
        assert.doesNotMatch(
          code,
          /__vite-browser-external|node:(?:fs|path|crypto|sqlite|child_process)|require\(["'](?:fs|path|crypto)["']\)/,
          path,
        );
        assert.ok(
          Buffer.byteLength(code) <= 500_000,
          `${path} exceeds Vite's default chunk budget`,
        );
      }
    }
  };
  inspect(output);
});
