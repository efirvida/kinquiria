import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildKeywordIndex,
  collectKeywordSources,
} from "../src/renderer/views/library/keyword-index.ts";

type KeywordRow = Parameters<typeof buildKeywordIndex>[0][number];
type Bridge = Parameters<typeof collectKeywordSources>[0];
/** The fake transports implement only the two methods the loader calls. */
const asBridge = (fake: object) => fake as unknown as Bridge;

const row = (qualifiedRef: string, keywords: string[], title = "Shared title") =>
  ({
    qualifiedRef,
    libraryId: qualifiedRef.split(":")[0],
    title,
    keywords,
  }) as unknown as KeywordRow;

test("Keyword index groups only by deterministic normal form and counts distinct source records", () => {
  const index = buildKeywordIndex([
    row("thesis:S-1", ["Cohesive-zone models", "cohesive zone model", "FEM", "CZM", ""]),
    row("thesis:S-2", ["cohesive zone model", "fem"]),
    row("lab:S-1", ["FEM", "CZM"]),
    row("lab:S-2", [], "Shared title"),
  ]);

  assert.equal(index.sourceCount, 4);
  assert.equal(index.labelCount, 5);
  assert.equal(index.withoutKeywords, 1);
  assert.deepEqual(
    index.groups.map(({ normalForm, sourceCount }) => [normalForm, sourceCount]),
    [
      ["fem", 3],
      ["cohesive zone model", 2],
      ["czm", 2],
    ],
  );
  assert.deepEqual(
    index.groups.find((group) => group.normalForm === "cohesive zone model")?.labels,
    [
      { label: "Cohesive-zone models", sourceCount: 1 },
      { label: "cohesive zone model", sourceCount: 2 },
    ],
  );
});

test("Keyword source loading pages the selected scope and refuses mixed snapshots", async () => {
  let listener: ((event: unknown) => void) | undefined;
  const calls: object[] = [];
  const rows = Array.from({ length: 501 }, (_, index) =>
    row(`thesis:S-${index + 1}`, index === 2 ? [] : ["FEM"]),
  );
  const bridge = {
    subscribe(fn: (event: unknown) => void) {
      listener = fn;
      return () => {
        listener = undefined;
      };
    },
    async request(method: string, params: object) {
      assert.equal(method, "library.sources");
      calls.push(params);
      const { offset = 0, limit = 500 } = params as { offset?: number; limit?: number };
      return { total: rows.length, rows: rows.slice(offset, offset + limit) };
    },
  };
  const loaded = await collectKeywordSources(
    asBridge(bridge),
    { libraryId: "thesis" },
    ["thesis", "lab"],
    new AbortController().signal,
  );
  assert.deepEqual(loaded, rows);
  assert.deepEqual(calls, [
    { libraryId: "thesis", includeKeywords: true, offset: 0, limit: 500 },
    { libraryId: "thesis", includeKeywords: true, offset: 500, limit: 500 },
  ]);

  calls.length = 0;
  const changed = {
    ...bridge,
    async request(method: string, params: object) {
      const page = await bridge.request(method, params);
      listener?.({ event: "library.changed", data: { libraryId: "thesis" } });
      return page;
    },
  };
  await assert.rejects(
    collectKeywordSources(
      asBridge(changed),
      { libraryId: "thesis" },
      ["thesis", "lab"],
      new AbortController().signal,
    ),
    /changed while loading/,
  );
});

test("Keyword source loading refuses pages missing the requested labels", async () => {
  const bridge = {
    subscribe() {
      return () => {};
    },
    async request() {
      return {
        total: 1,
        rows: [{ qualifiedRef: "thesis:S-1", libraryId: "thesis", title: "Missing labels" }],
      };
    },
  };
  await assert.rejects(
    collectKeywordSources(asBridge(bridge), {}, ["thesis"], new AbortController().signal),
    /requested keyword labels/,
  );
});
