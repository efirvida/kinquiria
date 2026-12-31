import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("production renderer builds without warnings or Node runtime modules", (t) => {
  const vite = join(
    dirname(createRequire(import.meta.url).resolve("vite/package.json")),
    "bin/vite.js",
  );
  const output = mkdtempSync(join(tmpdir(), "workbench-vite-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [vite, "build", "--outDir", output], {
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
        // The text editor is its own lazy chunk (ADR-0060 §6, ui/TextEditor.tsx): 3.3 MB, loaded when a text file opens. M8b added
        // Monaco's quick-fix modules (Ctrl+. on a grammar finding), which took the chunk to 3,300,110 bytes: the budget and the warning limit of vite.config.ts went from 3.30 to 3.40 MB.
        // The made-up language is longer than any other and only the tests load it.
        const budget = /^monaco-[\w-]+\.js$/.test(name)
          ? 3_400_000
          : /^pseudo-/.test(name)
            ? 700_000
            : // The texts of the licences of all the application carries: data, read when a person opens that list.
              /^ComponentLicences-/.test(name)
              ? 620_000
              : // The drawing of molecules, which comes built and is loaded with the first of them.
                /^3dmol-/.test(name)
                ? 600_000
                : 500_000;
        assert.ok(
          Buffer.byteLength(code) <= budget,
          `${path} exceeds its chunk budget (${budget} bytes)`,
        );
      }
    }
  };
  inspect(output);
  // The letters are files that a stylesheet names: their licence asks for its notice in every copy, and the window takes no
  // letter that is written inside the stylesheet (CSP font-src 'self').
  const assets = join(output, "assets");
  const texts = (part: RegExp) =>
    readdirSync(assets)
      .filter((name) => part.test(name))
      .map((name) => readFileSync(join(assets, name), "utf8"))
      .join("\n");
  for (const letters of ["ibm-plex-mono", "ibm-plex-sans", "jetbrains-mono", "fira-code"])
    assert.ok(texts(/^ComponentLicences-/).includes(`@fontsource/${letters}`), letters);
  // It comes built, with the packages it needs inside.
  for (const inside of ["3dmol", "upng-js", "netcdfjs"])
    assert.ok(texts(/^ComponentLicences-/).includes(inside), inside);
  assert.doesNotMatch(texts(/^3dmol-/), /\beval\(/);
  assert.ok(!texts(/\.css$/).includes("data:font"));
});
