import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createToolchainReport, detectLatex, distributionOf } from "./latex-environment.js";
import { readVersion, systemToolchain, type Toolchain } from "./manuscript-build.js";

async function binDir(tools: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wb-latexenv-"));
  for (const [name, script] of Object.entries(tools)) {
    await writeFile(join(dir, name), `#!/bin/sh\n${script}\n`);
    await chmod(join(dir, name), 0o755);
  }
  return dir;
}

test("distribution: named only when the version text states it", () => {
  assert.deepEqual(distributionOf("pdfTeX 3.14 (TeX Live 2023/Debian)"), {
    name: "TeX Live",
    year: 2023,
  });
  assert.deepEqual(distributionOf("MiKTeX-pdfTeX 4.17 (MiKTeX 24.1)"), { name: "MiKTeX" });
  assert.deepEqual(distributionOf("Tectonic 0.15.0"), { name: "Tectonic" });
  assert.equal(distributionOf("pdfTeX 3.14159265-2.6-1.40.21"), undefined);
  assert.equal(distributionOf("latexmk Version 4.83"), undefined);
});

test("detection: paths and versions from PATH; a tool that does not answer is found with no version", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  const dir = await binDir({
    pdflatex: 'echo "pdfTeX 3.14 (TeX Live 2026)"; echo second',
    xelatex: "sleep 30",
    bibtex: "exit 0",
    tectonic: 'echo "Tectonic 0.15.0"',
  });
  try {
    const started = Date.now();
    const toolchain = systemToolchain({ PATH: dir });
    const wrapped: Toolchain = {
      ...toolchain,
      version: (path) => readVersion(path, { PATH: dir }, 300),
    };
    const report = await detectLatex(wrapped);
    assert.ok(Date.now() - started < 5000, "a silent tool is cut off");
    assert.deepEqual(report.engines, [
      { name: "pdflatex", path: join(dir, "pdflatex"), version: "pdfTeX 3.14 (TeX Live 2026)" },
      { name: "xelatex", path: join(dir, "xelatex") },
    ]);
    assert.deepEqual(report.drivers, [
      { name: "tectonic", path: join(dir, "tectonic"), version: "Tectonic 0.15.0" },
    ]);
    assert.deepEqual(report.bibliography, [{ name: "bibtex", path: join(dir, "bibtex") }]);
    // The build would take Tectonic (no latexmk), so the distribution is Tectonic's.
    assert.deepEqual(report.distribution, { name: "Tectonic" });
    assert.deepEqual(report.route, { tool: "tectonic", path: join(dir, "tectonic") });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("detection: nothing on PATH is an empty report with no route and no distribution", async () => {
  const report = await detectLatex(systemToolchain({ PATH: "/nonexistent" }));
  assert.deepEqual(report, { engines: [], drivers: [], bibliography: [] });
});

test("a version read is bounded in output and does not run a shell", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  const dir = await binDir({
    flood:
      'i=0; while [ $i -lt 100000 ]; do echo "line $i padding padding padding"; i=$((i+1)); done',
    echoes: 'echo "$@"',
  });
  try {
    const text = await readVersion(join(dir, "flood"), {});
    assert.ok((text?.length ?? 0) <= 8 * 1024);
    assert.equal((await readVersion(join(dir, "echoes"), {}))?.trim(), "--version");
    assert.equal(await readVersion(join(dir, "missing"), {}), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("manuscript.toolchain: the report is cached for the life of the service, refresh looks again", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  const dir = await binDir({});
  try {
    const toolchain = createToolchainReport({ toolchain: systemToolchain({ PATH: dir }) });
    assert.deepEqual((await toolchain({})).engines, []);
    await writeFile(join(dir, "pdflatex"), "#!/bin/sh\necho 'pdfTeX (TeX Live 2026)'\n");
    await chmod(join(dir, "pdflatex"), 0o755);
    assert.deepEqual((await toolchain({})).engines, []);
    const fresh = await toolchain({ refresh: true });
    assert.equal(fresh.engines[0]?.name, "pdflatex");
    assert.deepEqual(fresh.distribution, { name: "TeX Live", year: 2026 });
    assert.deepEqual(fresh.route, { tool: "pdflatex", path: join(dir, "pdflatex") });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
