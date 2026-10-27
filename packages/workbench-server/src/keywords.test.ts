import assert from "node:assert/strict";
import { test } from "node:test";
import { withHarness } from "./test-support.js";

test("project keywords list, add, recognise and persist person attribution offline", () =>
  withHarness(async ({ call, raw, events }) => {
    assert.deepEqual(await call("keywords.project.list", {}), { keywords: [] });
    const added = await call("keywords.project.add", {
      labels: [{ label: " Fatigue ", libraryId: "thesis", sourceId: "S-0001" }, { label: "C++" }],
    });
    assert.equal(added.added, 2);
    assert.equal(added.existing, 0);
    assert.equal(added.keywords[0]?.addedBy, "person");
    assert.equal(added.keywords[0]?.key, "fatigue");
    assert.equal(added.keywords[0]?.label, "Fatigue");
    assert.deepEqual(
      await call("keywords.recognise", { labels: ["FATIGUE", "C++", "C", "unknown"] }),
      {
        recognised: [
          { label: "FATIGUE", by: "project" },
          { label: "C++", by: "project" },
        ],
      },
    );
    const repeated = await call("keywords.project.add", {
      labels: [{ label: "fatigue", workKey: "doi:example" }],
    });
    assert.equal(repeated.added, 0);
    assert.equal(repeated.existing, 1);
    assert.deepEqual(await call("keywords.project.list", {}), { keywords: repeated.keywords });
    assert.ok(events.some((e) => e.event === "keywords.changed"));
    for (const labels of [
      [],
      Array.from({ length: 101 }, () => ({ label: "a" })),
      [{ label: "valid" }, { label: " " }],
      [{ label: "x".repeat(121) }],
    ]) {
      const before = await call("keywords.project.list", {});
      const count = events.length;
      const response = await raw("keywords.project.add", { labels });
      assert.equal(response.ok, false);
      if (!response.ok) assert.equal(response.error.code, "invalid_params");
      assert.deepEqual(await call("keywords.project.list", {}), before);
      assert.equal(events.length, count);
    }
    for (const labels of [[], Array(201).fill("fatigue")]) {
      const response = await raw("keywords.recognise", { labels });
      assert.equal(response.ok, false);
    }
  }));
