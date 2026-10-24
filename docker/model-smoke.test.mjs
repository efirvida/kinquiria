import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { accessSync, constants, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./model-smoke.sh", import.meta.url));
const cleanEnv = () => {
  const env = { ...process.env };
  delete env.GS_AUTH_JSON;
  delete env.GS_ALLOW_SHORT_TOKEN;
  return env;
};

test("smoke script exists and is executable", () => {
  accessSync(script, constants.X_OK);
});

const fakeDocker = (dir, code) => {
  writeFileSync(join(dir, "docker"), `#!/bin/sh\nexit ${code}\n`, { mode: 0o700 });
  symlinkSync(process.execPath, join(dir, "node"));
  return { ...cleanEnv(), PATH: dir };
};

test("missing explicit credential is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "model-smoke-test-"));
  try {
    const result = spawnSync("/bin/bash", [script, "lazy"], {
      env: fakeDocker(dir, 0),
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "FAIL: set GS_AUTH_JSON explicitly to a credential file path\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unreachable Docker is refused before opening credentials without sg", () => {
  const dir = mkdtempSync(join(tmpdir(), "model-smoke-test-"));
  try {
    const env = fakeDocker(dir, 1);
    const file = join(dir, "synthetic.json");
    const bytes = JSON.stringify({
      openai: { type: "oauth", access: "FAKE-DO-NOT-PRINT", expires: 4_102_444_800_000 },
    });
    writeFileSync(file, bytes, { mode: 0o600 });
    for (const credential of [file, join(dir, "does-not-exist.json")]) {
      const result = spawnSync("/bin/bash", [script, "lazy"], {
        env: { ...env, GS_AUTH_JSON: credential },
        encoding: "utf8",
      });
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.equal(
        result.stderr,
        "FAIL: Docker is not reachable (is the current user in the docker group?)\n",
      );
      assert.equal(readFileSync(file, "utf8"), bytes);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("expired synthetic credential is refused without exposing or changing it", () => {
  const dir = mkdtempSync(join(tmpdir(), "model-smoke-test-"));
  try {
    const file = join(dir, "synthetic.json");
    const bytes = JSON.stringify({
      openai: { type: "oauth", access: "FAKE-DO-NOT-PRINT", expires: Date.now() - 60_000 },
    });
    writeFileSync(file, bytes, { mode: 0o600 });
    const result = spawnSync("/bin/bash", [script, "lazy"], {
      env: { ...fakeDocker(dir, 0), GS_AUTH_JSON: file },
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(
      result.stderr,
      "WARNING: an OAuth token near expiry could be refreshed; a provider could rotate it, even with a read-only original.\n" +
        "FAIL: token expires in fewer than 10 minutes; use GS_ALLOW_SHORT_TOKEN=1 to override\n",
    );
    assert.equal(readFileSync(file, "utf8"), bytes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bash syntax is valid", () => {
  const result = spawnSync("bash", ["-n", script], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
});
