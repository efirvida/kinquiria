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
        ofSession: false,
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

test("the person writes a reminder, sees what took the place of what, and how a reminder was", async () => {
  const memory = fakeEngram([
    { title: "Mesh is fine", type: "decision" },
    { title: "Mesh is coarse", type: "decision" },
    { title: "Chose a mesh", type: "conversation" },
    { title: "Units", content: "MPa", before: { content: "ksi", at: "2026-10-20 08:00:00" } },
  ]);
  memory.relations.push({ relation: "supersedes", source_id: "obs-1", target_id: "obs-2" });
  await withHarness(
    async ({ call, raw }) => {
      const { id } = await call("agent.memory.add", { title: " Always SI units ", text: "" });
      const list = await call("agent.memory.list", {});
      assert.ok(list.available === "yes");
      assert.deepEqual(
        list.memories.map((one) => [one.title, one.byYou, one.ofSession, one.replacedBy]),
        [
          ["Always SI units", true, false, undefined],
          ["Mesh is fine", false, false, undefined],
          ["Mesh is coarse", false, false, "Mesh is fine"],
          ["Chose a mesh", false, true, undefined],
          ["Units", false, false, undefined],
        ],
      );
      assert.equal(list.memories[0]?.id, id);
      assert.equal(list.memories[0]?.text, "Always SI units");
      assert.deepEqual(await call("agent.memory.versions", { id: 4 }), {
        versions: [{ title: "Units", text: "ksi", until: "2026-10-20T08:00:00Z" }],
      });
      assert.deepEqual(await call("agent.memory.versions", { id: 1 }), { versions: [] });
      const long = { title: "x".repeat(121), text: "" };
      assert.equal(errorOf(await raw("agent.memory.add", long)).code, "invalid_params");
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
