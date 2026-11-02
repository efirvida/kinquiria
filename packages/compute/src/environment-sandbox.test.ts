import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { EnvironmentSandbox } from "./environment-sandbox.js";
import { isolationRefusal } from "./isolation.js";

let root: string;
let prefix: string;
before(() => {
  root = mkdtempSync(join(tmpdir(), "env-sandbox-"));
  prefix = join(root, "envs", "analysis");
  mkdirSync(join(prefix, "bin"), { recursive: true });
  writeFileSync(join(prefix, "bin", "marker"), "");
});
after(() => rmSync(root, { recursive: true, force: true }));

const request = (command: string) => ({
  command,
  cwd: root,
  reads: [],
  writes: [],
  networkHosts: [],
  wallSeconds: 10,
});

describe("environment sandbox", {
  skip: process.platform === "win32" ? "Windows arrives with the platform slice" : false,
}, () => {
  it("runs inside the environment prefix and reports an environment-only posture", async () => {
    const sandbox = new EnvironmentSandbox(prefix);
    assert.equal(await sandbox.available(), true);
    const result = await sandbox.execute(
      request('echo "$CONDA_PREFIX"; test -f "$(command -v marker)" && echo found'),
    );
    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout, `${prefix}\nfound\n`);
    assert.deepEqual(result.isolation, { layers: ["none"], status: "environment-only" });
    assert.equal(
      isolationRefusal(result.isolation),
      undefined,
      "an honest environment-only posture is accepted",
    );
  });

  it("is unavailable when its environment does not exist, so nothing runs", async () => {
    const sandbox = new EnvironmentSandbox(join(root, "envs", "missing"));
    assert.equal(await sandbox.available(), false);
    await assert.rejects(sandbox.execute(request("true")), /sandbox unavailable/);
  });

  it("does not let an OS layer be claimed under the environment-only status", () => {
    assert.match(
      String(isolationRefusal({ layers: ["bwrap"], status: "environment-only" })),
      /cannot name an OS isolation layer/,
    );
  });
});
