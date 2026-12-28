import assert from "node:assert/strict";
import { it } from "node:test";
import { createLanguageSession } from "./language-session.js";

it("answers why when the system refuses the program before there is a process, and does not try for ever", async () => {
  let launched = 0;
  const session = createLanguageSession({
    id: "x",
    label: "Lean",
    languageId: "lean",
    launch: async () => {
      launched += 1;
      // `spawn` throws at once, as macOS and Windows do for a file that is no program of theirs.
      return { command: "no\0program", args: [], env: {}, cwd: "." };
    },
    capabilities: {},
    busy: () => false,
    maxOpen: 1,
    idleMs: 1000,
    maxRestarts: 1,
    startTimeoutMs: 1000,
  });
  const why = { state: "unavailable", reason: "Lean could not start." };
  assert.deepEqual(await session.ensure(), why);
  assert.deepEqual(await session.ensure(), why);
  assert.match(JSON.stringify(await session.ensure()), /2 times in a row/);
  assert.equal(launched, 2);
});
