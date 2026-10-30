import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { VocabularyConcept } from "./vocabulary.js";
import {
  approveVersion,
  assignFromConcepts,
  confirmAssignment,
  currentVersion,
  diffVersions,
  overrideAssignment,
  proposeVersion,
  readTaxonomy,
  recordAssignments,
  saveTheme,
  summarise,
  type ThemeSnapshot,
  themeHistory,
} from "./vocabulary-taxonomy.js";

const ts = "2026-01-01T00:00:00Z";
const later = "2026-02-01T00:00:00Z";
const by = "human:ada";
function fixture(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), "taxonomy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const theme = (id: string, extra: Partial<ThemeSnapshot> = {}): ThemeSnapshot => ({
  id,
  label: id,
  definition: `Definition of ${id}`,
  includes: [],
  excludes: [],
  ...extra,
});
async function firstVersion(
  root: string,
  themes: readonly ThemeSnapshot[] = [
    theme("fatigue"),
    theme("loading"),
    theme("loading.va", {
      parentId: "loading",
      includes: ["variable amplitude"],
      excludes: ["constant amplitude"],
    }),
  ],
) {
  const { version } = await proposeVersion(root, { themes, proposedBy: by, ts });
  await approveVersion(root, { version, approvedBy: by, ts });
  return version;
}

test("a version is a full snapshot in a plain file; only a person approves it", async (t) => {
  const root = fixture(t);
  assert.equal(currentVersion(root), undefined);
  const { version } = await proposeVersion(root, {
    themes: [theme("a")],
    proposedBy: "procedure:x",
    ts,
  });
  assert.equal(version, 1);
  assert.equal(currentVersion(root), undefined);
  await assert.rejects(approveVersion(root, { version, approvedBy: " ", ts }), /approvedBy/);
  await approveVersion(root, { version, approvedBy: by, note: "First cut", ts });
  const current = currentVersion(root);
  assert.equal(current?.version, 1);
  assert.equal(current?.approvedBy, by);
  assert.equal(current?.note, "First cut");
  assert.match(
    readFileSync(join(root, "vocabulary/taxonomy.jsonl"), "utf8"),
    /taxonomy\.version\.approved/,
  );
  await assert.rejects(approveVersion(root, { version, approvedBy: by, ts }), /already approved/);
  await assert.rejects(approveVersion(root, { version: 9, approvedBy: by, ts }), /does not exist/);
});

test("reserved routes are in every version and cannot be defined, renamed or removed", async (t) => {
  const root = fixture(t);
  await firstVersion(root);
  const reserved = currentVersion(root)
    ?.themes.filter((th) => th.reserved)
    .map((th) => th.id);
  assert.deepEqual(reserved, ["none", "other", "unclear"]);
  await assert.rejects(
    proposeVersion(root, { themes: [theme("other")], proposedBy: by, ts }),
    /reserved/,
  );
  await assert.rejects(
    saveTheme(root, { theme: theme("a", { parentId: "none" }), approvedBy: by, ts }),
    /unknown parent|reserved/,
  );
  await assert.rejects(
    saveTheme(root, { theme: { ...theme("unclear") }, approvedBy: by, ts }),
    /reserved/,
  );
});

test("a theme tree is validated: unique lowercase ids, known parents, no cycles", async (t) => {
  const root = fixture(t);
  const bad = (themes: ThemeSnapshot[], message: RegExp) =>
    assert.rejects(proposeVersion(root, { themes, proposedBy: by, ts }), message);
  await bad([theme("A b")], /theme id/);
  await bad([theme("a"), theme("a")], /duplicate/);
  await bad([theme("a", { parentId: "zzz" })], /unknown parent/);
  await bad([theme("a", { parentId: "b" }), theme("b", { parentId: "a" })], /cycle/);
  await bad([theme("a", { label: " " })], /label/);
  await assert.rejects(
    proposeVersion(root, { themes: [theme("a")], proposedBy: " ", ts }),
    /proposedBy/,
  );
});

test("editing a theme creates a new version and never edits an old one", async (t) => {
  const root = fixture(t);
  await firstVersion(root);
  const before = readFileSync(join(root, "vocabulary/taxonomy.jsonl"), "utf8");
  const next = await saveTheme(root, {
    theme: theme("loading.va", {
      parentId: "loading",
      includes: ["variable amplitude", "spectrum"],
      excludes: ["constant amplitude"],
    }),
    note: "Includes spectrum",
    approvedBy: by,
    ts: later,
  });
  assert.equal(next.version, 2);
  assert.equal(currentVersion(root)?.version, 2);
  assert.ok(readFileSync(join(root, "vocabulary/taxonomy.jsonl"), "utf8").startsWith(before));
  const state = readTaxonomy(root);
  const v1 = state.versions.find((v) => v.version === 1);
  assert.deepEqual(v1?.themes.find((th) => th.id === "loading.va")?.includes, [
    "variable amplitude",
  ]);
  const created = await saveTheme(root, { theme: theme("env"), approvedBy: by, ts: later });
  assert.equal(created.version, 3);
  assert.equal(
    currentVersion(root)?.themes.some((th) => th.id === "env"),
    true,
  );
});

test("the diff between two versions lists added, removed, renamed, moved and redefined themes", async (t) => {
  const root = fixture(t);
  await firstVersion(root);
  const { version } = await proposeVersion(root, {
    themes: [
      theme("fatigue", { label: "Fatigue models" }),
      theme("loading.va", { parentId: "fatigue" }),
      theme("czm"),
    ],
    proposedBy: by,
    ts: later,
  });
  await approveVersion(root, { version, approvedBy: by, ts: later });
  const diff = diffVersions(readTaxonomy(root), 1, 2);
  assert.deepEqual(diff.added, ["czm"]);
  assert.deepEqual(diff.removed, ["loading"]);
  assert.deepEqual(
    diff.renamed.map((r) => [r.id, r.from, r.to]),
    [["fatigue", "fatigue", "Fatigue models"]],
  );
  assert.deepEqual(
    diff.moved.map((m) => [m.id, m.from, m.to]),
    [["loading.va", "loading", "fatigue"]],
  );
  assert.deepEqual(diff.changed, ["loading.va"]);
});

test("a theme's history says what each version did to it and who approved it", async (t) => {
  const root = fixture(t);
  await firstVersion(root);
  await saveTheme(root, {
    theme: theme("loading.va", {
      parentId: "loading",
      includes: ["variable amplitude"],
      excludes: ["constant amplitude", "thermal"],
    }),
    approvedBy: "human:bob",
    ts: later,
  });
  const history = themeHistory(readTaxonomy(root), "loading.va");
  assert.deepEqual(
    history.map((h) => [h.version, h.what, h.approvedBy]),
    [
      [2, "Excludes changed", "human:bob"],
      [1, "Created", by],
    ],
  );
});

test("the assigner proposes a theme when an include matches and no exclude does, and never confirms", async (t) => {
  const root = fixture(t);
  const version = await firstVersion(root);
  const state = readTaxonomy(root);
  const v = state.versions.find((x) => x.version === version);
  assert.ok(v);
  const concepts: VocabularyConcept[] = [
    {
      id: "C-0001",
      preferredLabel: "VA",
      forms: ["spectrum loading", "variable amplitude"],
      createdBy: by,
      createdTs: ts,
      history: [],
    },
  ];
  const made = assignFromConcepts(
    [
      { ref: "thesis#S-1", forms: ["variable amplitude", "adhesive"] },
      { ref: "thesis#S-2", forms: ["spectrum loading"] },
      { ref: "thesis#S-3", forms: ["variable amplitude", "constant amplitude"] },
      { ref: "thesis#S-4", forms: ["unrelated"] },
    ],
    v,
    concepts,
  );
  assert.deepEqual(
    made.map((m) => [m.ref, m.themeId]),
    [
      ["thesis#S-1", "loading.va"],
      ["thesis#S-2", "loading.va"],
    ],
  );
  assert.equal(
    made.every((m) => m.origin === "rule"),
    true,
  );
  const byId = assignFromConcepts(
    [{ ref: "r", forms: ["spectrum loading"] }],
    {
      ...v,
      themes: v.themes.map((th) =>
        th.id === "loading.va" ? { ...th, includes: ["C-0001"], excludes: [] } : th,
      ),
    },
    concepts,
  );
  assert.deepEqual(
    byId.map((m) => m.themeId),
    ["loading.va"],
  );
  await recordAssignments(root, { assignments: made, version, by: "procedure:rules", ts });
  assert.equal(
    readTaxonomy(root).assignments.every((a) => a.state === "proposed"),
    true,
  );
});

test("running again proposes nothing twice, and a person's decision is never undone by a rule", async (t) => {
  const root = fixture(t);
  const version = await firstVersion(root);
  const rule = { ref: "r1", themeId: "loading.va", origin: "rule" as const };
  assert.equal(
    (await recordAssignments(root, { assignments: [rule], version, by: "procedure:rules", ts }))
      .recorded,
    1,
  );
  assert.equal(
    (await recordAssignments(root, { assignments: [rule], version, by: "procedure:rules", ts }))
      .recorded,
    0,
  );
  await assert.rejects(
    confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: " ", ts }),
    /approvedBy/,
  );
  await confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  assert.equal(
    (await recordAssignments(root, { assignments: [rule], version, by: "procedure:rules", ts }))
      .recorded,
    0,
  );
  assert.equal(readTaxonomy(root).assignments[0]?.state, "confirmed");
  await assert.rejects(
    confirmAssignment(root, { ref: "r1", themeId: "nope", approvedBy: by, ts }),
    /does not exist/,
  );
  await confirmAssignment(root, { ref: "r1", themeId: "other", approvedBy: by, ts });
});

test("overriding with fromThemeId is a move: the confirmation in the theme it leaves is retracted", async (t) => {
  const root = fixture(t);
  const version = await firstVersion(root);
  await confirmAssignment(root, { ref: "r1", themeId: "fatigue", approvedBy: by, ts });
  await confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  await overrideAssignment(root, {
    ref: "r1",
    themeId: "unclear",
    fromThemeId: "fatigue",
    approvedBy: "Someone Else",
    ts: "2026-10-29T00:00:00Z",
  });
  const states = Object.fromEntries(
    readTaxonomy(root).assignments.map((a) => [a.themeId, a.state]),
  );
  // Fatigue is retracted, attributed to the person; a move out of one theme leaves the others alone.
  assert.deepEqual(states, {
    fatigue: "overridden",
    "loading.va": "confirmed",
    unclear: "confirmed",
  });
  const left = readTaxonomy(root).assignments.find((a) => a.themeId === "fatigue");
  assert.equal(left?.by, "Someone Else");
  assert.equal(summarise(readTaxonomy(root), ["r1"]).perTheme.fatigue?.confirmed, 0);
  // Without fromThemeId nothing is retracted.
  await confirmAssignment(root, { ref: "r2", themeId: "fatigue", approvedBy: by, ts });
  await overrideAssignment(root, { ref: "r2", themeId: "loading.va", approvedBy: by, ts });
  assert.equal(
    readTaxonomy(root).assignments.find((a) => a.ref === "r2" && a.themeId === "fatigue")?.state,
    "confirmed",
  );
  await assert.rejects(
    overrideAssignment(root, {
      ref: "r1",
      themeId: "unclear",
      fromThemeId: "nope",
      approvedBy: by,
      ts,
    }),
    /does not exist/,
  );
  void version;
});

test("overriding puts the source where the person says and sets the proposals for other themes aside", async (t) => {
  const root = fixture(t);
  const version = await firstVersion(root);
  await recordAssignments(root, {
    assignments: [
      { ref: "r1", themeId: "fatigue", origin: "rule" },
      { ref: "r1", themeId: "loading.va", origin: "rule" },
    ],
    version,
    by: "procedure:rules",
    ts,
  });
  await overrideAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  const states = Object.fromEntries(
    readTaxonomy(root).assignments.map((a) => [a.themeId, a.state]),
  );
  assert.deepEqual(states, { fatigue: "overridden", "loading.va": "confirmed" });
  // The rule does not bring the set-aside proposal back.
  assert.equal(
    (
      await recordAssignments(root, {
        assignments: [{ ref: "r1", themeId: "fatigue", origin: "rule" }],
        version,
        by: "procedure:rules",
        ts,
      })
    ).recorded,
    0,
  );
});

test("a new version makes older assignments unstable until a person confirms them again", async (t) => {
  const root = fixture(t);
  const v1 = await firstVersion(root);
  await recordAssignments(root, {
    assignments: [
      { ref: "r1", themeId: "loading.va", origin: "rule" },
      { ref: "r2", themeId: "loading.va", origin: "rule" },
      { ref: "r3", themeId: "fatigue", origin: "rule" },
    ],
    version: v1,
    by: "procedure:rules",
    ts,
  });
  await confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  let summary = summarise(readTaxonomy(root), ["r1", "r2", "r3", "r4"]);
  assert.equal(summary.reassessment.total, 0);
  await saveTheme(root, { theme: theme("czm"), approvedBy: by, ts: later });
  summary = summarise(readTaxonomy(root), ["r1", "r2", "r3", "r4"]);
  assert.equal(summary.version, 2);
  assert.deepEqual(summary.reassessment, { total: 3, byVersion: [{ version: 1, count: 3 }] });
  assert.deepEqual(summary.perTheme["loading.va"], { confirmed: 0, proposed: 0, unstable: 2 });
  await confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts: later });
  summary = summarise(readTaxonomy(root), ["r1", "r2", "r3", "r4"]);
  assert.deepEqual(summary.perTheme["loading.va"], { confirmed: 1, proposed: 0, unstable: 1 });
  assert.equal(summary.reassessment.total, 2);
  // Nothing was edited: the assignment still records the version it was made under.
  assert.equal(readTaxonomy(root).assignments.find((a) => a.ref === "r2")?.version, 1);
});

test("the denominators partition the sources and a source may sit under several themes", async (t) => {
  const root = fixture(t);
  const version = await firstVersion(root);
  const refs = ["a", "b", "c", "d", "e", "f", "g"];
  await recordAssignments(root, {
    assignments: [
      { ref: "a", themeId: "fatigue", origin: "rule" },
      { ref: "a", themeId: "loading", origin: "rule" },
      { ref: "b", themeId: "fatigue", origin: "rule" },
      { ref: "c", themeId: "loading.va", origin: "rule" },
    ],
    version,
    by: "procedure:rules",
    ts,
  });
  await confirmAssignment(root, { ref: "a", themeId: "fatigue", approvedBy: by, ts });
  await confirmAssignment(root, { ref: "a", themeId: "loading", approvedBy: by, ts });
  await confirmAssignment(root, { ref: "d", themeId: "other", approvedBy: by, ts });
  const { recordTaxonomyRun } = await import("./vocabulary-taxonomy.js");
  await recordTaxonomyRun(root, {
    examined: ["a", "b", "c", "e"],
    version,
    by: "procedure:rules",
    ts,
  });
  const s = summarise(readTaxonomy(root), refs);
  assert.equal(s.sources, 7);
  assert.deepEqual(s.perTheme.fatigue, { confirmed: 1, proposed: 1, unstable: 0 });
  assert.deepEqual(s.perTheme.other, { confirmed: 1, proposed: 0, unstable: 0 });
  assert.equal(s.confirmedInTheme, 1);
  assert.equal(s.confirmedInMoreThanOneTheme, 1);
  assert.equal(s.confirmedAssignments, 2);
  assert.equal(s.confirmedToReserved, 1);
  assert.equal(s.proposedOnly, 2);
  assert.equal(s.unstableOnly, 0);
  assert.equal(s.notClassified, 1);
  assert.equal(s.notRun, 2);
  assert.equal(
    s.confirmedInTheme +
      s.confirmedToReserved +
      s.proposedOnly +
      s.unstableOnly +
      s.notClassified +
      s.notRun,
    s.sources,
  );
});

test("a corrupt file is an error, never an empty taxonomy", async (t) => {
  const root = fixture(t);
  await firstVersion(root);
  const { appendFileSync } = await import("node:fs");
  appendFileSync(join(root, "vocabulary/taxonomy.jsonl"), "{not json\n");
  assert.throws(() => readTaxonomy(root));
});

test("concurrent writers do not lose events", async (t) => {
  const root = fixture(t);
  const version = await firstVersion(root);
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      recordAssignments(root, {
        assignments: [{ ref: `r${i}`, themeId: "fatigue", origin: "rule" }],
        version,
        by: "procedure:rules",
        ts,
      }),
    ),
  );
  assert.equal(readTaxonomy(root).assignments.length, 12);
});
