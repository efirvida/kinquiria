import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { it } from "node:test";
import { guardMemory } from "./memory-guard.js";

const MB = 1024 ** 2;
const skip = process.platform === "linux" ? false : "only Linux says what is of a process alone";
/** A process whose child takes `mb` and says so. */
const parent = (mb: number) =>
  spawn(
    process.execPath,
    [
      "-e",
      `const c = require("node:child_process").spawn(process.execPath, ["-e", "const held = Buffer.alloc(${mb} * 1048576, 1); setInterval(() => held.length, 1000)"]);
       c.once("exit", (code, signal) => { console.log(signal); process.exit(0); }); setTimeout(() => { console.log("lives"); c.kill(); }, 2500);`,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );

async function told(mb: number): Promise<{ said: string; over: number }> {
  let over = 0;
  const child = parent(mb);
  const stop = guardMemory(child.pid, { most: 250 * MB, over: () => over++ });
  let said = "";
  child.stdout.on("data", (chunk) => {
    said += chunk;
  });
  await once(child, "close");
  stop();
  return { said: said.split("\n")[0] as string, over };
}

it("ends the child that takes too much, and leaves its parent to say so", { skip }, async () => {
  assert.deepEqual(await told(400), { said: "SIGKILL", over: 1 });
});
it("leaves alone what is under the limit", { skip }, async () => {
  assert.deepEqual(await told(50), { said: "lives", over: 0 });
});
