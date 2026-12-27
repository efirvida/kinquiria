import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { endTree, OWN_GROUP } from "./process-tree.js";

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("a program is ended with those it started, and ending it again is nothing", async () => {
  const waits = "setTimeout(() => {}, 60000)";
  const child = spawn(
    process.execPath,
    [
      "-e",
      `const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(waits)}], { stdio: "ignore" }); console.log(c.pid); ${waits}`,
    ],
    { ...OWN_GROUP, stdio: ["ignore", "pipe", "inherit"] },
  );
  const [said] = (await once(child.stdout, "data")) as [Buffer];
  const inner = Number(said.toString());
  assert.ok(alive(inner));
  endTree(child.pid);
  await once(child, "exit");
  for (let tries = 0; alive(inner) && tries < 100; tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(alive(inner), false);
  endTree(child.pid);
  endTree(undefined);
});
