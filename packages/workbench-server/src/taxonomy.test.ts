import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { errorOf, type Harness, withHarness } from "./test-support.js";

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
  await call("library.importFile", { path: "taxonomy.bib", libraryId: "thesis" });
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
    assert.deepEqual(got.versions, []);
    assert.deepEqual(got.themes, []);
    assert.ok(got.summary.sources >= 4);
    assert.equal(got.summary.notRun, got.summary.sources);
    assert.deepEqual(await h.call("taxonomy.assign.run", {}), { examined: 0, proposed: 0 });
  }));

test("saving themes writes versions to the project file; reserved routes are in every version", () =>
  withHarness(async (h) => {
    await seed(h);
    await loading(h);
    const got = await h.call("taxonomy.get", {});
    assert.equal(got.current, 2);
    assert.deepEqual(
      got.versions.map((v) => [v.version, v.current, v.themeCount]),
      [
        [2, true, 2],
        [1, false, 1],
      ],
    );
    assert.deepEqual(
      got.themes.map((t) => t.id),
      ["loading", "loading.variable-amplitude", "none", "other", "unclear"],
    );
    assert.deepEqual(
      got.themes.filter((t) => t.reserved).map((t) => t.id),
      ["none", "other", "unclear"],
    );
    assert.equal(got.themes.find((t) => t.id === "loading.variable-amplitude")?.isNew, true);
    assert.deepEqual(got.diff?.added, ["loading.variable-amplitude"]);
    assert.match(got.approvedBy ?? "", /^human:/);
    assert.ok(h.events.some((e) => e.event === "taxonomy.changed"));
    assert.match(
      readFileSync(join(h.fixture.projectDir, "vocabulary/taxonomy.jsonl"), "utf8"),
      /taxonomy\.version\.approved/,
    );
    const old = await h.call("taxonomy.get", { versionId: 1 });
    assert.deepEqual(
      old.themes.filter((t) => !t.reserved).map((t) => t.id),
      ["loading"],
    );
    assert.equal(errorOf(await h.raw("taxonomy.get", { versionId: 9 })).code, "not_found");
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
    const first = await h.call("taxonomy.assign.run", {});
    assert.deepEqual({ ...first }, { version: 2, examined: total, proposed: 2 });
    assert.deepEqual(
      { ...(await h.call("taxonomy.assign.run", {})) },
      { version: 2, examined: total, proposed: 0 },
    );
    const got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      { ...got.themes.find((t) => t.id === "loading.variable-amplitude")?.counts },
      { confirmed: 0, proposed: 2, unstable: 0 },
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
      list.assignments.map((a) => [a.state, a.origin, a.version]),
      [
        ["proposed", "rule", 2],
        ["proposed", "rule", 2],
      ],
    );
    assert.match(list.assignments[0]?.title ?? "", /Taxonomy seed/);
    assert.deepEqual(
      list.history.map((e) => e.what),
      ["Created"],
    );
  }));

test("a person confirms; a new version makes the rest need reassessment and the confirmation re-pins", () =>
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
    await h.call("taxonomy.assign.confirm", { sourceRef: ref, themeId: theme1 });
    await h.call("taxonomy.theme.save", { theme: theme("Ageing") });
    let got = await h.call("taxonomy.get", {});
    assert.equal(got.current, 3);
    assert.deepEqual(got.summary.reassessment, { total: 2, byVersion: [{ version: 2, count: 2 }] });
    assert.equal(got.summary.confirmedInTheme, 0);
    assert.deepEqual(
      { ...got.themes.find((t) => t.id === theme1)?.counts },
      { confirmed: 0, proposed: 0, unstable: 2 },
    );
    await h.call("taxonomy.assign.confirm", { sourceRef: ref, themeId: theme1 });
    got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      { ...got.themes.find((t) => t.id === theme1)?.counts },
      { confirmed: 1, proposed: 0, unstable: 1 },
    );
    assert.equal(got.summary.reassessment.total, 1);
    // Running again under v3 proposes the other one afresh: it is no longer unstable.
    assert.equal((await h.call("taxonomy.assign.run", {})).proposed, 1);
    got = await h.call("taxonomy.get", {});
    assert.deepEqual(
      { ...got.themes.find((t) => t.id === theme1)?.counts },
      { confirmed: 1, proposed: 1, unstable: 0 },
    );
  }));

test("overriding and refusing: unknown theme and no version are rejected", () =>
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
    await h.call("taxonomy.assign.override", {
      sourceRef: ref,
      themeId: "unclear",
      fromThemeId: "loading.variable-amplitude",
    });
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
