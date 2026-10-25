import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCoauthorship } from "./networks.js";
import { networkFixture } from "./networks.test.js";
import { exportVOSviewerJSON, exportVOSviewerText } from "./vosviewer.js";

test("VOSviewer JSON round-trips counts, weights, clusters and coordinates with metadata", () => {
  const original = buildCoauthorship(networkFixture(), {
    counting: "fractional",
    minOccurrences: 1,
    minLinkStrength: 0.5,
  });
  const view = {
    ...original,
    items: original.items.map((i) => ({ ...i, cluster: 2, x: 0, y: -1 })),
  };
  const result = JSON.parse(exportVOSviewerJSON(view));
  assert.deepEqual(Object.keys(result).sort(), ["config", "network"]);
  assert.equal(result.network.items.length, 3);
  assert.equal(result.network.links.length, 3);
  assert.deepEqual(result.network.items[0], {
    id: 1,
    label: "Person 1",
    weights: { Occurrences: 1 },
    cluster: 2,
    x: 0,
    y: -1,
  });
  assert.deepEqual(result.network.links, [
    { source_id: 1, target_id: 2, strength: 0.5 },
    { source_id: 1, target_id: 3, strength: 0.5 },
    { source_id: 2, target_id: 3, strength: 0.5 },
  ]);
  assert.equal(result.config.description, view.description);
  assert.match(
    result.config.description,
    /fractional.*minOccurrences=1.*minLinkStrength=0.5.*denominator=4/,
  );
});
test("VOSviewer map columns and headerless network rows use the same numeric ids and safe quoted labels", () => {
  const original = buildCoauthorship(networkFixture());
  const view = {
    ...original,
    items: original.items.map((i, n) => ({
      ...i,
      label: n === 0 ? 'A\t"quoted"\nlabel' : i.label,
    })),
  };
  const text = exportVOSviewerText(view);
  assert.equal(text.map.split("\n")[0], "id\tlabel\tweight<Occurrences>");
  assert.equal(text.map.split("\n")[1], '1\t"A ""quoted"" label"\t1');
  assert.equal(text.network, "1\t2\t1\n1\t3\t1\n2\t3\t1\n");
  assert.equal(text.description, view.description);
  const positioned = exportVOSviewerText({
    ...original,
    items: original.items.map((i) => ({ ...i, cluster: 1, x: 0, y: 2 })),
  });
  assert.equal(positioned.map.split("\n")[0], "id\tlabel\tweight<Occurrences>\tcluster\tx\ty");
});
