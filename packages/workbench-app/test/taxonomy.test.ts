import assert from "node:assert/strict";
import { test } from "node:test";
import {
  consequences,
  dayOf,
  foldRows,
  formsOf,
  historyLine,
  isEmptyTheme,
  logLine,
  logMeta,
  modeText,
  nameOfPerson,
  notesLines,
  pathOf,
  statusItems,
  type TaxonomyView,
  treeRows,
} from "../src/renderer/views/library/taxonomy.ts";

const counts = (confirmed = 0, proposed = 0) => ({ confirmed, proposed });
const theme = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: id,
  definition: `Definition ${id}`,
  includes: [],
  excludes: [],
  includeForms: [],
  excludeForms: [],
  reserved: false,
  counts: counts(),
  ...extra,
});
const summary = (extra: Record<string, unknown> = {}) => ({
  sources: 214,
  confirmedInTheme: 61,
  confirmedInMoreThanOneTheme: 9,
  confirmedAssignments: 70,
  confirmedToReserved: 9,
  proposedOnly: 38,
  notClassified: 63,
  notRun: 32,
  ...extra,
});

test("the tree lists a parent before its children and reserved routes apart", () => {
  const themes = [
    theme("a"),
    theme("b"),
    theme("a.x", { parentId: "a" }),
    theme("none", { reserved: true }),
  ];
  const { rows, reserved } = treeRows(themes);
  assert.deepEqual(
    rows.map((r) => [r.theme.id, r.depth, r.parent]),
    [
      ["a", 0, true],
      ["a.x", 1, false],
      ["b", 0, false],
    ],
  );
  assert.deepEqual(
    reserved.map((t) => t.id),
    ["none"],
  );
});

test("the path of a theme runs from its top parent down to its label", () => {
  const themes = [
    theme("loading", { label: "Loading and spectra" }),
    theme("loading.va", { label: "Variable-amplitude loading", parentId: "loading" }),
  ];
  assert.deepEqual(
    pathOf(themes, "loading.va").map((t) => t.label),
    ["Loading and spectra", "Variable-amplitude loading"],
  );
});

test("the counting mode line says which assignments are counted", () => {
  assert.match(modeText("all"), /^Mode: all\./);
  assert.match(modeText("confirmed"), /^Mode: confirmed only\./);
});

test("the notes give every denominator and state that a source may sit under several themes", () => {
  const [head, rest, more] = notesLines(summary());
  assert.equal(head, "214 sources · 61 confirmed in at least one theme · 9 under two themes");
  assert.equal(
    rest,
    "Also 9 confirmed to a reserved route · 38 proposed, not yet confirmed · 63 not classified · 32 not run.",
  );
  assert.equal(
    more,
    "A source can sit under more than one theme, so theme rows add up to more than the sources: 70 confirmed assignments for 61 sources.",
  );
});

test("a person is shown by name, a day by its date", () => {
  assert.equal(nameOfPerson("human:efirvida"), "efirvida");
  assert.equal(nameOfPerson("procedure:concept-rules"), "procedure:concept-rules");
  assert.equal(dayOf("2026-10-20T11:00:00.000Z"), "2026-10-20");
  assert.deepEqual(
    historyLine({
      kind: "taxonomy.theme.saved",
      themeId: "a",
      ts: "2026-10-20T11:00:00Z",
      what: "Excludes changed",
      by: "human:ada",
    }),
    { time: "2026-10-20", text: "Excludes changed · ada" },
  );
  // The per-theme History takes the server's words as they are, for every kind.
  for (const [kind, what] of [
    ["taxonomy.theme.moved", "Moved up"],
    ["taxonomy.theme.deleted", "Deleted"],
    ["taxonomy.assign.added", "Added 2 sources by hand"],
    ["taxonomy.assign.confirmed", "Confirmed 3 proposals"],
    ["taxonomy.assign.moved", "Moved Paper A from X to Y"],
  ] as const)
    assert.deepEqual(
      historyLine({ kind, themeId: "a", ts: "2026-10-20T11:00:00Z", what, by: "human:ada" }),
      { time: "2026-10-20", text: `${what} · ada` },
    );
});

test("the status bar shows the theme count and when the taxonomy last changed", () => {
  const view = {
    history: [
      {
        kind: "taxonomy.theme.saved",
        themeId: "a",
        what: "Created",
        by: "human:ada",
        ts: "2026-10-20T11:00:00Z",
      },
    ],
    themes: [theme("a"), theme("none", { reserved: true })],
    summary: summary(),
  } as unknown as TaxonomyView;
  const [item, ...rest] = statusItems(view);
  assert.equal(item?.text, "Taxonomy · 1 theme");
  assert.equal(item?.title, "Last changed 2026-10-20");
  assert.equal(rest.length, 0);
  assert.equal(
    statusItems({ history: [], themes: [], summary: summary() } as unknown as TaxonomyView)[0]
      ?.text,
    "Taxonomy · 0 themes",
  );
});

test("folding a theme hides everything below it, and only that", () => {
  const themes = [
    theme("a"),
    theme("a.x", { parentId: "a" }),
    theme("a.x.y", { parentId: "a.x" }),
    theme("b"),
    theme("b.z", { parentId: "b" }),
  ];
  const { rows } = treeRows(themes);
  const hidden = (folded: string[]) =>
    foldRows(rows, new Set(folded))
      .filter((row) => row.hidden)
      .map((row) => row.theme.id);
  assert.deepEqual(hidden([]), []);
  assert.deepEqual(hidden(["a"]), ["a.x", "a.x.y"]);
  assert.deepEqual(hidden(["a.x"]), ["a.x.y"]);
  assert.deepEqual(hidden(["a", "b"]), ["a.x", "a.x.y", "b.z"]);
  // A folded theme inside a folded one changes nothing.
  assert.deepEqual(hidden(["a", "a.x"]), ["a.x", "a.x.y"]);
});

test("a theme is empty when no source is counted in any state", () => {
  assert.equal(isEmptyTheme(theme("a")), true);
  assert.equal(isEmptyTheme(theme("a", { counts: counts(0, 1) })), false);
});

test("Includes come from the server's resolved forms, else from the raw entries", () => {
  const resolved = { entry: "C-0001", kind: "concept", label: "FEM", sources: 52 };
  assert.deepEqual(
    formsOf(theme("a", { includes: ["C-0001"], includeForms: [resolved] }) as never, "includes"),
    [resolved],
  );
  assert.deepEqual(
    formsOf(theme("a", { excludes: ["x"], excludeForms: [] }) as never, "excludes"),
    [{ entry: "x", kind: "keyword", label: "x", sources: 0 }],
  );
});

test("the history: added under its parent, changed by what it gained and lost, moved, renamed, removed; each with who and when", () => {
  const themes = [
    theme("fatigue", { label: "Fatigue models" }),
    theme("fatigue.czm", {
      label: "Cohesive zone models",
      parentId: "fatigue",
      includeForms: [
        { entry: "C-0002", kind: "concept", label: "cohesive zone model", sources: 4 },
      ],
    }),
  ] as never[];
  const snap = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
    id,
    label,
    definition: "d",
    includes: [],
    excludes: [],
    ...extra,
  });
  const stamp = { by: "human:E. Firvida", ts: "2026-10-20T09:00:00.000Z" };
  const plain = (parts: readonly { kind: string; text: string }[]) =>
    parts
      .map((part) =>
        part.kind === "ins" ? `+${part.text}+` : part.kind === "del" ? `-${part.text}-` : part.text,
      )
      .join("");
  const line = (change: Record<string, unknown>) =>
    logLine({ ...stamp, themeId: "x", what: "w", ...change } as never, 0, themes);
  const added = line({
    kind: "taxonomy.theme.saved",
    after: snap("fatigue.czm", "Cohesive zone models", {
      parentId: "fatigue",
      includes: ["C-0002"],
    }),
  });
  assert.equal(
    `${added.mark} ${plain(added.parts)}`,
    "+ Cohesive zone models added under Fatigue models · includes cohesive zone model · E. Firvida · 2026-10-20",
  );
  assert.equal(added.tone, "added");
  const changed = line({
    kind: "taxonomy.theme.saved",
    before: snap("damage", "Damage accumulation", { includes: ["stiffness degradation"] }),
    after: snap("damage", "Damage accumulation", {
      includes: ["damage mechanics"],
      excludes: ["thermal cycling"],
    }),
  });
  assert.equal(
    `${changed.mark} ${plain(changed.parts)}`,
    "~ Damage accumulation · includes +damage mechanics+, no longer -stiffness degradation- · excludes +thermal cycling+ · E. Firvida · 2026-10-20",
  );
  const renamed = line({
    kind: "taxonomy.theme.saved",
    before: snap("l", "Loading"),
    after: snap("l", "Loading and spectra"),
  });
  assert.equal(
    plain(renamed.parts),
    "Loading and spectra renamed from -Loading- · E. Firvida · 2026-10-20",
  );
  const moved = line({
    kind: "taxonomy.theme.moved",
    what: "Moved up",
    before: snap("l", "Loading"),
    after: snap("l", "Loading"),
  });
  assert.equal(plain(moved.parts), "Loading · moved up · E. Firvida · 2026-10-20");
  const removed = line({ kind: "taxonomy.theme.deleted", before: snap("old", "Old theme") });
  assert.deepEqual([removed.tone, removed.mark, removed.markLabel], ["removed", "−", "Removed"]);
  assert.equal(plain(removed.parts), "Old theme removed · E. Firvida · 2026-10-20");
  for (const [kind, what] of [
    ["taxonomy.assign.added", "Added 2 sources by hand"],
    ["taxonomy.assign.confirmed", "Confirmed 3 proposals"],
    ["taxonomy.assign.moved", "Moved Paper A from Fatigue models to Fatigue models"],
  ] as const) {
    // No `after` and no `before`: never drawn as a deleted theme or a tree diff.
    const assigned = line({ kind, what, count: 2, sourceRefs: ["a", "b"] });
    assert.deepEqual(
      [assigned.tone, assigned.mark, assigned.markLabel],
      ["assigned", "•", "Assigned"],
    );
    assert.equal(plain(assigned.parts), `${what} · E. Firvida · 2026-10-20`);
  }
  assert.equal(logMeta(4), "4 changes · newest first");
  assert.equal(logMeta(1), "1 change · newest first");
});

test("deleting a theme says what happens to its assignments, or that nothing does", () => {
  assert.deepEqual(consequences({ confirmed: 11, proposed: 8 }), [
    { icon: "user", text: "11 confirmed assignments become ", strong: "Not classified" },
    { icon: "sparkle", text: "8 proposed assignments are withdrawn" },
  ]);
  assert.deepEqual(
    consequences({ confirmed: 1, proposed: 1 }).map((line) => line.text),
    ["1 confirmed assignment becomes ", "1 proposed assignment is withdrawn"],
  );
  assert.deepEqual(consequences({ confirmed: 0, proposed: 0 }), [
    { icon: "info", text: "No source is assigned here; nothing else changes" },
  ]);
});
