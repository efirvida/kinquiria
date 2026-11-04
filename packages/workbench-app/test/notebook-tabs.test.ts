import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readTabs, restorable } from "../src/renderer/views/notebook/tabs.ts";

describe("the notebook tabs kept across a reload", () => {
  it("reads what was saved and ignores anything else", () => {
    assert.deepEqual(readTabs('{"tabs":["a.ipynb","b.ipynb"],"active":"b.ipynb"}'), {
      tabs: ["a.ipynb", "b.ipynb"],
      active: "b.ipynb",
    });
    assert.deepEqual(readTabs(null), { tabs: [] });
    assert.deepEqual(readTabs("not json"), { tabs: [] });
    assert.deepEqual(readTabs('{"tabs":[1,"a.ipynb"],"active":3}'), { tabs: ["a.ipynb"] });
  });

  it("gives back only the notebooks that still exist, the shown one last", () => {
    const saved = { tabs: ["a.ipynb", "gone.ipynb", "b.ipynb", "a.ipynb"], active: "a.ipynb" };
    assert.deepEqual(restorable(saved, ["a.ipynb", "b.ipynb", "c.ipynb"]), ["b.ipynb", "a.ipynb"]);
  });

  it("gives back nothing when nothing was saved", () => {
    assert.deepEqual(restorable({ tabs: [] }, ["a.ipynb"]), []);
  });
});
