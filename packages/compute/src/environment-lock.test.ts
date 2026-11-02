import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeEnvironment, lockFor, UnresolvedEnvironment } from "./environment.js";

const LINUX = "# platform: linux-64\n@EXPLICIT\nhttps://conda.example/a-linux.conda\n";
const WINDOWS = "# platform: win-64\n@EXPLICIT\nhttps://conda.example/a-win.conda\n";

describe("locks per platform", () => {
  it("accepts one lock per conda platform and describes them the same whatever the key order", () => {
    const one = describeEnvironment({
      kind: "conda",
      name: "a",
      lock: { "linux-64": LINUX, "win-64": WINDOWS },
    });
    const two = describeEnvironment({
      kind: "conda",
      name: "a",
      lock: { "win-64": WINDOWS, "linux-64": LINUX },
    });
    assert.equal(one.digest, two.digest);
    assert.equal(one.lockDigest, two.lockDigest);
    assert.deepEqual(one.lockPlatforms, ["linux-64", "win-64"]);
  });

  it("returns the lock of the platform asked for, and names the missing one when there is none", () => {
    const declared = {
      kind: "conda" as const,
      name: "a",
      lock: { "linux-64": LINUX, "win-64": WINDOWS },
    };
    assert.equal(lockFor(declared, "win-64"), WINDOWS);
    assert.throws(
      () => lockFor(declared, "osx-arm64"),
      (error: unknown) => {
        assert.ok(error instanceof UnresolvedEnvironment);
        assert.match(String((error as Error).message), /no lock for osx-arm64/);
        return true;
      },
    );
  });

  it("refuses a record with an empty lock for a platform", () => {
    assert.throws(
      () =>
        describeEnvironment({
          kind: "conda",
          name: "a",
          lock: { "linux-64": LINUX, "win-64": "  " },
        }),
      UnresolvedEnvironment,
    );
  });

  it("serves a single text lock only for the platform its header declares, never for another", () => {
    const single = { kind: "conda" as const, name: "a", lock: LINUX };
    assert.equal(lockFor(single, "linux-64"), LINUX);
    assert.throws(() => lockFor(single, "win-64"), /declares platform linux-64, not win-64/);
    const headerless = { kind: "conda" as const, name: "a", lock: "@EXPLICIT\nhttps://x\n" };
    assert.throws(() => lockFor(headerless, "linux-64"), /no platform header/);
  });
});
