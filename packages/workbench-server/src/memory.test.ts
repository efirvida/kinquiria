import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fakeEngram } from "./fake-engram.js";
import { errorOf, withHarness } from "./test-support.js";

test("the person reads, corrects, deletes and makes notes of what the agent remembers", async () => {
  const memory = fakeEngram([
    { title: "Units", content: "Prefers MPa and cycles", updated: "2026-10-24 08:07:02" },
    { title: "Batch B2 was cured at 60 °C" },
  ]);
  await withHarness(
    async ({ call, fixture }) => {
      const list = await call("agent.memory.list", {});
      assert.ok(list.available === "yes");
      assert.deepEqual(list.memories[0], {
        id: 1,
        title: "Units",
        text: "Prefers MPa and cycles",
        updatedAt: "2026-10-24T08:07:02Z",
        byYou: false,
      });

      const { path } = await call("agent.memory.note", { id: 1 });
      const note = readFileSync(join(fixture.projectDir, path), "utf8");
      assert.match(note, /Prefers MPa and cycles/);
      // Whose words they are is said: the agent's, though the person asked for the note.
      assert.match(note, /agent:harness/);

      memory.observations[0] = { ...memory.observations[0], topic_key: "preference/units" };
      await call("agent.memory.edit", { id: 1, title: "Units", text: "Prefers ksi" });
      const [edited] = memory.observations;
      assert.equal(edited?.content, "Prefers ksi");
      // It is the person's now, and off the topic an agent would write over.
      assert.deepEqual([edited?.type, edited?.topic_key], ["person", ""]);
      const after = await call("agent.memory.list", {});
      assert.equal(after.available === "yes" && after.memories[0]?.byYou, true);

      assert.deepEqual(await call("agent.memory.delete", { ids: [1, 2] }), { deleted: 2 });
      assert.deepEqual(memory.observations, []);
    },
    { memory },
  );
});

test("without its program there is no memory, and that is said apart from one that does not answer", async () => {
  const memory = fakeEngram([{ title: "Units", updated: "2026-12-29 13:06:14.688844539" }]);
  await withHarness(
    async ({ call }) => {
      const list = await call("agent.memory.list", {});
      // A memory that was changed says its time with nine decimals.
      assert.ok(list.available === "yes");
      assert.equal(list.memories[0]?.updatedAt, "2026-12-29T13:06:14.688Z");
      memory.missing = true;
      assert.deepEqual(await call("agent.memory.list", {}), {
        available: "no",
        reason: "missing",
      });
    },
    { memory },
  );
});

test("a memory that does not answer is said, never shown empty, and nothing is claimed to be deleted", async () => {
  const memory = fakeEngram([{ title: "Units" }]);
  memory.running = false;
  await withHarness(
    async ({ call, raw }) => {
      assert.deepEqual(await call("agent.memory.list", {}), {
        available: "no",
        reason: "not_running",
      });
      assert.equal(errorOf(await raw("agent.memory.delete", { ids: [1] })).code, "not_available");
      assert.equal(memory.observations.length, 1);
    },
    { memory },
  );
});
