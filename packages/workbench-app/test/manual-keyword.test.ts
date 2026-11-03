import assert from "node:assert/strict";
import { test } from "node:test";
import {
  keywordGroupList,
  keywordOptions,
  labelOf,
} from "../src/renderer/views/library/keyword-group-list.ts";
import { buildKeywordIndex } from "../src/renderer/views/library/keywords.ts";
import {
  checkKeyword,
  checkLine,
  createKeyword,
} from "../src/renderer/views/library/manual-keyword.ts";
import type { SourceRow } from "../src/renderer/views/library/types.ts";

const counts = { extracted: 0, inferred: 0, manual: 0 };
const fakeBridge = (answers: Record<string, unknown>) => {
  const calls: [string, unknown][] = [];
  const request = (async (method: string, params: unknown) => {
    calls.push([method, params]);
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    return answer;
  }) as never;
  return { calls, request };
};

test("the check is read-only and carries the library scope only when one is selected", async () => {
  const { calls, request } = fakeBridge({
    "keywords.manual.check": { normalForm: "x", available: true },
  });
  await checkKeyword(request, "mesh", null);
  await checkKeyword(request, "mesh", "thesis");
  assert.deepEqual(calls, [
    ["keywords.manual.check", { label: "mesh" }],
    ["keywords.manual.check", { label: "mesh", libraryId: "thesis" }],
  ]);
});

test("the line says free, taken by a keyword, or taken by a preferred term, in the labels the server returns", () => {
  assert.equal(checkLine(undefined, "x"), undefined);
  assert.deepEqual(checkLine({ normalForm: "meshe", available: true }, "meshes"), {
    tone: "ok",
    text: "Not in the vocabulary yet.",
  });
  const keyword = {
    normalForm: "meshe",
    reason: "keyword" as const,
    documentCount: 4,
    label: "meshes",
    ...counts,
    preferredTerm: { id: "C-1", label: "Mesh" },
  };
  assert.deepEqual(
    checkLine({ normalForm: "meshe", available: false, existing: keyword }, "Meshes"),
    { tone: "error", text: "Already exists: meshes · 4 documents, a variant of Mesh." },
  );
  const term = {
    normalForm: "fem",
    reason: "preferred-term" as const,
    documentCount: 9,
    ...counts,
    preferredTerm: { id: "C-2", label: "FEM" },
  };
  assert.deepEqual(checkLine({ normalForm: "fem", available: false, existing: term }, "fem"), {
    tone: "error",
    text: "Already a preferred term: FEM.",
  });
});

test("a taken name is a plain error from create, and nothing is invented about it", async () => {
  const { request } = fakeBridge({
    "keywords.manual.create": Object.assign(new Error('"meshe" already exists'), {
      code: "duplicate_keyword",
    }),
  });
  await assert.rejects(createKeyword(request, "meshes", null), /already exists/);
});

test("create sends the label and the scope", async () => {
  const { calls, request } = fakeBridge({ "keywords.manual.create": { keyword: { id: "K-1" } } });
  await createKeyword(request, "scarf repair", "thesis");
  assert.deepEqual(calls, [
    ["keywords.manual.create", { label: "scarf repair", libraryId: "thesis" }],
  ]);
});

test("keywords are shown by a label, never by the stemmed normal form", () => {
  const rows = [
    { qualifiedRef: "l:1", keywords: ["Meshes"] },
    { qualifiedRef: "l:2", keywords: ["meshes", "Meshes"] },
  ] as SourceRow[];
  const index = buildKeywordIndex(rows);
  assert.equal(index.groups[0]!.normalForm, "meshe");
  const provenance = new Map([
    [
      "scarf repair",
      {
        normalForm: "scarf repair",
        documentCount: 0,
        extracted: 0,
        inferred: 0,
        manual: 0,
        written: true,
        forms: [{ label: "Scarf repair" }],
        assertions: [],
      },
    ],
  ]);
  const list = keywordGroupList(index.groups, [], { provenance: provenance as never });
  assert.deepEqual(list.map((row) => row.label).sort(), ["Meshes", "Scarf repair"]);
  assert.equal(labelOf("meshe", index.groups[0], undefined), "Meshes");
  assert.equal(
    keywordOptions(index.groups, [], provenance as never).find((o) => o.form === "meshe")!.label,
    "Meshes",
  );
});
