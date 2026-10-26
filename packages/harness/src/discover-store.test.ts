import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  listSavedSearches,
  readSavedSearch,
  removeSavedSearch,
  saveSavedSearch,
  updateSavedSearch,
} from "./discover-store.js";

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
