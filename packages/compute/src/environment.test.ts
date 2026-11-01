import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  describeEnvironment,
  type EnvironmentDescriptor,
  environmentRefusal,
  UnresolvedEnvironment,
} from "./environment.js";
import { isolationRefusal } from "./isolation.js";

const sha = (bytes: string | Buffer) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const digestOf = (hex: string) => `sha256:${hex}`;
const LOCK = "# platform: linux-64\n@EXPLICIT\nhttps://conda.example/pkg-a.tar.bz2\n";
const conda = (over: Partial<EnvironmentDescriptor> = {}): EnvironmentDescriptor => ({
  kind: "conda",
  name: "analysis",
  lock: LOCK,
  ...over,
});

describe("environment descriptor", () => {
  it("refuses a conda descriptor without a lock and names the empty pin", () => {
    assert.throws(
      () => describeEnvironment({ kind: "conda", name: "analysis" }),
      (error: unknown) => error instanceof UnresolvedEnvironment && /pin/.test(error.message),
    );
    assert.throws(
      () => describeEnvironment({ kind: "conda", name: "analysis", lock: "   \n" }),
      UnresolvedEnvironment,
    );
  });

  it("gives the same lock the same deterministic digest and a changed lock a different one", () => {
    const a = describeEnvironment(conda());
    const b = describeEnvironment(conda());
    const changed = describeEnvironment(conda({ lock: `${LOCK}extra\n` }));
    assert.match(a.digest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(a.digest, b.digest);
    assert.notEqual(a.digest, changed.digest);
  });

  it("records the lock digest and byte length, counting UTF-8 bytes rather than characters", () => {
    const lock = "# región: ñandú\n@EXPLICIT\n";
    const snapshot = describeEnvironment(conda({ lock }));
    assert.equal(snapshot.kind, "conda");
    assert.equal(snapshot.lockDigest, sha(lock));
    assert.equal(snapshot.lockBytes, Buffer.byteLength(lock, "utf8"));
    assert.notEqual(snapshot.lockBytes, lock.length);
  });

  it("refuses kind none that carries a lock, a name or a micromamba pin", () => {
    assert.throws(() => describeEnvironment({ kind: "none", lock: LOCK }));
    assert.throws(() => describeEnvironment({ kind: "none", name: "analysis" }));
    assert.throws(() =>
      describeEnvironment({
        kind: "none",
        micromamba: { digest: digestOf("a".repeat(64)), size: 10 },
      }),
    );
  });

  it("refuses an invalid micromamba digest and records a valid one as digest and size", () => {
    assert.throws(
      () => describeEnvironment(conda({ micromamba: { digest: "sha256:XYZ", size: 10 } })),
      UnresolvedEnvironment,
    );
    assert.throws(
      () =>
        describeEnvironment(conda({ micromamba: { digest: digestOf("b".repeat(64)), size: 0 } })),
      UnresolvedEnvironment,
    );
    const pinned = describeEnvironment(
      conda({ micromamba: { digest: digestOf("b".repeat(64)), size: 4096 } }),
    );
    assert.equal(pinned.micromambaDigest, digestOf("b".repeat(64)));
    assert.equal(pinned.micromambaBytes, 4096);
  });

  it("verifies the declared descriptor against the recorded snapshot", () => {
    const declared = conda();
    const recorded = describeEnvironment(declared);
    assert.equal(environmentRefusal(declared, recorded), undefined);
    const changedLock = conda({ lock: `${LOCK}extra\n` });
    assert.equal(
      environmentRefusal(changedLock, recorded),
      "recorded environment snapshot does not match the declared environment",
    );
    const noneSnapshot = describeEnvironment({ kind: "none" });
    const reason = environmentRefusal(declared, noneSnapshot);
    assert.match(reason ?? "", /does not match/);
  });

  it("returns a reason, not a throw, when the declared descriptor is unresolved", () => {
    const recorded = describeEnvironment({ kind: "none" });
    const reason = environmentRefusal({ kind: "conda", name: "analysis" }, recorded);
    assert.match(reason ?? "", /pin/);
  });
});

describe("isolation posture", () => {
  it("refuses a missing posture, an unavailable one and one without a real layer", () => {
    assert.equal(isolationRefusal(undefined), "isolation posture was not reported");
    assert.equal(
      isolationRefusal({ layers: ["bwrap"], status: "unavailable" }),
      "isolation is unavailable",
    );
    assert.equal(
      isolationRefusal({ layers: ["none"], status: "enforced" }),
      "no isolation layer was applied",
    );
    assert.equal(
      isolationRefusal({ layers: [], status: "enforced" }),
      "no isolation layer was applied",
    );
  });

  it("accepts an enforced posture with a real layer", () => {
    assert.equal(isolationRefusal({ layers: ["bwrap"], status: "enforced" }), undefined);
  });
});
