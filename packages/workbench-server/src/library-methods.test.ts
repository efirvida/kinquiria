import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { readProject, writeProject } from "@kinquiria/harness";
import {
  admitImport,
  createLibrary,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  registerLibrary,
} from "@kinquiria/library";
import { createLibraryService } from "./library-service.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, importBibliography, withHarness } from "./test-support.js";

test("library.libraries lists the path with its policy, the registry and no default library", () =>
  withHarness(async ({ call }) => {
    const result = await call("library.libraries", {});
    assert.equal(result.defaultUnnamed, false);
    assert.deepEqual(
      result.path.map((x) => [x.id, x.name, x.status, x.sourceCount, x.policy]),
      [
        ["thesis", "Thesis", "ok", 12, undefined],
        ["lab-shared", "Lab shared", "ok", 6, { read_only: true }],
      ],
    );
    assert.deepEqual(
      result.registered.map((x) => x.id),
      ["thesis", "lab-shared"],
    );
  }));

test("YAML selection retains unavailable IDs and ignores stale legacy after conversion", () =>
  withHarness(async ({ call, fixture }) => {
    const { writeFileSync } = await import("node:fs");
    const descriptor = defined(readProject(fixture.projectDir));
    writeProject(fixture.projectDir, {
      ...descriptor,
      libraries: [
        defined(defined(descriptor.libraries)[0]),
        { id: "ghost", root: "absent" },
        defined(defined(descriptor.libraries)[1]),
      ],
    });
    const legacy = layoutPath(fixture.projectDir, "librarySelection");
    const stale = JSON.stringify({ resolution: ["thesis"] });
    writeFileSync(legacy, stale);
    const listed = await call("library.libraries", {});
    assert.deepEqual(
      listed.path.map((x) => x.id),
      ["thesis", "ghost", "lab-shared"],
    );
    assert.equal(listed.path[1]?.status, "missing");
    await call("library.path.save", { resolution: listed.path.map((x) => x.id) });
    assert.equal(readFileSync(legacy, "utf8"), stale);
    assert.deepEqual(
      readProject(fixture.projectDir)?.libraries?.map((l) => l.id),
      ["thesis", "ghost", "lab-shared"],
    );
  }));

test("library.libraries rejects params", () =>
  withHarness(async ({ raw }) => {
    assert.equal(errorOf(await raw("library.libraries", { x: 1 })).code, "invalid_params");
  }));

test("library.sources keeps path order, then catalogue order, and derives pdf and searchable", () =>
  withHarness(async ({ call }) => {
    const all = await call("library.sources", {});
    assert.equal(all.total, 18);
    assert.deepEqual(
      all.rows
        .slice(0, 2)
        .concat(all.rows.slice(12, 13))
        .map((x) => x.qualifiedRef),
      ["thesis:S-0001", "thesis:S-0002", "lab-shared:S-0001"],
    );
    const first = all.rows[0];
    assert.deepEqual(first, {
      qualifiedRef: "thesis:S-0001",
      libraryId: "thesis",
      libraryName: "Thesis",
      sourceId: "S-0001",
      // The key of the .bib the fixture was imported with (M1 of Phase M).
      citeKey: "adaptive",
      title: "Adaptive mesh refinement for wave propagation",
      firstAuthor: "Ada Lovelace",
      authorCount: 1,
      year: 2019,
      venue: "Journal of Meshes",
      pdf: "attached",
      searchable: "full_text",
      importedFrom: "fixture.bib",
      added: "2026-10-25T12:00:00.000Z",
      workKind: "article",
      attachments: [{ kind: "pdf" }],
    });
    const thesis = all.rows.slice(0, 12);
    assert.deepEqual(
      thesis.map((x) => x.pdf),
      [..."aaaannnnnnnn"].map((c) => (c === "a" ? "attached" : "none")),
    );
    assert.deepEqual(
      thesis.map((x) => x.attachments.length),
      [..."aaaannnnnnnn"].map((c) => (c === "a" ? 1 : 0)),
    );
    assert.deepEqual(
      thesis.map((x) => x.searchable),
      [
        ...Array(4).fill("full_text"),
        ...Array(4).fill("abstract_only"),
        ...Array(4).fill("not_indexed"),
      ],
    );
    assert.equal(thesis[11]?.year, undefined);
  }));

test("library.sources filters by library and text and pages", () =>
  withHarness(async ({ call, raw }) => {
    assert.equal((await call("library.sources", { libraryId: "lab-shared" })).total, 6);
    const galerkin = await call("library.sources", { filter: "GALERKIN" });
    assert.deepEqual(
      galerkin.rows.map((x) => x.qualifiedRef),
      ["thesis:S-0002", "lab-shared:S-0002"],
    );
    const page = await call("library.sources", { offset: 5, limit: 2 });
    assert.equal(page.total, 18);
    assert.deepEqual(
      page.rows.map((x) => x.qualifiedRef),
      ["thesis:S-0006", "thesis:S-0007"],
    );
    assert.equal((await call("library.sources", { filter: "no such thing" })).total, 0);
    // The words of an abstract find it when they are asked for, after those that are named so.
    const all = await call("library.sources", {});
    const [some] = all.rows.filter(({ searchable }) => searchable === "abstract_only");
    const detail = await call("library.source", { qualifiedRef: some?.qualifiedRef ?? "" });
    const names = all.rows.map(({ title }) => title.toLowerCase()).join(" ");
    const word = (detail.metadata.abstract ?? "")
      .toLowerCase()
      .split(/[^a-z]+/)
      .find((one) => one.length > 3 && !names.includes(one));
    assert.ok(word);
    assert.equal((await call("library.sources", { filter: word })).total, 0);
    const inside = await call("library.sources", { filter: word, inAbstracts: true });
    assert.ok(inside.rows.some(({ qualifiedRef }) => qualifiedRef === some?.qualifiedRef));
    // Those that are named so come first.
    const [first] = (await call("library.sources", { filter: "galerkin", inAbstracts: true })).rows;
    assert.deepEqual(first, galerkin.rows[0]);
    // As a person remembers it: some words of the title, in any order, and the year.
    const [known] = galerkin.rows;
    const remembered = [known?.year, ...(known?.title ?? "").split(" ").reverse()].join("  ");
    assert.equal((await call("library.sources", { filter: remembered })).total, 2);
    assert.equal((await call("library.sources", { filter: "galerkin 1066" })).total, 0);
    for (const params of [
      { limit: 0 },
      { limit: 501 },
      { offset: -1 },
      { limit: 1.5 },
      { libraryId: 3 },
      { bogus: 1 },
    ])
      assert.equal(
        errorOf(await raw("library.sources", params)).code,
        "invalid_params",
        JSON.stringify(params),
      );
    assert.equal(errorOf(await raw("library.sources", { libraryId: "nope" })).code, "not_found");
  }));

test("library.sources includes raw keywords only when requested", () =>
  withHarness(async ({ call, raw }) => {
    const plain = await call("library.sources", { libraryId: "thesis", limit: 1 });
    assert.equal(Object.hasOwn(defined(plain.rows[0]), "keywords"), false);

    const included = await call("library.sources", {
      libraryId: "thesis",
      limit: 1,
      includeKeywords: true,
    } as never);
    const row = included.rows[0] as { keywords?: string[] } | undefined;
    assert.deepEqual(row?.keywords?.slice().sort(), ["meshes", "solvers"]);
    assert.equal(
      errorOf(await raw("library.sources", { includeKeywords: "yes" })).code,
      "invalid_params",
    );
  }));

test("library.source returns the metadata, the stored full text and the provenance", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    assert.equal(detail.searchable, "full_text");
    assert.equal(detail.metadata.title, "Adaptive mesh refinement for wave propagation");
    assert.deepEqual(detail.metadata.authors, ["Ada Lovelace"]);
    assert.equal(detail.metadata.venue, "Journal of Meshes");
    assert.equal(detail.metadata.year, 2019);
    assert.deepEqual(detail.metadata.keywords.slice().sort(), ["meshes", "solvers"]);
    assert.ok(
      detail.metadata.identifiers.some((x) => x.scheme === "doi" && x.value === "10.5555/thesis.1"),
    );
    assert.match(detail.fullText?.byteHash ?? "", /^sha256:[0-9a-f]{64}$/);
    assert.ok((detail.fullText?.bytes ?? 0) > 100);
    assert.equal(detail.fullText?.retrievedFrom, "papers/thesis-1.pdf");
    assert.equal(detail.fullText?.importedAt, "2026-10-25T12:00:00.000Z");
    assert.equal(detail.provenance.sourceId, "S-0001");
    assert.ok(detail.provenance.importIds.includes("I-0001"));
    assert.ok(detail.provenance.versions.length >= 2);

    const abstractOnly = await call("library.source", { qualifiedRef: "thesis:S-0005" });
    assert.equal(abstractOnly.fullText, null);
    assert.equal(abstractOnly.searchable, "abstract_only");
    assert.match(abstractOnly.metadata.abstract ?? "", /a posteriori error estimates/);
    const bare = await call("library.source", { qualifiedRef: "lab-shared:S-0003" });
    assert.equal(bare.searchable, "not_indexed");
    assert.equal(bare.metadata.abstract, undefined);

    assert.equal(
      errorOf(await raw("library.source", { qualifiedRef: "thesis:S-9999" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("library.source", { qualifiedRef: "nolibrary:S-0001" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("library.source", { qualifiedRef: "garbage" })).code,
      "invalid_params",
    );
    assert.equal(errorOf(await raw("library.source", {})).code, "invalid_params");
    assert.ok(existsSync(fixture.thesisRoot));
  }));

test("library.path.save writes the order and policies, validates, and leaves a refused path alone", () =>
  withHarness(async ({ call, raw, fixture, events }) => {
    const saved = await call("library.path.save", {
      resolution: ["lab-shared", "thesis"],
      policies: { "lab-shared": { read_only: true }, thesis: { share: "never" } },
    });
    assert.deepEqual(
      saved.path.map((x) => x.id),
      ["lab-shared", "thesis"],
    );
    assert.deepEqual(saved.path[1]?.policy, { share: "never" });
    const file = layoutPath(fixture.projectDir, "projectFile");
    const written = readFileSync(file, "utf8");
    assert.deepEqual(
      readProject(fixture.projectDir)?.libraries?.map((l) => l.id),
      ["lab-shared", "thesis"],
    );
    assert.equal(existsSync(layoutPath(fixture.projectDir, "librarySelection")), false);
    assert.equal((await call("library.sources", {})).rows[0]?.qualifiedRef, "lab-shared:S-0001");
    const announced = events.filter((e) => e.event === "library.changed");
    assert.deepEqual(announced, [{ event: "library.changed", data: { libraryId: "lab-shared" } }]);
    const descriptor = readFileSync(layoutPath(fixture.projectDir, "projectFile"), "utf8");
    for (const params of [
      { resolution: ["thesis", "thesis"] },
      { resolution: ["Bad Id"] },
      { resolution: ["thesis"], policies: { "../x": {} } },
    ])
      assert.equal(
        errorOf(await raw("library.path.save", params)).code,
        "rejected",
        JSON.stringify(params),
      );
    assert.equal(
      errorOf(
        await raw("library.path.save", {
          resolution: ["thesis"],
          policies: { thesis: { share: "everyone" } },
        }),
      ).code,
      "invalid_params",
    );
    assert.equal(
      errorOf(await raw("library.path.save", { resolution: "thesis" })).code,
      "invalid_params",
    );
    assert.equal(
      errorOf(await raw("library.path.save", { resolution: [], extra: true })).code,
      "invalid_params",
    );
    assert.equal(readFileSync(file, "utf8"), written);
    assert.equal(readFileSync(layoutPath(fixture.projectDir, "projectFile"), "utf8"), descriptor);
    assert.deepEqual(
      events.filter((e) => e.event === "library.changed"),
      announced,
      "refused path saves neither change stored data nor announce another mutation",
    );
  }));

test("library.create, register and unregister work on files inside the project and delete nothing", () =>
  withHarness(async ({ call, raw, fixture, events }) => {
    const created = await call("library.create", {
      id: "scratch",
      name: "Scratch",
      root: "libs/scratch",
    });
    assert.deepEqual(created, {
      id: "scratch",
      name: "Scratch",
      root: join(fixture.projectDir, "libs/scratch"),
    });
    assert.ok(existsSync(join(fixture.projectDir, "libs/scratch/library.json")));
    assert.equal((await call("library.libraries", {})).registered.length, 2);

    assert.deepEqual(await call("library.register", { root: "libs/scratch" }), {
      id: "scratch",
      name: "Scratch",
    });
    const listed = await call("library.libraries", {});
    assert.deepEqual(
      listed.registered.map((x) => x.id),
      ["thesis", "lab-shared", "scratch"],
    );
    assert.deepEqual(
      listed.path.map((x) => x.id),
      ["thesis", "lab-shared"],
    );

    assert.deepEqual(await call("library.unregister", { id: "scratch" }), { id: "scratch" });
    assert.deepEqual(
      (await call("library.libraries", {})).registered.map((x) => x.id),
      ["thesis", "lab-shared"],
    );
    assert.ok(existsSync(join(fixture.projectDir, "libs/scratch/library.json")));
    assert.deepEqual(await call("library.unregister", { id: "scratch" }), { id: "scratch" });

    assert.deepEqual(
      events.filter((e) => e.event === "library.changed").map((e) => e.data),
      [{ libraryId: "scratch" }, { libraryId: "scratch" }, { libraryId: "scratch" }],
    );

    // Refusals: id already used, a root outside the project, nothing to register, a bad id.
    assert.equal(
      errorOf(await raw("library.create", { id: "scratch", name: "Again", root: "libs/scratch" }))
        .code,
      "rejected",
    );
    assert.equal(
      errorOf(await raw("library.create", { id: "outside", name: "Out", root: "../outside" })).code,
      "rejected",
    );
    assert.equal(errorOf(await raw("library.register", { root: "libs/missing" })).code, "rejected");
    assert.equal(
      errorOf(await raw("library.create", { id: "Bad Id", name: "Bad", root: "libs/bad" })).code,
      "rejected",
    );
    assert.equal(errorOf(await raw("library.create", { id: "x" })).code, "invalid_params");
    // Only a name is needed: the id is made from it, unique, and the folder is in the shared home of libraries.
    const first = await call("library.create", { name: "Tesis de maestría" });
    assert.equal(first.id, "tesis-de-maestria");
    assert.equal(first.root, join(fixture.projectDir, "..", "user-data", "libraries", first.id));
    assert.ok(existsSync(join(first.root, "library.json")));
    const second = await call("library.create", { name: "Tesis de maestría" });
    assert.equal(second.id, "tesis-de-maestria-2");
    assert.notEqual(second.root, first.root);
    // The folder is outside the project yet usable: it is registered, listed and openable.
    await call("library.register", { root: first.root });
    assert.ok(
      (await call("library.libraries", {})).registered.some(
        (x) => x.id === first.id && x.status === "ok",
      ),
    );
    assert.equal(errorOf(await raw("library.unregister", { id: 5 })).code, "invalid_params");
    assert.equal(existsSync(join(fixture.projectDir, "..", "outside")), false);
  }));

test("library.rename needs confirmed: true and keeps the id", () =>
  withHarness(async ({ call, raw, events }) => {
    const refused = errorOf(await raw("library.rename", { id: "thesis", name: "PhD" }));
    assert.equal(refused.code, "confirmation_required");
    assert.equal(
      errorOf(await raw("library.rename", { id: "thesis", name: "PhD", confirmed: false })).code,
      "confirmation_required",
    );
    assert.equal((await call("library.libraries", {})).path[0]?.name, "Thesis");
    assert.deepEqual(await call("library.rename", { id: "thesis", name: "PhD", confirmed: true }), {
      id: "thesis",
      name: "PhD",
    });
    const after = await call("library.libraries", {});
    assert.deepEqual([after.path[0]?.id, after.path[0]?.name], ["thesis", "PhD"]);
    assert.deepEqual(
      events.filter((e) => e.event === "library.changed").map((e) => e.data),
      [{ libraryId: "thesis" }],
    );
    assert.equal(
      errorOf(await raw("library.rename", { id: "nope", name: "X", confirmed: true })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("library.rename", { id: "thesis", name: "  ", confirmed: true })).code,
      "invalid_params",
    );
  }));

test("library.retrieve searches the stored full texts across the path", () =>
  withHarness(async ({ call, raw }) => {
    const found = await call("library.retrieve", { query: "wave propagation" });
    assert.equal(found.status, "ok");
    assert.ok(found.hits.length > 0);
    assert.ok(
      found.hits.every(
        (h) => h.libraryId === "thesis" && h.qualifiedRef === `thesis:${h.sourceId}`,
      ),
    );
    assert.deepEqual(
      found.libraries.map((l) => l.id),
      ["thesis", "lab-shared"],
    );
    const none = await call("library.retrieve", { query: "zzzqqq", match: "all", limit: 3 });
    assert.deepEqual([none.status, none.hits], ["no_evidence", []]);
    for (const params of [
      {},
      { query: "" },
      { query: "x", limit: 0 },
      { query: "x", limit: 101 },
      { query: "x", match: "some" },
    ])
      assert.equal(
        errorOf(await raw("library.retrieve", params)).code,
        "invalid_params",
        JSON.stringify(params),
      );
  }));

test("YAML read_only rejects writes without data, descriptor or event changes", () =>
  withHarness(async ({ call, raw, fixture, events }) => {
    const descriptor = defined(readProject(fixture.projectDir));
    writeProject(fixture.projectDir, {
      ...descriptor,
      libraries: defined(descriptor.libraries).map((library) =>
        library.id === "thesis" ? { ...library, read_only: true } : library,
      ),
    });
    const file = layoutPath(fixture.projectDir, "projectFile");
    const before = readFileSync(file, "utf8");
    const catalog = loadCatalogState(fixture.thesisRoot).state;
    assert.equal(
      errorOf(await raw("library.importFile", { libraryId: "thesis", path: "missing.bib" })).code,
      "read_only_library",
    );
    assert.deepEqual(loadCatalogState(fixture.thesisRoot).state, catalog);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.deepEqual(
      events.filter((e) => e.event === "library.changed"),
      [],
    );
    assert.equal((await call("library.sources", { libraryId: "thesis" })).total, 12);
  }));

test("unstamped matching YAML and legacy read_only reject imports without rewriting any files or counters", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-unstamped-policy-"));
  const workspace = join(dir, "project");
  const root = join(workspace, "papers");
  const registry = join(dir, "registry.json");
  const previousRoots = process.env.KINQUIRIA_LIBRARY_ROOTS;
  try {
    createLibrary({ root, id: "papers", name: "Papers", ts: "2026-10-26T00:00:00Z" });
    registerLibrary({ registry, root });
    const yaml = layoutPath(workspace, "projectFile");
    const legacy = layoutPath(workspace, "librarySelection");
    mkdirSync(dirname(yaml), { recursive: true });
    writeFileSync(
      yaml,
      "schema: kinquiria.project/1\nproject: { id: stable, title: Authored }\nlibraries: [{ id: papers, root: papers }]\n",
    );
    writeFileSync(
      legacy,
      JSON.stringify({ resolution: ["papers"], policies: { papers: { read_only: true } } }),
    );
    let changed = 0;
    const service = createLibraryService({
      projectDir: workspace,
      registry,
      defaultLibraryRoot: layoutPath(workspace, "defaultLibrary"),
      libraryHome: join(dir, "libraries"),
      now: () => new Date("2026-10-26T00:00:00Z"),
      changed: () => {
        changed++;
      },
    });
    const files = [yaml, legacy, registry, join(root, "library.json")];
    const bytes = files.map((file) => readFileSync(file));
    const catalog = loadCatalogState(root).state;
    const library = loadLibraryState(root);
    const entries = readdirSync(workspace);
    const records = readdirSync(join(root, "library"));
    const unchanged = () => {
      assert.deepEqual(
        files.map((file) => readFileSync(file)),
        bytes,
      );
      assert.deepEqual(loadCatalogState(root).state, catalog);
      assert.deepEqual(loadLibraryState(root), library);
      assert.deepEqual(readdirSync(workspace), entries);
      assert.deepEqual(readdirSync(join(root, "library")), records);
      assert.equal(changed, 0);
      assert.equal(readProject(workspace)?.library_configuration, undefined);
    };

    await assert.rejects(service.importFile({ libraryId: "papers", path: "missing.bib" }), {
      code: "read_only_library",
      message: "library papers is read-only",
    });
    unchanged();
    assert.deepEqual(
      service.libraries().path.map((location) => [location.id, location.policy]),
      [["papers", { read_only: true }]],
    );
    assert.deepEqual(service.sources({}), { total: 0, rows: [] });
    assert.deepEqual(service.writableTargets(), []);
    assert.deepEqual(service.importTarget("papers"), { root, readOnly: true });
    unchanged();
  } finally {
    if (previousRoots === undefined) delete process.env.KINQUIRIA_LIBRARY_ROOTS;
    else process.env.KINQUIRIA_LIBRARY_ROOTS = previousRoots;
    await rm(dir, { recursive: true, force: true });
  }
});

test("a project without configured libraries shows one unnamed default library", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-default-"));
  const root = layoutPath(dir, "defaultLibrary");
  const imported = ingestBibtex(
    "@article{a, title={Only paper}, author={Ada Lovelace}, year={2020}}",
  );
  const ts = "2026-10-25T12:00:00.000Z";
  await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: imported.adapterVersion,
    payloadHash: imported.payloadHash,
    inputName: "one.bib",
    entries: imported.entries,
    state: loadLibraryState(root),
    policy: { admitWithoutIdentifier: true },
    actor: { id: "test" },
    ts,
  });
  const server = createWorkbenchServer({
    projectDir: dir,
    registry: join(dir, "reg.json"),
    now: () => new Date(ts),
  });
  try {
    const libs = await server.handle({ id: "1", method: "library.libraries", params: {} });
    assert.ok(libs.ok && (libs.result as { defaultUnnamed: boolean }).defaultUnnamed);
    const rows = await server.handle({ id: "2", method: "library.sources", params: {} });
    assert.ok(rows.ok);
    assert.deepEqual(
      (rows.result as { rows: { qualifiedRef: string; libraryName: string }[] }).rows.map((r) => [
        r.qualifiedRef,
        r.libraryName,
      ]),
      [["default:S-0001", "Library"]],
    );
    createLibrary({ root: join(dir, "other"), id: "other", name: "Other", ts });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("settings.index reports coverage of the searched library and rebuild derives it again", () =>
  withHarness(async ({ call }) => {
    const before = await call("settings.index", {});
    assert.equal(before.status, "available");
    assert.equal(before.libraryId, "thesis");
    assert.equal(before.sources, 12);
    assert.deepEqual(before.languages, []);
    const rebuilt = await call("settings.index.rebuild", {});
    assert.equal(rebuilt.status, "available");
    assert.equal(rebuilt.state, "built");
    assert.equal(rebuilt.sources, 12);
    assert.equal(
      (rebuilt.fullText ?? 0) + (rebuilt.abstractOnly ?? 0) + (rebuilt.notIndexed ?? 0),
      12,
    );
    assert.equal(rebuilt.backend, "lexical");
    // The languages of the indexed sources, as the retrieval answers list them for the agent.
    assert.ok((rebuilt.languages ?? []).reduce((sum, entry) => sum + entry.sources, 0) <= 12);
    // No vectors yet, and the model is not on this machine (a test's data directory is empty).
    assert.equal(rebuilt.embedding?.state, "none");
    assert.equal(rebuilt.embedding?.embedded, 0);
    assert.equal(rebuilt.embedding?.chunks, rebuilt.chunks);
    assert.equal(rebuilt.embedding?.modelInstalled, false);
  }));

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}

test("a .bib import reports its counts, and a second import of the same file adds nothing", () =>
  withHarness(async ({ call, fixture }) => {
    mkdirSync(join(fixture.projectDir, "refs"), { recursive: true });
    writeFileSync(
      join(fixture.projectDir, "refs", "counts.bib"),
      "@article{counts2020, title = {Counted Work}, author = {Ada Lovelace}, year = 2020, journal = {Journal}, doi = {10.1000/counted.2020}}\n",
    );
    const before = await call("library.sources", { libraryId: "thesis" });
    // S14: the file is read into the inbox; the promotion is what admits its one document.
    const { report: first, sourceIds } = await importBibliography(
      call,
      "refs/counts.bib",
      "thesis",
    );
    assert.equal(first.entries, 1);
    assert.equal(first.documents, 1);
    assert.equal(first.identified, 1);
    assert.equal(first.nothingRead, 0);
    assert.deepEqual(first.admitted, []);
    assert.deepEqual(first.matched, []);
    assert.deepEqual(first.conflicts, []);
    assert.equal(sourceIds.length, 1);
    const second = await call("library.importFile", {
      libraryId: "thesis",
      path: "refs/counts.bib",
    });
    assert.deepEqual(second.documentIds, first.documentIds);
    assert.equal(second.alreadyInInbox, 1);
    assert.deepEqual(second.admitted, []);
    assert.deepEqual(second.conflicts, []);
    const after = await call("library.sources", { libraryId: "thesis" });
    assert.equal(after.total, before.total + 1);
  }));

test("a .bib entry's ISSN and language are read back by library.source and library.sources, and absent when not given", () =>
  withHarness(async ({ call, fixture }) => {
    mkdirSync(join(fixture.projectDir, "refs"), { recursive: true });
    writeFileSync(
      join(fixture.projectDir, "refs", "descriptors.bib"),
      [
        "@article{issn2020, title = {Journal Work With ISSN}, author = {Ada Lovelace}, year = 2020, journal = {Journal}, doi = {10.1000/issn.2020}, issn = {1234-5678}, language = {en}}",
        "@article{plain2020, title = {Journal Work Without Descriptors}, author = {Ada Lovelace}, year = 2020, journal = {Journal}, doi = {10.1000/plain.2020}}",
        "",
      ].join("\n"),
    );
    const { sourceIds } = await importBibliography(call, "refs/descriptors.bib", "thesis");
    assert.equal(sourceIds.length, 2, JSON.stringify(sourceIds));
    const page = await call("library.sources", { libraryId: "thesis", filter: "Journal Work" });
    const rows = new Map(page.rows.map((row) => [row.title, row]));
    const withIssn = rows.get("Journal Work With ISSN");
    assert.ok(withIssn, "the row is listed");
    assert.equal(withIssn.issn, "1234-5678");
    assert.equal(withIssn.language, "en");
    const plain = rows.get("Journal Work Without Descriptors");
    assert.ok(plain, "the second row is listed");
    assert.equal("issn" in plain, false);
    assert.equal("language" in plain, false);
    const [withId] = sourceIds.filter((id) => id === withIssn.sourceId);
    assert.ok(withId, "the imported ids include the ISSN source");
    const detail = await call("library.source", { qualifiedRef: `thesis:${withIssn.sourceId}` });
    assert.equal(detail.metadata.issn, "1234-5678");
    assert.equal(detail.metadata.language, "en");
    const bare = await call("library.source", { qualifiedRef: `thesis:${plain.sourceId}` });
    assert.equal("issn" in bare.metadata, false);
    assert.equal("language" in bare.metadata, false);
  }));

test("a .bib title keeps its words without LaTeX protection braces or macros", () =>
  withHarness(async ({ call, fixture }) => {
    mkdirSync(join(fixture.projectDir, "refs"), { recursive: true });
    writeFileSync(
      join(fixture.projectDir, "refs", "latex.bib"),
      "@article{latex2020, title = {The {\\TeX}book and {DNA} repair}, author = {Knuth, Donald}, year = 2020, doi = {10.1000/latex.2020}}\n",
    );
    const { sourceIds } = await importBibliography(call, "refs/latex.bib", "thesis");
    const [sourceId] = sourceIds;
    assert.ok(sourceId);
    const detail = await call("library.source", { qualifiedRef: `thesis:${sourceId}` });
    assert.equal(detail.metadata.title, "The TeXbook and DNA repair");
  }));
