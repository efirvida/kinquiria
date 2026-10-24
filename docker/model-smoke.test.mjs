import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { accessSync, constants, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

test("missing explicit credential is refused", () => {
  const result = spawnSync("bash", [script, "lazy"], { env: cleanEnv(), encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "FAIL: set GS_AUTH_JSON explicitly to a credential file path\n");
});

test("expired synthetic credential is refused without exposing or changing it", () => {
  const dir = mkdtempSync(join(tmpdir(), "model-smoke-test-"));
  try {
    const file = join(dir, "synthetic.json");
    const bytes = JSON.stringify({
      openai: { type: "oauth", access: "FAKE-DO-NOT-PRINT", expires: Date.now() - 60_000 },
    });
    writeFileSync(file, bytes, { mode: 0o600 });
    const result = spawnSync("bash", [script, "lazy"], {
      env: { ...cleanEnv(), GS_AUTH_JSON: file },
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
