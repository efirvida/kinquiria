import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { errorOf, type Harness, importBibliography, withHarness } from "./test-support.js";
import { VOCABULARY_TAXONOMY_METHODS } from "./vocabulary-taxonomy-methods.js";

/** Every key, at any depth, of a JSON-shaped value. */
function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value !== null && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]);
  return [];
}
const BANNED = [
  "version",
  "versions",
  "versionId",
  "current",
  "diff",
  "isNew",
  "unstable",
  "unstableOnly",
  "reassessment",
  "retiredIn",
];
/** No taxonomy result carries a version, a diff, an unstable count or a reassessment. */
const noVersions = (result: unknown) => {
  assert.equal(JSON.stringify(result).includes("overridden"), false);
  assert.deepEqual(
    keysOf(result).filter((k) => BANNED.includes(k)),
    [],
  );
};

/** Four sources added to the thesis library (the fixture has others): two on variable amplitude, one with constant amplitude too, one on ageing. */
async function seed({ call, fixture }: Harness): Promise<void> {
  const entries: [string, string][] = [
    ["variable amplitude, adhesive", "a1"],
    ["spectrum loading", "a2"],
    ["variable amplitude, constant amplitude", "a3"],
    ["ageing", "a4"],
  ];
  const bibtex = entries
    .map(
      ([keywords, key], i) =>
        `@article{${key},\n  title={Taxonomy seed ${i + 1}},\n  author={Researcher, Example},\n  year={202${i}},\n  doi={10.5555/taxonomy.${i + 1}},\n  keywords={${keywords}}\n}`,
    )
    .join("\n\n");
  writeFileSync(join(fixture.projectDir, "taxonomy.bib"), bibtex);
  await importBibliography(call, "taxonomy.bib", "thesis");
}

const theme = (label: string, extra: Record<string, unknown> = {}) => ({
  label,
  definition: `About ${label}`,
  includes: [],
  excludes: [],
  ...extra,
});

async function loading(h: Harness): Promise<void> {
  await h.call("vocabulary.concept.bind", {
    preferredLabel: "Spectrum",
    forms: ["spectrum loading", "variable amplitude"],
  });
  await h.call("taxonomy.theme.save", { theme: theme("Loading") });
  await h.call("taxonomy.theme.save", {
    theme: theme("Variable amplitude", {
      parentId: "loading",
      includes: ["variable amplitude"],
      excludes: ["constant amplitude"],
    }),
  });
}

test("a project with no taxonomy shows no themes and every source as not run", () =>
  withHarness(async (h) => {
    await seed(h);
    const got = await h.call("taxonomy.get", {});
    assert.deepEqual(got.history, []);
    assert.deepEqual(got.themes, []);
    assert.ok(got.summary.sources >= 4);
    assert.equal(got.summary.notRun, got.summary.sources);
    assert.deepEqual(await h.call("taxonomy.assign.run", {}), { examined: 0, proposed: 0 });
    noVersions(got);
  }));

test("saving themes appends to the log in the library file; reserved routes are always there", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      got.themes.map((t) => t.id),
      ["loading", "loading.variable-amplitude", "none", "other", "unclear"],
    );
    assert.deepEqual(
      got.themes.filter((t) => t.reserved).map((t) => t.id),
      ["none", "other", "unclear"],
    );
    assert.deepEqual(
      got.history.map((e) => [e.kind, e.themeId, e.what]),
      [
        ["taxonomy.theme.saved", "loading.variable-amplitude", "Created"],
        ["taxonomy.theme.saved", "loading", "Created"],
      ],
    );
    assert.match(got.history[0]?.by ?? "", /^human:/);
    assert.deepEqual(got.history[0]?.after?.includes, ["variable amplitude"]);
    assert.equal(got.history[0]?.before, undefined);
    assert.ok(h.events.some((e) => e.event === "taxonomy.changed"));
    const written = readFileSync(join(h.fixture.thesisRoot, "vocabulary/taxonomy.jsonl"), "utf8");
    assert.match(written, /taxonomy\.theme\.saved/);
    assert.doesNotMatch(written, /"version"/);
    noVersions(got);
    const one = await h.call("taxonomy.get", { themeId: "loading" });
    assert.deepEqual(
      one.history.map((e) => e.themeId),
      ["loading"],
    );
    assert.equal(errorOf(await h.raw("taxonomy.get", { themeId: "ghost" })).code, "not_found");
    assert.equal(
      errorOf(await h.raw("taxonomy.theme.save", { theme: theme("Other", { id: "other" }) })).code,
      "rejected",
    );
    assert.equal(
      errorOf(await h.raw("taxonomy.theme.save", { theme: theme("Ghost", { id: "ghost" }) })).code,
      "not_found",
    );
  }));

test("running assigns by keyword and concept, proposes only, and is safe to repeat", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const total = (await h.call("taxonomy.get", {})).summary.sources;
    // Saving a theme looks for its references, so its page has them from the start.
    assert.equal((await h.call("taxonomy.get", {})).summary.proposedOnly, 2);
    for (let again = 0; again < 2; again++)
      assert.deepEqual(
        { ...(await h.call("taxonomy.assign.run", {})) },
        { examined: total, proposed: 0 },
      );
    const got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      { ...got.themes.find((t) => t.id === "loading.variable-amplitude")?.counts },
      { confirmed: 0, proposed: 2 },
    );
    assert.equal(got.summary.proposedOnly, 2);
    assert.equal(got.summary.sources, total);
    assert.equal(got.summary.notClassified, total - 2);
    assert.equal(got.summary.notRun, 0);
    assert.equal(got.summary.confirmedInTheme, 0);
    const list = await h.call("taxonomy.theme.assignments", {
      themeId: "loading.variable-amplitude",
    });
    assert.deepEqual(
      list.assignments.map((a) => [a.state, a.origin]),
      [
        ["proposed", "rule"],
        ["proposed", "rule"],
      ],
    );
    assert.match(list.assignments[0]?.title ?? "", /Taxonomy seed/);
    assert.deepEqual(
      list.history.map((e) => e.what),
      ["Created"],
    );
    noVersions(list);
  }));

test("a person confirms; editing the taxonomy afterwards leaves assignments as they are", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    await h.call("taxonomy.assign.run", {});
    const theme1 = "loading.variable-amplitude";
    const { assignments } = await h.call("taxonomy.theme.assignments", { themeId: theme1 });
    const ref = assignments[0]?.sourceRef ?? "";
    assert.equal((await h.call("taxonomy.theme.assignments", { themeId: theme1 })).themeId, theme1);
    // A row names its source: title, year and first author, to be shown without a second request.
    assert.match(assignments[0]?.title ?? "", /^Taxonomy seed/);
    assert.equal(assignments[0]?.firstAuthor, "Example Researcher");
    assert.ok(assignments[0]?.year !== undefined);
    noVersions(await h.call("taxonomy.assign.confirm", { sourceRef: ref, themeId: theme1 }));
    await h.call("taxonomy.theme.save", { theme: theme("Ageing") });
    let got = await h.call("taxonomy.get", {});
    assert.equal(got.summary.confirmedInTheme, 1);
    assert.deepEqual(
      { ...got.themes.find((t) => t.id === theme1)?.counts },
      { confirmed: 1, proposed: 1 },
    );
    // Running again proposes nothing new for what is already there.
    assert.equal((await h.call("taxonomy.assign.run", {})).proposed, 0);
    got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      { ...got.themes.find((t) => t.id === theme1)?.counts },
      { confirmed: 1, proposed: 1 },
    );
    noVersions(got);
  }));

test("overriding and refusing: unknown theme and no taxonomy are rejected", () =>
  withHarness(async (h) => {
    await seed(h);
    assert.equal(
      errorOf(
        await h.raw("taxonomy.assign.confirm", { sourceRef: "thesis#S-0001", themeId: "other" }),
      ).code,
      "rejected",
    );
    await loading(h);
    assert.equal(
      errorOf(
        await h.raw("taxonomy.assign.override", { sourceRef: "thesis#S-0001", themeId: "nope" }),
      ).code,
      "rejected",
    );
    await h.call("taxonomy.assign.run", {});
    const { assignments } = await h.call("taxonomy.theme.assignments", {
      themeId: "loading.variable-amplitude",
    });
    const ref = assignments[0]?.sourceRef ?? "";
    await h.call("taxonomy.assign.confirm", {
      sourceRef: ref,
      themeId: "loading.variable-amplitude",
    });
    const inTheme = await h.call("taxonomy.reference", { ref });
    assert.deepEqual(
      inTheme.themes
        .map(({ id, state }) => [id, state])
        .filter(([, state]) => state === "confirmed"),
      [["loading.variable-amplitude", "confirmed"]],
    );
    assert.ok(!inTheme.others.some(({ id }) => id === "loading.variable-amplitude"));
    assert.ok(!inTheme.others.some(({ id }) => id === "unclear"), "only real themes");
    noVersions(
      await h.call("taxonomy.assign.override", {
        sourceRef: ref,
        themeId: "unclear",
        fromThemeId: "loading.variable-amplitude",
      }),
    );
    const left = await h.call("taxonomy.theme.assignments", {
      themeId: "loading.variable-amplitude",
    });
    assert.equal(
      left.assignments.some((a) => a.sourceRef === ref),
      false,
    );
    const got = await h.call("taxonomy.get", {});
    assert.equal(got.summary.confirmedToReserved, 1);
    assert.equal(
      errorOf(await h.raw("taxonomy.theme.assignments", { themeId: "nope" })).code,
      "not_found",
    );
  }));

test("the dock gets the forms of includes and excludes with their source counts", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const got = await h.call("taxonomy.get", {});
    const va = got.themes.find((t) => t.id === "loading.variable-amplitude");
    assert.equal(va?.includeForms.length, 1);
    assert.equal(va?.includeForms[0]?.entry, "variable amplitude");
    assert.equal(va?.includeForms[0]?.kind, "concept");
    assert.equal(va?.includeForms[0]?.label, "Spectrum");
    assert.equal(va?.includeForms[0]?.sources, 3);
    assert.equal(va?.excludeForms[0]?.kind, "keyword");
    assert.equal(va?.excludeForms[0]?.label, "constant amplitude");
    assert.ok((va?.excludeForms[0]?.sources ?? 0) >= 1);
    assert.deepEqual(got.themes.find((t) => t.id === "loading")?.includeForms, []);
  }));

test("the history names what each edit gained and lost, with the theme before and after", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    await h.call("taxonomy.theme.save", {
      theme: theme("Variable amplitude", {
        id: "loading.variable-amplitude",
        parentId: "loading",
        includes: ["spectrum loading"],
        excludes: [],
      }),
      note: "Spectrum instead",
    });
    const { history } = await h.call("taxonomy.get", { themeId: "loading.variable-amplitude" });
    assert.deepEqual(
      history.map((e) => [e.what, e.note]),
      [
        ["Includes changed, Excludes changed", "Spectrum instead"],
        ["Created", undefined],
      ],
    );
    assert.deepEqual(history[0]?.before?.includes, ["variable amplitude"]);
    assert.deepEqual(history[0]?.before?.excludes, ["constant amplitude"]);
    assert.deepEqual(history[0]?.after?.includes, ["spectrum loading"]);
    assert.deepEqual(history[0]?.after?.excludes, []);
  }));

test("moving a theme appends to the log and taxonomy.get returns the new order", () =>
  withHarness(async (h) => {
    await h.call("taxonomy.theme.save", { theme: theme("Alpha") });
    await h.call("taxonomy.theme.save", { theme: theme("Beta") });
    h.events.length = 0;
    assert.deepEqual(
      { ...(await h.call("taxonomy.theme.move", { themeId: "beta", direction: "up" })) },
      {},
    );
    assert.ok(h.events.some((e) => e.event === "taxonomy.changed"));
    const got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      got.themes.filter((t) => !t.reserved).map((t) => t.id),
      ["beta", "alpha"],
    );
    assert.deepEqual(
      got.history.map((e) => [e.kind, e.themeId, e.what]),
      [
        ["taxonomy.theme.moved", "beta", "Moved up"],
        ["taxonomy.theme.saved", "beta", "Created"],
        ["taxonomy.theme.saved", "alpha", "Created"],
      ],
    );
    assert.match(got.history[0]?.by ?? "", /^human:/);
    const edge = errorOf(await h.raw("taxonomy.theme.move", { themeId: "beta", direction: "up" }));
    assert.equal(edge.code, "at_edge");
    assert.equal(
      errorOf(await h.raw("taxonomy.theme.move", { themeId: "other", direction: "down" })).code,
      "reserved_theme",
    );
    assert.equal(
      errorOf(await h.raw("taxonomy.theme.move", { themeId: "ghost", direction: "down" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await h.raw("taxonomy.theme.move", { themeId: "beta", direction: "left" })).code,
      "invalid_params",
    );
    assert.equal((await h.call("taxonomy.get", {})).history.length, 3);
  }));

test("deleting a theme previews the counts, then logs the deletion", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    await h.call("taxonomy.assign.run", {});
    const id = "loading.variable-amplitude";
    const { assignments } = await h.call("taxonomy.theme.assignments", { themeId: id });
    await h.call("taxonomy.assign.confirm", {
      sourceRef: assignments[0]?.sourceRef ?? "",
      themeId: id,
    });
    const preview = await h.call("taxonomy.theme.delete.preview", { themeId: id });
    assert.deepEqual({ ...preview }, { themeId: id, confirmed: 1, proposed: 1, children: 0 });
    assert.equal(assignments[0]?.matches, "Spectrum");
    // Two themes were saved, and the person's confirmation is a line too.
    assert.equal((await h.call("taxonomy.get", {})).history.length, 3);
    const done = await h.call("taxonomy.theme.delete", { themeId: id });
    assert.deepEqual({ ...done }, { themeId: id, confirmed: 1, proposed: 1, children: 0 });
    const got = await h.call("taxonomy.get", {});
    assert.deepEqual(got.history.map((e) => [e.kind, e.themeId, e.what]).slice(0, 1), [
      ["taxonomy.theme.deleted", id, "Deleted"],
    ]);
    assert.deepEqual(got.history[0]?.before?.includes, ["variable amplitude"]);
    assert.equal(got.history[0]?.after, undefined);
    assert.equal(
      got.themes.some((t) => t.id === id),
      false,
    );
    assert.equal(got.summary.confirmedInTheme, 0);
    // The log still answers for the deleted theme.
    assert.equal((await h.call("taxonomy.get", { themeId: id })).history.length, 3);
    assert.equal(
      errorOf(await h.raw("taxonomy.theme.assignments", { themeId: id })).code,
      "not_found",
    );
    noVersions(preview);
    noVersions(done);
    noVersions(got);
  }));

test("a reserved route and an unknown theme are not deleted; a deleted parent frees its themes, and undo brings it back", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    for (const method of ["taxonomy.theme.delete", "taxonomy.theme.delete.preview"] as const) {
      assert.equal(errorOf(await h.raw(method, { themeId: "unclear" })).code, "reserved_theme");
      assert.equal(errorOf(await h.raw(method, { themeId: "ghost" })).code, "not_found");
    }
    const before = await h.call("taxonomy.get", {});
    assert.equal(before.history.length, 2);
    const preview = await h.call("taxonomy.theme.delete.preview", { themeId: "loading" });
    assert.equal(preview.children, 1);
    await h.call("taxonomy.theme.delete", { themeId: "loading" });
    const after = await h.call("taxonomy.get", {});
    assert.deepEqual(
      after.themes.filter((t) => !t.reserved).map((t) => t.parentId),
      [undefined],
    );
    await h.call("taxonomy.undo", { changes: 1 });
    assert.deepEqual(await h.call("taxonomy.get", {}), before);
    assert.equal(errorOf(await h.raw("taxonomy.undo", { changes: 50 })).code, "rejected");
  }));

test("a library file written with versions is still read, and the answer carries no version", () =>
  withHarness(async (h) => {
    await seed(h);
    const ref =
      (await h.call("library.sources", { libraryId: "thesis" })).rows[0]?.qualifiedRef ?? "";
    const file = join(h.fixture.thesisRoot, "vocabulary/taxonomy.jsonl");
    const t = (id: string) => ({
      id,
      label: id,
      definition: `About ${id}`,
      includes: [],
      excludes: [],
    });
    const ts = "2026-01-01T00:00:00Z";
    mkdirSync(join(h.fixture.thesisRoot, "vocabulary"), { recursive: true });
    writeFileSync(
      file,
      `${[
        {
          type: "taxonomy.version.proposed",
          version: 1,
          themes: [t("old")],
          proposedBy: "human:ada",
          ts,
        },
        { type: "taxonomy.version.approved", version: 1, approvedBy: "human:ada", ts },
        {
          type: "taxonomy.assigned",
          ref,
          themeId: "old",
          origin: "rule",
          version: 1,
          by: "procedure:x",
          ts,
        },
      ]
        .map((r) => JSON.stringify(r))
        .join("\n")}\n`,
    );
    const got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      got.themes.filter((x) => !x.reserved).map((x) => x.id),
      ["old"],
    );
    assert.deepEqual(
      got.history.map((e) => [e.themeId, e.what, e.by]),
      [["old", "Created", "human:ada"]],
    );
    assert.equal(got.themes.find((x) => x.id === "old")?.counts.proposed, 1);
    noVersions(got);
    await h.call("taxonomy.theme.save", { theme: theme("New") });
    assert.equal((await h.call("taxonomy.get", {})).history.length, 2);
    assert.doesNotMatch(readFileSync(file, "utf8").split("\n").slice(3).join("\n"), /"version"/);
  }));

test("taxonomy.assign.add puts a source under a theme, confirmed by a person; again is a no-op", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const theme1 = "loading.variable-amplitude";
    const ref =
      (await h.call("library.sources", { libraryId: "thesis" })).rows[0]?.qualifiedRef ?? "";
    h.events.length = 0;
    const first = await h.call("taxonomy.assign.add", { ref, themeId: theme1 });
    assert.deepEqual({ ...first }, { added: true });
    assert.ok(h.events.some((e) => e.event === "taxonomy.changed"));
    const list = await h.call("taxonomy.theme.assignments", { themeId: theme1 });
    const mine = list.assignments.find((a) => a.sourceRef === ref);
    assert.deepEqual([mine?.state, mine?.origin], ["confirmed", "person"]);
    assert.match(mine?.by ?? "", /^human:/);
    assert.ok((mine?.ts ?? "") !== "");
    assert.deepEqual({ ...list.counts }, { confirmed: 1, proposed: 2 });
    assert.deepEqual(
      { ...(await h.call("taxonomy.get", {})).themes.find((t) => t.id === theme1)?.counts },
      { confirmed: 1, proposed: 2 },
    );
    h.events.length = 0;
    assert.deepEqual(
      { ...(await h.call("taxonomy.assign.add", { ref, themeId: theme1 })) },
      { added: false },
    );
    assert.equal(
      h.events.some((e) => e.event === "taxonomy.changed"),
      false,
    );
    noVersions(first);
    // Refusals.
    assert.equal(
      errorOf(await h.raw("taxonomy.assign.add", { ref, themeId: "ghost" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await h.raw("taxonomy.assign.add", { ref: "thesis#S-9999", themeId: theme1 })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await h.raw("taxonomy.assign.add", { ref, themeId: theme1, libraryId: "lab-shared" }))
        .code,
      "read_only_library",
    );
  }));

test("the protocol knows two assignment states only; a move confirms the source in the new theme", () =>
  withHarness(async (h) => {
    const row = {
      sourceRef: "thesis#S-1",
      title: "T",
      origin: "person",
      by: "human:ada",
      ts: "2026-01-01T00:00:00Z",
    };
    const problems = (state: string) => {
      const found: string[] = [];
      VOCABULARY_TAXONOMY_METHODS["taxonomy.theme.assignments"].result.check(
        {
          themeId: "a",
          assignments: [{ ...row, state }],
          counts: { confirmed: 0, proposed: 0 },
          history: [],
        },
        "result",
        found,
      );
      return found;
    };
    assert.deepEqual(problems("confirmed"), []);
    assert.deepEqual(problems("proposed"), []);
    assert.equal(problems("overridden").length, 1);
    assert.equal(problems("unstable").length, 1);
    await seed(h);
    await loading(h);
    await h.call("taxonomy.assign.run", {});
    const id = "loading.variable-amplitude";
    const ref =
      (await h.call("taxonomy.theme.assignments", { themeId: id })).assignments[0]?.sourceRef ?? "";
    await h.call("taxonomy.assign.override", {
      sourceRef: ref,
      themeId: "loading",
      fromThemeId: id,
    });
    const into = await h.call("taxonomy.theme.assignments", { themeId: "loading" });
    const mine = into.assignments.find((a) => a.sourceRef === ref);
    assert.deepEqual([mine?.state, mine?.origin], ["confirmed", "person"]);
    assert.match(mine?.by ?? "", /^human:/);
    const left = await h.call("taxonomy.theme.assignments", { themeId: id });
    assert.equal(
      left.assignments.some((a) => a.sourceRef === ref),
      false,
    );
    assert.deepEqual({ ...left.counts }, { confirmed: 0, proposed: 1 });
    // Running again does not bring the source back to the theme it left.
    assert.equal((await h.call("taxonomy.assign.run", {})).proposed, 0);
    noVersions(into);
    noVersions(await h.call("taxonomy.get", {}));
  }));

test("adding two sources by hand shows one 'Added 2 sources by hand' entry, with who and when", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const id = "loading.variable-amplitude";
    const rows = (await h.call("library.sources", { libraryId: "thesis" })).rows;
    const [a, b] = [rows[0], rows[1]];
    await h.call("taxonomy.assign.add", { ref: a?.qualifiedRef ?? "", themeId: id });
    const one = (await h.call("taxonomy.theme.assignments", { themeId: id })).history[0];
    assert.equal(one?.what, `Added ${a?.title} by hand`);
    await h.call("taxonomy.assign.add", { ref: b?.qualifiedRef ?? "", themeId: id });
    for (const history of [
      (await h.call("taxonomy.theme.assignments", { themeId: id })).history,
      (await h.call("taxonomy.get", { themeId: id })).history,
      (await h.call("taxonomy.get", {})).history,
    ]) {
      const entry = history[0];
      assert.deepEqual(
        [entry?.kind, entry?.what, entry?.count, entry?.themeId],
        ["taxonomy.assign.added", "Added 2 sources by hand", 2, id],
      );
      assert.match(entry?.by ?? "", /^human:/);
      assert.ok((entry?.ts ?? "") !== "");
      assert.deepEqual(entry?.sourceRefs, [b?.qualifiedRef, a?.qualifiedRef]);
    }
    // The lines stay one per source.
    const file = readFileSync(join(h.fixture.thesisRoot, "vocabulary/taxonomy.jsonl"), "utf8");
    assert.equal(file.split("\n").filter((l) => l.includes('"taxonomy.added"')).length, 2);
  }));

test("a person's add is a history entry: removing it from the log fails this test", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const id = "loading.variable-amplitude";
    const ref =
      (await h.call("library.sources", { libraryId: "thesis" })).rows[0]?.qualifiedRef ?? "";
    const before = (await h.call("taxonomy.get", { themeId: id })).history.length;
    await h.call("taxonomy.assign.add", { ref, themeId: id });
    const after = (await h.call("taxonomy.get", { themeId: id })).history;
    assert.equal(after.length, before + 1);
    assert.equal(after[0]?.kind, "taxonomy.assign.added");
  }));

test("a rejected or repeated add writes nothing and leaves the history as it was", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const id = "loading.variable-amplitude";
    const ref =
      (await h.call("library.sources", { libraryId: "thesis" })).rows[0]?.qualifiedRef ?? "";
    await h.call("taxonomy.assign.add", { ref, themeId: id });
    const before = (await h.call("taxonomy.get", {})).history;
    await h.call("taxonomy.assign.add", { ref, themeId: id });
    await h.raw("taxonomy.assign.add", { ref, themeId: "ghost" });
    await h.raw("taxonomy.assign.add", { ref: "thesis#S-9999", themeId: id });
    await h.raw("taxonomy.assign.add", { ref, themeId: id, libraryId: "lab-shared" });
    assert.deepEqual((await h.call("taxonomy.get", {})).history, before);
  }));

test("confirming and moving are history entries, worded with titles and theme names", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    await h.call("taxonomy.assign.run", {});
    const id = "loading.variable-amplitude";
    const list = (await h.call("taxonomy.theme.assignments", { themeId: id })).assignments;
    const [x, y] = [list[0], list[1]];
    await h.call("taxonomy.assign.confirm", { sourceRef: x?.sourceRef ?? "", themeId: id });
    assert.equal(
      (await h.call("taxonomy.get", { themeId: id })).history[0]?.what,
      `Confirmed ${x?.title}`,
    );
    await h.call("taxonomy.assign.confirm", { sourceRef: y?.sourceRef ?? "", themeId: id });
    const confirmed = (await h.call("taxonomy.get", { themeId: id })).history[0];
    assert.deepEqual([confirmed?.what, confirmed?.count], ["Confirmed 2 proposals", 2]);
    await h.call("taxonomy.assign.override", {
      sourceRef: x?.sourceRef ?? "",
      themeId: "loading",
      fromThemeId: id,
    });
    for (const themeId of ["loading", id]) {
      const moved = (await h.call("taxonomy.get", { themeId })).history[0];
      assert.deepEqual(
        [moved?.kind, moved?.what, moved?.themeId, moved?.fromThemeId],
        [
          "taxonomy.assign.moved",
          `Moved ${x?.title} from Variable amplitude to Loading`,
          "loading",
          id,
        ],
      );
    }
  }));
