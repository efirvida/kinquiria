import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  listRuns,
  listSavedSearches,
  readRun,
  readSavedSearch,
  recordRun,
  removeSavedSearch,
  saveSavedSearch,
  updateSavedSearch,
} from "./discover-store.js";

test("runs retain optional session labels and reject invalid labels before allocating ids", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-session-"));
  try {
    const input = { ts: "2026-10-25T12:00:00.000Z", origin: "agent" as const, queries: [] };
    const unlinked = recordRun(workspace, input);
    assert.equal("sessionId" in unlinked, false);
    for (const sessionId of ["", "s", "S1", "s1/../../other", "s1\n", 1, null]) {
      assert.throws(() => recordRun(workspace, { ...input, sessionId } as never), {
        message: "sessionId must match /^s\\d+$/",
      });
      assert.deepEqual(listRuns(workspace), [unlinked]);
    }
    const linked = recordRun(workspace, { ...input, sessionId: "s0123" });
    assert.equal(linked.id, "D-0002");
    assert.equal(readRun(workspace, linked.id)?.sessionId, "s0123");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("saved searches persist options, rerun counts, removal and monotonic ids", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-saved-"));
  try {
    const input = {
      name: "Papers",
      query: "paper",
      providers: ["openalex"],
      yearFrom: 2020,
      yearTo: 2024,
      ts: "2026-10-25T12:00:00.000Z",
    };
    assert.deepEqual(listSavedSearches(workspace), []);
    const saved = saveSavedSearch(workspace, input);
    assert.deepEqual(saved, { id: "S-0001", ...input });
    assert.deepEqual(readSavedSearch(workspace, saved.id), saved);
    const updated = updateSavedSearch(workspace, saved.id, {
      lastRunId: "D-0001",
      count: 3,
      newCount: 2,
    });
    assert.deepEqual(updated, { ...saved, lastRunId: "D-0001", count: 3, newCount: 2 });
    assert.deepEqual(listSavedSearches(workspace), [updated]);
    assert.equal(readSavedSearch(workspace, "../../escape"), undefined);
    assert.equal(
      updateSavedSearch(workspace, "S-9999", { lastRunId: "D-0001", count: 0, newCount: 0 }),
      undefined,
    );
    assert.equal(removeSavedSearch(workspace, saved.id), true);
    assert.equal(readSavedSearch(workspace, saved.id), undefined);
    assert.deepEqual(listSavedSearches(workspace), []);
    assert.equal(removeSavedSearch(workspace, saved.id), false);
    assert.equal(saveSavedSearch(workspace, input).id, "S-0002");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
