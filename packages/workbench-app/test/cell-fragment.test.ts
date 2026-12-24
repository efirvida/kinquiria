import assert from "node:assert/strict";
import { it } from "node:test";
import { cellFragment } from "../src/renderer/viewers/csv/fragment.ts";

it("says the cells by their place in the file, the header being row 1", () => {
  assert.equal(cellFragment([0], [0]), "cell=2,1");
  assert.equal(cellFragment([2, 3, 4], [1, 2]), "cell=4,2-6,3");
  // Ordered on screen, the rows chosen are apart in the file.
  assert.equal(cellFragment([9, 1, 2], [0]), "cell=3,1-4,1;11,1");
});
