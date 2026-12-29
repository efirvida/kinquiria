import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { sshShell } from "./remote-shell.js";

it("says how much of a large pack has gone, and it gets there whole", {
  skip: process.platform === "win32",
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "kq-shell-"));
  try {
    // A slow connection: the first part of what is sent waits three seconds.
    const ssh = join(dir, "ssh");
    await writeFile(ssh, '#!/bin/sh\nfor line; do :; done\nsleep 3\nexec sh -c "$line"\n');
    await chmod(ssh, 0o755);
    const pack = randomBytes(3_000_000);
    await writeFile(join(dir, "pack.sh"), pack);
    const gone: number[] = [];
    const answer = await sshShell({ env: process.env as Record<string, string>, ssh }).send(
      "tower",
      [{ from: dir, files: ["pack.sh"] }],
      `mkdir '${dir}/there' && tar -xzf - -C '${dir}/there'`,
      undefined,
      (bytes) => gone.push(bytes),
    );
    assert.equal(answer.code, 0, answer.err);
    assert.ok(gone.length > 0);
    assert.ok(gone.every((bytes) => bytes > 0 && bytes < 3_100_000));
    assert.deepEqual(await readFile(join(dir, "there", "pack.sh")), pack);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
