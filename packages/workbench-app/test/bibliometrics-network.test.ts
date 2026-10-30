import assert from "node:assert/strict";
import { test } from "node:test";

const helpers = () => import("../src/renderer/views/library/bibliometrics-network.ts");
const items = ["a", "b", "c", "isolated"].map((id) => ({ id, label: id, weight: 1 }));
const links = [
  { source: "a", target: "b", weight: 1 },
  { source: "b", target: "c", weight: 2 },
];

test("No relationships means no plotted points; isolated retained data remains unchanged", async () => {
  const { relationLayout } = await helpers();
  const before = JSON.stringify(items);
  assert.equal(relationLayout(items, []).size, 0);
  assert.equal(JSON.stringify(items), before);
});
test("Connection layout is deterministic, topology-based, bounded and excludes isolates", async () => {
  const { relationLayout } = await helpers();
  const before = JSON.stringify({ items, links });
  const positions = relationLayout(items, links);
  assert.deepEqual([...positions], [...relationLayout([...items].reverse(), [...links].reverse())]);
  assert.deepEqual([...positions.keys()].sort(), ["a", "b", "c"]);
  assert.notDeepEqual(
    [...positions],
    [
      ...relationLayout(items, [
        { source: "a", target: "c", weight: 1 },
        { source: "a", target: "b", weight: 1 },
      ]),
    ],
  );
  for (const p of positions.values()) {
    assert.ok(Number.isFinite(p.x) && p.x >= 35 && p.x <= 565);
    assert.ok(Number.isFinite(p.y) && p.y >= 35 && p.y <= 295);
  }
  assert.equal(JSON.stringify({ items, links }), before);
});
