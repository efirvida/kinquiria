import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalogState } from "@kinquiria/library";
import { errorOf, type Harness, withHarness } from "./test-support.js";

/** A second writable library the project can copy into. */
async function scratch({ call }: Harness): Promise<string> {
  await call("library.create", { id: "scratch", name: "Scratch", root: "libs/scratch" });
  await call("library.register", { root: "libs/scratch" });
  return "scratch";
}

test("library.copy makes a new source in the target with provenance and leaves the original as it was", () =>
  withHarness(async (harness) => {
    const { call, fixture, events } = harness;
    const target = await scratch(harness);
    const targetRoot = `${fixture.projectDir}/libs/scratch`;
    const before = {
      thesis: JSON.stringify(loadCatalogState(fixture.thesisRoot).state),
      targetSources: loadCatalogState(targetRoot).state.sources.length,
    };
    const original = await call("library.source", { qualifiedRef: "thesis:S-0001" });

    const copied = await call("library.copy", {
      qualifiedRef: "thesis:S-0001",
      targetLibraryId: target,
    });

    assert.equal(copied.action, "copied");
    assert.equal(copied.copiedFrom, "thesis:S-0001");
    assert.equal(copied.provenance, "copied from thesis:S-0001");
    assert.equal(copied.targetLibraryId, "scratch");
    assert.match(copied.targetQualifiedRef ?? "", /^scratch:S-/);
    // A new source: one more in the target, and its own id, not the original's record.
    const after = loadCatalogState(targetRoot).state;
    assert.equal(after.sources.length, before.targetSources + 1);
    const made = await call("library.source", { qualifiedRef: copied.targetQualifiedRef ?? "" });
    assert.equal(made.metadata.title, original.metadata.title);
    assert.deepEqual(made.metadata.authors, original.metadata.authors);
    const importOf = after.imports.find((record) => record.id === made.provenance.importIds[0]);
    assert.equal(importOf?.inputName, "copied from thesis:S-0001");
    // The original library is byte-for-byte unchanged, and the original keeps its id and records.
    assert.equal(JSON.stringify(loadCatalogState(fixture.thesisRoot).state), before.thesis);
    assert.deepEqual(await call("library.source", { qualifiedRef: "thesis:S-0001" }), original);
    assert.ok(
      events.some(
        (event) =>
          event.event === "library.changed" &&
          (event.data as { libraryId: string }).libraryId === "scratch",
      ),
    );
  }));

test("library.copy is a new source, not a link: the copy has its own provenance and survives the original", () =>
  withHarness(async (harness) => {
    const { call, fixture } = harness;
    const target = await scratch(harness);
    const copied = await call("library.copy", {
      qualifiedRef: "thesis:S-0003",
      targetLibraryId: target,
    });
    const targetRoot = `${fixture.projectDir}/libs/scratch`;
    const state = loadCatalogState(targetRoot).state;
    const made = state.sources.find((source) => source.id === copied.targetSourceId);
    // The record lives in the target's own catalogue (it is not a reference into the thesis)...
    assert.ok(made, "the target catalogue holds the copy as a source of its own");
    assert.ok(state.versions.some((version) => version.sourceId === made.id));
    // ...and its import says where it came from.
    assert.equal(made.provenance.importId.startsWith("I-"), true);
    assert.equal(
      state.imports.find((record) => record.id === made.provenance.importId)?.inputName,
      "copied from thesis:S-0003",
    );
    assert.equal(
      JSON.stringify(state).includes("thesis:S-0003"),
      true,
      "the provenance names the original",
    );
  }));

test("library.copy refuses a read-only target, a missing target, the same library and a missing source, and creates nothing", () =>
  withHarness(async (harness) => {
    const { call, raw, fixture, events } = harness;
    const target = await scratch(harness);
    const labRoot = fixture.labRoot;
    const snapshot = () =>
      JSON.stringify([
        loadCatalogState(fixture.thesisRoot).state,
        loadCatalogState(labRoot).state,
        loadCatalogState(`${fixture.projectDir}/libs/scratch`).state,
      ]);
    const before = snapshot();
    const changes = events.filter((event) => event.event === "library.changed").length;

    const readOnly = errorOf(
      await raw("library.copy", { qualifiedRef: "thesis:S-0001", targetLibraryId: "lab-shared" }),
    );
    assert.equal(readOnly.code, "read_only_library");
    assert.equal(
      errorOf(await raw("library.copy", { qualifiedRef: "thesis:S-0001", targetLibraryId: "nope" }))
        .code,
      "not_found",
    );
    assert.equal(
      errorOf(
        await raw("library.copy", { qualifiedRef: "thesis:S-0001", targetLibraryId: "thesis" }),
      ).code,
      "rejected",
    );
    assert.equal(
      errorOf(await raw("library.copy", { qualifiedRef: "thesis:S-9999", targetLibraryId: target }))
        .code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("library.copy", { qualifiedRef: "thesis", targetLibraryId: target })).code,
      "invalid_params",
    );
    assert.equal(snapshot(), before, "nothing was created by a refusal");
    assert.equal(events.filter((event) => event.event === "library.changed").length, changes);
    // A usable call still works afterwards.
    assert.equal(
      (await call("library.copy", { qualifiedRef: "thesis:S-0001", targetLibraryId: target }))
        .action,
      "copied",
    );
  }));

test("copying the same source twice is decided by the target's identity rules: the second is reused, not duplicated", () =>
  withHarness(async (harness) => {
    const { call, fixture } = harness;
    const target = await scratch(harness);
    const root = `${fixture.projectDir}/libs/scratch`;
    const first = await call("library.copy", {
      qualifiedRef: "thesis:S-0001",
      targetLibraryId: target,
    });
    const count = loadCatalogState(root).state.sources.length;
    const second = await call("library.copy", {
      qualifiedRef: "thesis:S-0001",
      targetLibraryId: target,
    });
    assert.equal(first.action, "copied");
    assert.equal(second.action, "reused");
    assert.equal(second.targetSourceId, first.targetSourceId);
    assert.equal(loadCatalogState(root).state.sources.length, count);
  }));
