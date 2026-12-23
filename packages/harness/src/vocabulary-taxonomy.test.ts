import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { VocabularyConcept } from "./vocabulary.js";
import {
  addAssignment,
  assignFromConcepts,
  confirmAssignment,
  currentThemes,
  deleteTheme,
  groupTaxonomyHistory,
  moveTheme,
  overrideAssignment,
  previewDeleteTheme,
  readTaxonomy,
  recordAssignments,
  recordTaxonomyRun,
  saveTheme,
  summarise,
  TaxonomyError,
  type ThemeSnapshot,
  taxonomyHistory,
  undoTaxonomyChanges,
} from "./vocabulary-taxonomy.js";

const ts = "2026-01-01T00:00:00Z";
const later = "2026-02-01T00:00:00Z";
const by = "human:ada";
const FILE = "vocabulary/taxonomy.jsonl";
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
async function firstThemes(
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
  for (const one of themes) await saveTheme(root, { theme: one, approvedBy: by, ts });
}
const lines = (root: string) =>
  readFileSync(join(root, FILE), "utf8")
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const snap = (line: Record<string, unknown> | undefined, key: "before" | "after") =>
  (line?.[key] ?? { includes: [] }) as ThemeSnapshot;
const ids = (root: string) =>
  currentThemes(root)
    .filter((t) => !t.reserved)
    .map((t) => t.id);

/** Every key, at any depth, of a JSON-shaped value. */
function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value !== null && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]);
  return [];
}
const BANNED = ["version", "versions", "unstable", "unstableOnly", "reassessment", "retiredIn"];

test("creating a theme appends one line that says what it made, and the tree is the fold of the lines", async (t) => {
  const root = fixture(t);
  assert.deepEqual(currentThemes(root), []);
  const out = await saveTheme(root, {
    theme: theme("a", { includes: ["x"] }),
    note: "First theme",
    approvedBy: by,
    ts,
  });
  assert.equal(out.created, true);
  assert.deepEqual(ids(root), ["a"]);
  assert.deepEqual(
    currentThemes(root)
      .filter((th) => th.reserved)
      .map((th) => th.id),
    ["none", "other", "unclear"],
  );
  const written = lines(root);
  assert.equal(written.length, 1);
  assert.equal(written[0]?.type, "taxonomy.theme.saved");
  assert.equal(written[0]?.themeId, "a");
  assert.equal(written[0]?.op, "created");
  assert.equal(written[0]?.before, undefined);
  assert.deepEqual(snap(written[0], "after").includes, ["x"]);
  assert.equal(written[0]?.note, "First theme");
  assert.equal(written[0]?.by, by);
  assert.equal(written[0]?.ts, ts);
  assert.deepEqual(
    keysOf(written).filter((k) => BANNED.includes(k)),
    [],
  );
});

test("reserved routes are implicit and cannot be defined, renamed or removed", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const reserved = currentThemes(root)
    .filter((th) => th.reserved)
    .map((th) => th.id);
  assert.deepEqual(reserved, ["none", "other", "unclear"]);
  await assert.rejects(saveTheme(root, { theme: theme("other"), approvedBy: by, ts }), /reserved/);
  await assert.rejects(
    saveTheme(root, { theme: theme("a", { parentId: "none" }), approvedBy: by, ts }),
    /unknown parent|reserved/,
  );
  await assert.rejects(
    saveTheme(root, { theme: theme("unclear"), approvedBy: by, ts }),
    /reserved/,
  );
});

test("a theme is validated: lowercase id, known parent, no cycle, label, a person", async (t) => {
  const root = fixture(t);
  const bad = (one: ThemeSnapshot, message: RegExp) =>
    assert.rejects(saveTheme(root, { theme: one, approvedBy: by, ts }), message);
  await bad(theme("A b"), /theme id/);
  await bad(theme("a", { parentId: "zzz" }), /unknown parent/);
  await bad(theme("a", { label: " " }), /label/);
  await bad(theme("a", { definition: " " }), /definition/);
  await bad(theme("a", { includes: [" "] }), /empty entries/);
  await assert.rejects(saveTheme(root, { theme: theme("a"), approvedBy: " ", ts }), /approvedBy/);
  await saveTheme(root, { theme: theme("a"), approvedBy: by, ts });
  await saveTheme(root, { theme: theme("b", { parentId: "a" }), approvedBy: by, ts });
  await bad(theme("a", { parentId: "b" }), /cycle/);
  // Nothing refused was written.
  assert.equal(lines(root).length, 2);
});

test("editing a theme appends a line with the theme before and after and never rewrites a line", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const before = readFileSync(join(root, FILE), "utf8");
  const out = await saveTheme(root, {
    theme: theme("loading.va", {
      parentId: "loading",
      includes: ["variable amplitude", "spectrum"],
      excludes: ["constant amplitude"],
    }),
    note: "Includes spectrum",
    approvedBy: "human:bob",
    ts: later,
  });
  assert.equal(out.created, false);
  assert.ok(readFileSync(join(root, FILE), "utf8").startsWith(before));
  const last = lines(root).at(-1);
  assert.equal(last?.type, "taxonomy.theme.saved");
  assert.equal(last?.op, "edited");
  assert.deepEqual(snap(last, "before").includes, ["variable amplitude"]);
  assert.deepEqual(snap(last, "after").includes, ["variable amplitude", "spectrum"]);
  assert.deepEqual(currentThemes(root).find((th) => th.id === "loading.va")?.includes, [
    "variable amplitude",
    "spectrum",
  ]);
  const created = await saveTheme(root, { theme: theme("env"), approvedBy: by, ts: later });
  assert.equal(created.created, true);
  assert.deepEqual(ids(root), ["fatigue", "loading", "loading.va", "env"]);
});

test("every edit appends exactly one line to the log", async (t) => {
  const root = fixture(t);
  const count = () => lines(root).length;
  await saveTheme(root, { theme: theme("a"), approvedBy: by, ts });
  assert.equal(count(), 1);
  await saveTheme(root, { theme: theme("b"), approvedBy: by, ts });
  assert.equal(count(), 2);
  await saveTheme(root, { theme: theme("a", { label: "A" }), approvedBy: by, ts });
  assert.equal(count(), 3);
  await moveTheme(root, { themeId: "b", direction: "up", approvedBy: by, ts });
  assert.equal(count(), 4);
  await deleteTheme(root, { themeId: "a", approvedBy: by, ts });
  assert.equal(count(), 5);
  assert.deepEqual(
    lines(root).map((l) => l.type),
    [
      "taxonomy.theme.saved",
      "taxonomy.theme.saved",
      "taxonomy.theme.saved",
      "taxonomy.theme.moved",
      "taxonomy.theme.deleted",
    ],
  );
  assert.equal(taxonomyHistory(readTaxonomy(root)).length, 5);
  // A refused edit writes nothing.
  await assert.rejects(moveTheme(root, { themeId: "b", direction: "up", approvedBy: by, ts }));
  await assert.rejects(deleteTheme(root, { themeId: "ghost", approvedBy: by, ts }));
  assert.equal(count(), 5);
});

test("the history is newest first and says what was done, by whom and when", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await saveTheme(root, {
    theme: theme("loading.va", {
      parentId: "loading",
      includes: ["variable amplitude"],
      excludes: ["constant amplitude", "thermal"],
    }),
    note: "Thermal is another theme",
    approvedBy: "human:bob",
    ts: later,
  });
  await saveTheme(root, {
    theme: theme("loading.va", {
      parentId: "fatigue",
      label: "Variable amplitude",
      includes: ["variable amplitude"],
      excludes: ["constant amplitude", "thermal"],
    }),
    approvedBy: "human:bob",
    ts: later,
  });
  const state = readTaxonomy(root);
  assert.deepEqual(
    taxonomyHistory(state, "loading.va").map((h) => [h.kind, h.what, h.by, h.ts, h.note]),
    [
      ["taxonomy.theme.saved", "Renamed, Moved", "human:bob", later, undefined],
      ["taxonomy.theme.saved", "Excludes changed", "human:bob", later, "Thermal is another theme"],
      ["taxonomy.theme.saved", "Created", by, ts, undefined],
    ],
  );
  const all = taxonomyHistory(state);
  assert.equal(all.length, 5);
  assert.deepEqual(
    all.map((h) => h.themeId),
    ["loading.va", "loading.va", "loading.va", "loading", "fatigue"],
  );
  assert.equal(taxonomyHistory(state, "nothing").length, 0);
});

test("moving a theme swaps it with its sibling; the log keeps the move", async (t) => {
  const root = fixture(t);
  await firstThemes(root, [theme("a"), theme("b"), theme("b.x", { parentId: "b" }), theme("c")]);
  await moveTheme(root, { themeId: "c", direction: "up", approvedBy: by, ts: later });
  assert.deepEqual(
    ids(root).filter((id) => !id.includes(".")),
    ["a", "c", "b"],
  );
  const last = lines(root).at(-1);
  assert.equal(last?.type, "taxonomy.theme.moved");
  assert.equal(last?.direction, "up");
  assert.equal(last?.swappedWith, "b");
  await moveTheme(root, { themeId: "a", direction: "down", approvedBy: by, ts: later });
  assert.deepEqual(
    ids(root).filter((id) => !id.includes(".")),
    ["c", "a", "b"],
  );
  assert.deepEqual(
    taxonomyHistory(readTaxonomy(root), "c").map((h) => h.what),
    ["Moved up", "Created"],
  );
  await assert.rejects(
    moveTheme(root, { themeId: "c", direction: "up", approvedBy: by, ts: later }),
    (e: unknown) => e instanceof TaxonomyError && e.code === "at_edge",
  );
  await assert.rejects(
    moveTheme(root, { themeId: "b.x", direction: "down", approvedBy: by, ts: later }),
    (e: unknown) => e instanceof TaxonomyError && e.code === "at_edge",
  );
});

test("reserved routes and unknown themes cannot be moved or deleted", async (t) => {
  const root = fixture(t);
  await firstThemes(root, [theme("a"), theme("b")]);
  for (const id of ["none", "other", "unclear"]) {
    await assert.rejects(
      moveTheme(root, { themeId: id, direction: "up", approvedBy: by, ts }),
      (e: unknown) => e instanceof TaxonomyError && e.code === "reserved_theme",
    );
    await assert.rejects(
      deleteTheme(root, { themeId: id, approvedBy: by, ts }),
      (e: unknown) => e instanceof TaxonomyError && e.code === "reserved_theme",
    );
  }
  await assert.rejects(
    deleteTheme(root, { themeId: "ghost", approvedBy: by, ts }),
    (e: unknown) => e instanceof TaxonomyError && e.code === "theme_not_found",
  );
  await assert.rejects(
    moveTheme(root, { themeId: "a", direction: "down", approvedBy: " ", ts }),
    /approvedBy/,
  );
  assert.equal(lines(root).length, 2);
});

test("deleting a theme retires its assignments, keeps the others and the log keeps the theme as it was", async (t) => {
  const root = fixture(t);
  await firstThemes(root, [theme("a", { includes: ["x"] }), theme("b")]);
  await recordAssignments(root, {
    assignments: [
      { ref: "l#1", themeId: "a", origin: "rule" },
      { ref: "l#2", themeId: "a", origin: "rule" },
      { ref: "l#3", themeId: "a", origin: "rule" },
      { ref: "l#3", themeId: "b", origin: "rule" },
    ],
    by: "procedure:x",
    ts,
  });
  await confirmAssignment(root, { ref: "l#1", themeId: "a", approvedBy: by, ts });
  assert.deepEqual(previewDeleteTheme(root, { themeId: "a" }), {
    confirmed: 1,
    proposed: 2,
    children: 0,
  });
  assert.equal(lines(root).filter((l) => l.type === "taxonomy.theme.deleted").length, 0);
  const out = await deleteTheme(root, { themeId: "a", approvedBy: by, ts: later });
  assert.deepEqual(out, { confirmed: 1, proposed: 2, children: 0 });
  assert.deepEqual(ids(root), ["b"]);
  const state = readTaxonomy(root);
  assert.deepEqual(
    state.assignments.map((x) => x.themeId),
    ["b"],
  );
  const entry = taxonomyHistory(state, "a")[0];
  assert.equal(entry?.what, "Deleted");
  assert.equal(entry?.by, by);
  assert.deepEqual(entry?.before?.includes, ["x"]);
  assert.equal(entry?.after, undefined);
  assert.equal(summarise(state, ["l#1", "l#2"]).perTheme.a, undefined);
  assert.equal(summarise(state, ["l#1", "l#2"]).confirmedInTheme, 0);
  // A theme made later under the same id does not take the retired assignments back.
  await saveTheme(root, { theme: theme("a"), approvedBy: by, ts: later });
  assert.equal(readTaxonomy(root).assignments.filter((x) => x.themeId === "a").length, 0);
});

test("deleting a theme moves the themes below it to the top level; undoing puts everything back", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await addAssignment(root, { ref: "l#1", themeId: "loading", approvedBy: by, ts });
  const before = readTaxonomy(root);
  assert.equal(before.themes.find((x) => x.id === "loading.va")?.parentId, "loading");
  const counts = await deleteTheme(root, { themeId: "loading", approvedBy: by, ts });
  assert.deepEqual(counts, { confirmed: 1, proposed: 0, children: 1 });
  assert.deepEqual(ids(root), ["fatigue", "loading.va"]);
  assert.equal(readTaxonomy(root).themes.find((x) => x.id === "loading.va")?.parentId, undefined);
  await undoTaxonomyChanges(root, { count: 1, by, ts });
  assert.deepEqual(readTaxonomy(root), before);
});

test("undo takes back the person's last changes, not what a rule wrote between them", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await recordAssignments(root, {
    assignments: [
      { ref: "l#1", themeId: "loading", origin: "rule" },
      { ref: "l#2", themeId: "loading", origin: "rule" },
    ],
    by: "procedure:x",
    ts,
  });
  await confirmAssignment(root, { ref: "l#1", themeId: "loading", approvedBy: by, ts });
  await overrideAssignment(root, {
    ref: "l#2",
    themeId: "fatigue",
    fromThemeId: "loading",
    approvedBy: by,
    ts,
  });
  await recordTaxonomyRun(root, { examined: ["l#3"], by: "procedure:x", ts });
  await undoTaxonomyChanges(root, { count: 2, by, ts });
  const state = readTaxonomy(root);
  assert.deepEqual(
    state.assignments.map((a) => [a.ref, a.themeId, a.state]),
    [
      ["l#1", "loading", "proposed"],
      ["l#2", "loading", "proposed"],
    ],
  );
  assert.deepEqual(state.declined, []);
  assert.deepEqual(state.examined, ["l#3"]);
  await assert.rejects(undoTaxonomyChanges(root, { count: 99, by, ts }), /no such change/);
});

test("a file written with versions is still read: the last approved snapshot is the tree and the differences are the log", async (t) => {
  const root = fixture(t);
  const snap = (...themes: ThemeSnapshot[]) => themes;
  const rows: Record<string, unknown>[] = [
    {
      type: "taxonomy.version.proposed",
      version: 1,
      themes: snap(theme("a"), theme("b", { includes: ["x"] })),
      proposedBy: "procedure:x",
      ts,
    },
    { type: "taxonomy.version.approved", version: 1, approvedBy: by, note: "First cut", ts },
    {
      type: "taxonomy.assigned",
      ref: "r1",
      themeId: "a",
      origin: "rule",
      version: 1,
      by: "procedure:x",
      ts,
    },
    {
      type: "taxonomy.assigned",
      ref: "r2",
      themeId: "b",
      origin: "rule",
      version: 1,
      by: "procedure:x",
      ts,
    },
    { type: "taxonomy.confirmed", ref: "r2", themeId: "b", version: 1, approvedBy: by, ts },
    {
      type: "taxonomy.version.proposed",
      version: 2,
      themes: snap(theme("a"), theme("b", { includes: ["x", "y"] }), theme("c")),
      proposedBy: "human:bob",
      ts: later,
    },
    { type: "taxonomy.version.approved", version: 2, approvedBy: "human:bob", ts: later },
    // A proposal nobody approved is not the tree.
    {
      type: "taxonomy.version.proposed",
      version: 3,
      themes: snap(theme("zzz")),
      proposedBy: "procedure:y",
      ts: later,
    },
    {
      type: "taxonomy.version.proposed",
      version: 4,
      themes: snap(theme("a"), theme("b", { includes: ["x", "y"] })),
      proposedBy: by,
      note: "Deleted c",
      ts: later,
    },
    { type: "taxonomy.version.approved", version: 4, approvedBy: by, note: "Deleted c", ts: later },
    { type: "taxonomy.theme.deleted", themeId: "c", version: 4, approvedBy: by, ts: later },
  ];
  mkdirSync(join(root, "vocabulary"), { recursive: true });
  writeFileSync(join(root, FILE), `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
  assert.deepEqual(ids(root), ["a", "b"]);
  assert.deepEqual(currentThemes(root).find((th) => th.id === "b")?.includes, ["x", "y"]);
  const state = readTaxonomy(root);
  assert.deepEqual(
    taxonomyHistory(state).map((h) => [h.themeId, h.what, h.by]),
    [
      ["c", "Deleted", by],
      ["c", "Created", "human:bob"],
      ["b", "Includes changed", "human:bob"],
      ["b", "Confirmed", by], // an older line: the person's decision reads as a log line too
      ["b", "Created", by],
      ["a", "Created", by],
    ],
  );
  assert.equal(taxonomyHistory(state, "b")[2]?.note, "First cut");
  assert.deepEqual(
    state.assignments.map((a) => [a.ref, a.themeId, a.state]),
    [
      ["r1", "a", "proposed"],
      ["r2", "b", "confirmed"],
    ],
  );
  // The result carries no version, whatever the file holds.
  assert.deepEqual(
    keysOf(state).filter((k) => BANNED.includes(k)),
    [],
  );
  assert.deepEqual(
    keysOf(summarise(state, ["r1", "r2"])).filter((k) => BANNED.includes(k)),
    [],
  );
  // New writes append the new lines and the fold carries on from the old ones.
  const old = readFileSync(join(root, FILE), "utf8");
  await saveTheme(root, { theme: theme("d"), approvedBy: by, ts: later });
  await moveTheme(root, { themeId: "d", direction: "up", approvedBy: by, ts: later });
  const text = readFileSync(join(root, FILE), "utf8");
  assert.ok(text.startsWith(old));
  const added = text
    .slice(old.length)
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    added.map((l) => l.type),
    ["taxonomy.theme.saved", "taxonomy.theme.moved"],
  );
  assert.deepEqual(
    keysOf(added).filter((k) => BANNED.includes(k)),
    [],
  );
  assert.deepEqual(ids(root), ["a", "d", "b"]);
});

test("no taxonomy result carries a version, unstable or reassessment key", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await recordAssignments(root, {
    assignments: [{ ref: "r1", themeId: "loading.va", origin: "rule" }],
    by: "procedure:rules",
    ts,
  });
  await confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  await recordTaxonomyRun(root, { examined: ["r1", "r2"], by: "procedure:rules", ts });
  await saveTheme(root, { theme: theme("czm"), approvedBy: by, ts: later });
  await moveTheme(root, { themeId: "czm", direction: "up", approvedBy: by, ts: later });
  const state = readTaxonomy(root);
  for (const value of [
    state,
    summarise(state, ["r1", "r2", "r3"]),
    taxonomyHistory(state),
    previewDeleteTheme(root, { themeId: "czm" }),
    await deleteTheme(root, { themeId: "czm", approvedBy: by, ts: later }),
  ])
    assert.deepEqual(
      keysOf(value).filter((k) => BANNED.includes(k)),
      [],
    );
  assert.deepEqual(
    keysOf(lines(root)).filter((k) => BANNED.includes(k)),
    [],
  );
  assert.equal(
    state.assignments.every((a) => ["proposed", "confirmed"].includes(a.state)),
    true,
  );
});

test("the assigner proposes a theme when an include matches and no exclude does, and never confirms", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const tree = { themes: currentThemes(root) };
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
    tree,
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
      themes: tree.themes.map((th) =>
        th.id === "loading.va" ? { ...th, includes: ["C-0001"], excludes: [] } : th,
      ),
    },
    concepts,
  );
  assert.deepEqual(
    byId.map((m) => m.themeId),
    ["loading.va"],
  );
  await recordAssignments(root, { assignments: made, by: "procedure:rules", ts });
  assert.equal(
    readTaxonomy(root).assignments.every((a) => a.state === "proposed"),
    true,
  );
});

test("running again proposes nothing twice, and a person's decision is never undone by a rule", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const rule = { ref: "r1", themeId: "loading.va", origin: "rule" as const };
  const run = () => recordAssignments(root, { assignments: [rule], by: "procedure:rules", ts });
  assert.equal((await run()).recorded, 1);
  assert.equal((await run()).recorded, 0);
  await assert.rejects(
    confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: " ", ts }),
    /approvedBy/,
  );
  await confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  assert.equal((await run()).recorded, 0);
  assert.equal(readTaxonomy(root).assignments[0]?.state, "confirmed");
  await assert.rejects(
    confirmAssignment(root, { ref: "r1", themeId: "nope", approvedBy: by, ts }),
    /does not exist/,
  );
  await confirmAssignment(root, { ref: "r1", themeId: "other", approvedBy: by, ts });
});

test("a decision before any theme exists is refused", async (t) => {
  const root = fixture(t);
  await assert.rejects(
    confirmAssignment(root, { ref: "r1", themeId: "other", approvedBy: by, ts }),
    /no taxonomy/,
  );
});

test("overriding with fromThemeId is a move: the confirmation in the theme it leaves is retracted", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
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
  // The source leaves fatigue and is confirmed in the new theme; a move out of one theme leaves the others alone.
  assert.deepEqual(states, { "loading.va": "confirmed", unclear: "confirmed" });
  const moved = readTaxonomy(root).assignments.find((a) => a.themeId === "unclear");
  assert.deepEqual(
    [moved?.state, moved?.origin, moved?.by],
    ["confirmed", "person", "Someone Else"],
  );
  // The log line records who, when and the theme it came from.
  assert.deepEqual(lines(root).at(-1), {
    type: "taxonomy.moved",
    ref: "r1",
    themeId: "unclear",
    fromThemeId: "fatigue",
    approvedBy: "Someone Else",
    ts: "2026-10-29T00:00:00Z",
  });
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
});

test("moving without a source theme puts the source where the person says and withdraws the proposals for other themes", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await recordAssignments(root, {
    assignments: [
      { ref: "r1", themeId: "fatigue", origin: "rule" },
      { ref: "r1", themeId: "loading.va", origin: "rule" },
    ],
    by: "procedure:rules",
    ts,
  });
  await overrideAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  const states = Object.fromEntries(
    readTaxonomy(root).assignments.map((a) => [a.themeId, a.state]),
  );
  assert.deepEqual(states, { "loading.va": "confirmed" });
  // The rule does not bring the withdrawn proposal back.
  assert.equal(
    (
      await recordAssignments(root, {
        assignments: [{ ref: "r1", themeId: "fatigue", origin: "rule" }],
        by: "procedure:rules",
        ts,
      })
    ).recorded,
    0,
  );
});

test("editing a theme does not change what an assignment is", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await recordAssignments(root, {
    assignments: [
      { ref: "r1", themeId: "loading.va", origin: "rule" },
      { ref: "r2", themeId: "loading.va", origin: "rule" },
    ],
    by: "procedure:rules",
    ts,
  });
  await confirmAssignment(root, { ref: "r1", themeId: "loading.va", approvedBy: by, ts });
  await saveTheme(root, { theme: theme("czm"), approvedBy: by, ts: later });
  await saveTheme(root, {
    theme: theme("loading.va", { parentId: "loading", includes: ["new"] }),
    approvedBy: by,
    ts: later,
  });
  const summary = summarise(readTaxonomy(root), ["r1", "r2", "r3"]);
  assert.deepEqual(summary.perTheme["loading.va"], { confirmed: 1, proposed: 1 });
  assert.deepEqual(summary.perTheme.czm, { confirmed: 0, proposed: 0 });
});

test("the denominators partition the sources and a source may sit under several themes", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const refs = ["a", "b", "c", "d", "e", "f", "g"];
  await recordAssignments(root, {
    assignments: [
      { ref: "a", themeId: "fatigue", origin: "rule" },
      { ref: "a", themeId: "loading", origin: "rule" },
      { ref: "b", themeId: "fatigue", origin: "rule" },
      { ref: "c", themeId: "loading.va", origin: "rule" },
    ],
    by: "procedure:rules",
    ts,
  });
  await confirmAssignment(root, { ref: "a", themeId: "fatigue", approvedBy: by, ts });
  await confirmAssignment(root, { ref: "a", themeId: "loading", approvedBy: by, ts });
  await confirmAssignment(root, { ref: "d", themeId: "other", approvedBy: by, ts });
  await recordTaxonomyRun(root, { examined: ["a", "b", "c", "e"], by: "procedure:rules", ts });
  const s = summarise(readTaxonomy(root), refs);
  assert.equal(s.sources, 7);
  assert.deepEqual(s.perTheme.fatigue, { confirmed: 1, proposed: 1 });
  assert.deepEqual(s.perTheme.other, { confirmed: 1, proposed: 0 });
  assert.equal(s.confirmedInTheme, 1);
  assert.equal(s.confirmedInMoreThanOneTheme, 1);
  assert.equal(s.confirmedAssignments, 2);
  assert.equal(s.confirmedToReserved, 1);
  assert.equal(s.proposedOnly, 2);
  assert.equal(s.notClassified, 1);
  assert.equal(s.notRun, 2);
  assert.equal(
    s.confirmedInTheme + s.confirmedToReserved + s.proposedOnly + s.notClassified + s.notRun,
    s.sources,
  );
});

test("a corrupt file is an error, never an empty taxonomy", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  appendFileSync(join(root, FILE), "{not json\n");
  assert.throws(() => readTaxonomy(root));
});

test("concurrent writers do not lose events", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      recordAssignments(root, {
        assignments: [{ ref: `r${i}`, themeId: "fatigue", origin: "rule" }],
        by: "procedure:rules",
        ts,
      }),
    ),
  );
  assert.equal(readTaxonomy(root).assignments.length, 12);
});

test("a person adds a source to a theme: confirmed, origin person, logged; adding it again is a no-op", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const before = lines(root).length;
  const first = await addAssignment(root, {
    ref: "r1",
    themeId: "fatigue",
    approvedBy: "human:bob",
    ts: later,
  });
  assert.deepEqual(first, { added: true });
  const written = lines(root);
  assert.equal(written.length, before + 1);
  assert.equal(written.at(-1)?.type, "taxonomy.added");
  assert.equal(written.at(-1)?.approvedBy, "human:bob");
  assert.equal(written.at(-1)?.ts, later);
  assert.deepEqual(
    keysOf(written.at(-1)).filter((k) => BANNED.includes(k)),
    [],
  );
  const a = readTaxonomy(root).assignments.find((x) => x.ref === "r1");
  assert.deepEqual(
    [a?.themeId, a?.state, a?.origin, a?.by, a?.ts],
    ["fatigue", "confirmed", "person", "human:bob", later],
  );
  // Already confirmed there: nothing is written.
  assert.deepEqual(
    await addAssignment(root, { ref: "r1", themeId: "fatigue", approvedBy: by, ts: later }),
    { added: false },
  );
  assert.equal(lines(root).length, before + 1);
  // A rule's proposal becomes the person's confirmation; the source may join a second theme.
  await recordAssignments(root, {
    assignments: [{ ref: "r2", themeId: "fatigue", origin: "rule" }],
    by: "procedure:rules",
    ts,
  });
  assert.deepEqual(
    await addAssignment(root, { ref: "r2", themeId: "fatigue", approvedBy: by, ts: later }),
    { added: true },
  );
  await addAssignment(root, { ref: "r2", themeId: "loading", approvedBy: by, ts: later });
  const summary = summarise(readTaxonomy(root), ["r1", "r2"]);
  assert.deepEqual(summary.perTheme.fatigue, { confirmed: 2, proposed: 0 });
  assert.deepEqual(summary.perTheme.loading, { confirmed: 1, proposed: 0 });
  assert.equal(summary.confirmedInMoreThanOneTheme, 1);
  // Refusals.
  await assert.rejects(
    addAssignment(root, { ref: "r1", themeId: "nope", approvedBy: by, ts }),
    /does not exist/,
  );
  await assert.rejects(
    addAssignment(root, { ref: "r1", themeId: "loading", approvedBy: " ", ts }),
    /approvedBy/,
  );
  // A removed theme takes the added assignment with it.
  await deleteTheme(root, { themeId: "fatigue", approvedBy: by, ts: later });
  assert.equal(
    readTaxonomy(root).assignments.some((x) => x.themeId === "fatigue"),
    false,
  );
});

test("counts: confirmed is person-confirmed, moved-in and added; proposed is what nobody has decided", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await recordAssignments(root, {
    assignments: [
      { ref: "a", themeId: "fatigue", origin: "rule" },
      { ref: "b", themeId: "fatigue", origin: "agent" },
      { ref: "c", themeId: "fatigue", origin: "rule" },
      { ref: "d", themeId: "fatigue", origin: "rule" },
    ],
    by: "procedure:rules",
    ts,
  });
  await confirmAssignment(root, { ref: "a", themeId: "fatigue", approvedBy: by, ts });
  await overrideAssignment(root, { ref: "b", themeId: "fatigue", approvedBy: by, ts });
  await addAssignment(root, { ref: "e", themeId: "fatigue", approvedBy: by, ts });
  await overrideAssignment(root, { ref: "c", themeId: "loading", approvedBy: by, ts }); // c's fatigue proposal is set aside
  const s = summarise(readTaxonomy(root), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(s.perTheme.fatigue, { confirmed: 3, proposed: 1 });
  assert.deepEqual(s.perTheme.loading, { confirmed: 1, proposed: 0 });
});

test("a legacy overridden line reads as a confirmation in its theme; the sources it left stay left", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const legacy = [
    {
      type: "taxonomy.assigned",
      ref: "r1",
      themeId: "fatigue",
      origin: "rule",
      version: 1,
      by: "procedure:x",
      ts,
    },
    {
      type: "taxonomy.assigned",
      ref: "r1",
      themeId: "loading",
      origin: "rule",
      version: 1,
      by: "procedure:x",
      ts,
    },
    {
      type: "taxonomy.overridden",
      ref: "r1",
      themeId: "loading.va",
      fromThemeId: "fatigue",
      version: 1,
      approvedBy: by,
      ts: later,
    },
  ];
  appendFileSync(join(root, FILE), `${legacy.map((l) => JSON.stringify(l)).join("\n")}\n`);
  const states = Object.fromEntries(
    readTaxonomy(root).assignments.map((a) => [a.themeId, [a.state, a.origin]]),
  );
  assert.deepEqual(states, { "loading.va": ["confirmed", "person"] });
  assert.equal(JSON.stringify(readTaxonomy(root)).includes("overridden"), false);
  assert.equal(
    (
      await recordAssignments(root, {
        assignments: [{ ref: "r1", themeId: "fatigue", origin: "rule" }],
        by: "procedure:x",
        ts,
      })
    ).recorded,
    0,
  );
  // Moving or adding again is a confirmation like any other, and a person can put the source back.
  await addAssignment(root, { ref: "r1", themeId: "fatigue", approvedBy: by, ts: later });
  assert.equal(
    readTaxonomy(root).assignments.find((a) => a.themeId === "fatigue")?.state,
    "confirmed",
  );
  // New lines never use the old name.
  await overrideAssignment(root, { ref: "r1", themeId: "loading", approvedBy: by, ts: later });
  assert.equal(lines(root).filter((l) => l.type === "taxonomy.overridden").length, 1);
});

const at = (seconds: number) => new Date(Date.parse(later) + seconds * 1000).toISOString();

test("a person's decisions on sources are lines of the log, one per source, for the theme concerned", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const themeLines = taxonomyHistory(readTaxonomy(root)).length;
  await addAssignment(root, { ref: "r1", themeId: "fatigue", approvedBy: "human:bob", ts: at(0) });
  await addAssignment(root, { ref: "r2", themeId: "fatigue", approvedBy: "human:bob", ts: at(5) });
  await confirmAssignment(root, { ref: "r3", themeId: "loading", approvedBy: by, ts: at(6) });
  await overrideAssignment(root, {
    ref: "r4",
    themeId: "loading",
    fromThemeId: "fatigue",
    approvedBy: by,
    ts: at(7),
  });
  const state = readTaxonomy(root);
  assert.equal(taxonomyHistory(state).length, themeLines + 4);
  assert.deepEqual(
    taxonomyHistory(state, "fatigue")
      .slice(0, 3)
      .map((c) => [c.kind, c.ref, c.themeId, c.fromThemeId, c.by]),
    [
      ["taxonomy.assign.moved", "r4", "loading", "fatigue", by],
      ["taxonomy.assign.added", "r2", "fatigue", undefined, "human:bob"],
      ["taxonomy.assign.added", "r1", "fatigue", undefined, "human:bob"],
    ],
  );
  assert.deepEqual(
    taxonomyHistory(state, "loading")
      .slice(0, 2)
      .map((c) => c.kind),
    ["taxonomy.assign.moved", "taxonomy.assign.confirmed"],
  );
});

test("a refused or repeated decision writes no line and no history", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  await addAssignment(root, { ref: "r1", themeId: "fatigue", approvedBy: by, ts: later });
  const before = taxonomyHistory(readTaxonomy(root)).length;
  await addAssignment(root, { ref: "r1", themeId: "fatigue", approvedBy: by, ts: at(1) });
  await assert.rejects(addAssignment(root, { ref: "r1", themeId: "ghost", approvedBy: by, ts }));
  await assert.rejects(
    confirmAssignment(root, { ref: "r1", themeId: "ghost", approvedBy: by, ts }),
  );
  await assert.rejects(addAssignment(root, { ref: "r9", themeId: "fatigue", approvedBy: " ", ts }));
  assert.equal(taxonomyHistory(readTaxonomy(root)).length, before);
});

test("the reading joins consecutive lines of one person, kind and theme within 60 seconds", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const add = (ref: string, who: string, seconds: number, themeId = "fatigue") =>
    addAssignment(root, { ref, themeId, approvedBy: who, ts: at(seconds) });
  await add("a", "human:bob", 0);
  await add("b", "human:bob", 59);
  await add("c", "human:bob", 118); // 59 s after b: still the same entry
  await add("d", "human:bob", 200); // 82 s after c: a new entry
  await add("e", "human:eve", 201); // another person
  await add("f", "human:eve", 202, "loading"); // another theme
  const groups = groupTaxonomyHistory(taxonomyHistory(readTaxonomy(root)).slice(0, 6));
  assert.deepEqual(
    groups.map((g) => [g.change.themeId, g.change.by, g.members.map((m) => m.ref), g.change.ts]),
    [
      ["loading", "human:eve", ["f"], at(202)],
      ["fatigue", "human:eve", ["e"], at(201)],
      ["fatigue", "human:bob", ["d"], at(200)],
      ["fatigue", "human:bob", ["c", "b", "a"], at(118)],
    ],
  );
  // Theme edits are never joined.
  assert.equal(groupTaxonomyHistory(taxonomyHistory(readTaxonomy(root))).at(-1)?.members.length, 1);
});

test("a file written before assignments reached the log reads, and its decisions show as lines", async (t) => {
  const root = fixture(t);
  await firstThemes(root);
  const file = join(root, "vocabulary/taxonomy.jsonl");
  appendFileSync(
    file,
    `${JSON.stringify({ type: "taxonomy.overridden", ref: "old", themeId: "loading", approvedBy: by, ts })}\n`,
  );
  const state = readTaxonomy(root);
  assert.equal(state.assignments.find((a) => a.ref === "old")?.state, "confirmed");
  assert.equal(taxonomyHistory(state)[0]?.kind, "taxonomy.assign.moved");
});
