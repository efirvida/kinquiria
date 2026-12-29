import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { TELL } from "./run-lines.js";

it("a run that ends while it is looked at ended, and is not lost", {
  skip: process.platform !== "linux",
}, (t) => {
  const keep = mkdtempSync(join(tmpdir(), "kq-run-"));
  t.after(() => rmSync(keep, { recursive: true, force: true }));
  const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  writeFileSync(join(keep, "process"), `1 77 ${boot} ${hostname()} 0\n`);
  const how = (born: string) =>
    spawnSync("sh", ["-c", `${TELL}\nborn() { ${born}; }\nline a "$0"`, keep], {
      encoding: "utf8",
    }).stdout.split(" ")[2];
  assert.equal(how("echo 77"), "alive");
  assert.equal(how("true"), "gone");
  assert.equal(how(`echo "0 3" > "$0/ended"`), "ended");
});
