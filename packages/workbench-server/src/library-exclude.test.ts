/**
 * Excluding, restoring, discarding and deleting a reference (ADR-0058, T88). A reference leaves a library's
 * reading view and waits in Documents to review; promoting it into the same library brings the same source id
 * back with its edits; a waiting document can be removed for good; deleting is both, refused while the ledger
 * rests on the reference.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { layoutPath } from "@kinquiria/core";
import { formatAnnotation } from "@kinquiria/library";
import type { Harness } from "./test-support.js";
import { errorOf, withHarness } from "./test-support.js";

const rootOf = async (call: Harness["call"], id: string): Promise<string> => {
  const found = (await call("library.libraries", {})).path.find((x) => x.id === id);
  assert.ok(found?.root, `library ${id} has a root`);
  return found.root;
};

const refsOf = async (call: Harness["call"], libraryId = "thesis") =>
  (await call("library.sources", { libraryId, limit: 100 })).rows.map((x) => x.qualifiedRef);

const blobCount = (root: string): number => {
  const dir = join(root, "library", "blobs");
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).reduce((n, sub) => n + readdirSync(join(dir, sub)).length, 0);
};

/** A claim with an evidence link to one source, committed through the ledger the library keeps (as a person's review does). */
async function seedClaimOn(root: string, sourceId: string): Promise<void> {
  const ledger = (await import(
    pathToFileURL(fileURLToPath(new URL("../../ledger/dist/index.js", import.meta.url))).href
  )) as {
    FileLedger: new (
      root: string,
    ) => {
      commitTransaction(request: object): Promise<{ accepted: boolean; problems: string[] }>;
    };
    revisionHash(record: object): string;
    sha256Hex(text: string): string;
  };
  const claim = { kind: "claim", id: "C-0001", text: "A bounded claim", questionIds: ["Q-0001"] };
  const link = {
    kind: "evidence-link",
    id: "EL-0001",
    claimId: "C-0001",
    relation: "supports",
    target: { kind: "source", id: sourceId },
  };
  const records = [
    ["claims/C-0001.json", claim],
    ["evidence-links/EL-0001.json", link],
  ] as const;
  const bytes = (record: object) => `${JSON.stringify(record)}\n`;
  const ts = "2026-10-25T12:00:00.000Z";
  const result = await new ledger.FileLedger(root).commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: "tx-claim",
      phase: "commit",
      ts,
      author: { id: "test" },
      baseRevisions: [],
      canonicalization: "canonical-json.v1",
      eventId: "ev-claim",
      changes: records.map(([path, record]) => ({
        path,
        operation: "create",
        newByteHash: ledger.sha256Hex(bytes(record)),
        newCanonicalHash: ledger.revisionHash(record),
      })),
    },
    event: {
      schemaVersion: 1,
      id: "ev-claim",
      ts,
      type: "derivation",
      activity: { kind: "verification", instrument: "test", capabilityVersion: "1" },
      used: [],
      generated: [{ kind: "evidence-link", id: "EL-0001" }],
      agent: { id: "test" },
      outcome: "success",
    },
    contents: Object.fromEntries(records.map(([path, record]) => [path, bytes(record)])),
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
}

const inboxRoot = (project: string) => layoutPath(project, "imports");

test("excluding moves a reference to Documents to review with everything it had, and the table stops listing it", () =>
  withHarness(async ({ call, raw, events, fixture }) => {
    const ref = "thesis:S-0001";
    const root = await rootOf(call, "thesis");
    await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { title: "Edited before leaving" },
    });
    const before = await call("library.source", { qualifiedRef: ref });
    const total = (await refsOf(call)).length;
    events.length = 0;
    const done = await call("library.source.exclude", { qualifiedRef: ref, reason: "off topic" });
    assert.equal(done.sourceId, "S-0001");
    assert.equal(done.libraryId, "thesis");
    assert.match(done.exclusionId, /^EX-\d+$/);
    assert.ok(events.some((e) => e.event === "library.changed"));
    // The reading view no longer has it: table, detail, filter.
    assert.equal((await refsOf(call)).length, total - 1);
    assert.ok(!(await refsOf(call)).includes(ref));
    assert.equal(errorOf(await raw("library.source", { qualifiedRef: ref })).code, "not_found");
    assert.deepEqual((await call("library.sources", { filter: "Edited before leaving" })).rows, []);
    // Documents to review lists it, waiting, with what it said (the person's edit included) and where it left.
    const { documents } = await call("imports.list", {});
    const document = documents.find((x) => x.id === done.id);
    assert.ok(document);
    assert.equal(document.state, "waiting");
    assert.equal(document.fields.title, "Edited before leaving");
    assert.equal(document.fields.doi, before.metadata.doi);
    assert.equal(document.format, "pdf");
    assert.equal(document.excludedFrom?.libraryId, "thesis");
    assert.equal(document.excludedFrom?.sourceId, "S-0001");
    assert.equal(document.excludedFrom?.qualifiedRef, ref);
    assert.equal(document.excludedFrom?.exclusionId, done.exclusionId);
    assert.equal(document.excludedFrom?.reason, "off topic");
    assert.match(document.excludedFrom?.by ?? "", /^human:/);
    // Append-only: the source's own records stay on disk, and so does the PDF; the act is a record of its own.
    assert.ok(existsSync(join(root, "library", "sources", "S-0001.json")));
    const act = JSON.parse(
      readFileSync(join(root, "library", "exclusions", `${done.exclusionId}.json`), "utf8"),
    ) as {
      op: string;
      sourceId: string;
      reason: string;
      inboxId: string;
      actor: { id: string };
      ts: string;
    };
    assert.equal(act.op, "exclude");
    assert.equal(act.sourceId, "S-0001");
    assert.equal(act.reason, "off topic");
    assert.equal(act.inboxId, done.id);
    assert.ok(act.ts && act.actor.id);
    // The waiting document holds the PDF's bytes.
    assert.equal(blobCount(inboxRoot(fixture.projectDir)), 1);
  }));

test("promoting an excluded reference into its library restores the same source id with its edits and its PDF", () =>
  withHarness(async ({ call }) => {
    const ref = "thesis:S-0001";
    await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { title: "Edited before leaving", volume: "7" },
    });
    const total = (await refsOf(call)).length;
    const done = await call("library.source.exclude", { qualifiedRef: ref });
    // A person's typing while the document waits comes back with it.
    await call("imports.update", { id: done.id, fields: { pages: "5-9" } });
    const restored = await call("imports.promote", { id: done.id, libraryId: "thesis" });
    assert.equal(restored.sourceId, "S-0001");
    // The same source, not a duplicate.
    const refs = await refsOf(call);
    assert.equal(refs.length, total);
    assert.equal(refs.filter((x) => x === ref).length, 1);
    const detail = await call("library.source", { qualifiedRef: ref });
    assert.equal(detail.metadata.title, "Edited before leaving");
    assert.equal(detail.metadata.volume, "7");
    assert.equal(detail.metadata.pages, "5-9");
    const row = (await call("library.sources", { libraryId: "thesis", limit: 100 })).rows.find(
      (x) => x.qualifiedRef === ref,
    );
    assert.equal(row?.pdf, "attached");
    // The history of edits is readable after the restore: the earlier edit and the one made while it waited.
    const history = await call("library.source.history", { qualifiedRef: ref });
    assert.deepEqual(history.entries.map((x) => x.field).sort(), ["pages", "title", "volume"]);
    const { documents } = await call("imports.list", {});
    const doc = documents.find((x) => x.id === done.id);
    assert.equal(doc?.state, "promoted");
    assert.equal(doc?.promotedTo?.sourceId, "S-0001");
    // It can leave again; the second act is a new document and a new record.
    const again = await call("library.source.exclude", { qualifiedRef: ref });
    assert.notEqual(again.id, done.id);
    assert.notEqual(again.exclusionId, done.exclusionId);
    assert.ok(!(await refsOf(call)).includes(ref));
  }));

test("it survives a restart: the exclusion is read from the library, the document from the inbox", () =>
  withHarness(async ({ call, fixture }) => {
    const ref = "thesis:S-0002";
    const done = await call("library.source.exclude", { qualifiedRef: ref });
    // A second server over the same project sees the same state.
    const { createWorkbenchServer } = await import("./server.js");
    const { fakePackages, NOW } = await import("./test-support.js");
    const { join: j } = await import("node:path");
    const other = createWorkbenchServer({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      env: {},
      credentialsPath: j(fixture.projectDir, "..", "user-secrets-2", "credentials.json"),
      now: () => NOW,
      packages: fakePackages(),
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      subscriptions: {
        signIn: async () => {},
        signedIn: async () => true,
        signOut: async () => {},
      },
    });
    try {
      const sources = await other.handle({
        id: "x1",
        method: "library.sources",
        params: { libraryId: "thesis", limit: 100 },
      });
      assert.ok(sources.ok);
      const rows = (sources.result as { rows: { qualifiedRef: string }[] }).rows;
      assert.ok(!rows.some((x) => x.qualifiedRef === ref));
      const listed = await other.handle({ id: "x2", method: "imports.list", params: {} });
      assert.ok(listed.ok);
      const docs = (listed.result as { documents: { id: string; excludedFrom?: object }[] })
        .documents;
      assert.ok(docs.find((x) => x.id === done.id)?.excludedFrom);
      const back = await other.handle({
        id: "x3",
        method: "imports.promote",
        params: { id: done.id, libraryId: "thesis" },
      });
      assert.ok(back.ok, JSON.stringify(back));
      assert.equal((back.result as { sourceId: string }).sourceId, "S-0002");
    } finally {
      await other.close();
    }
  }));

test("a read-only library refuses to exclude or delete, and writes nothing", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const root = await rootOf(call, "lab-shared");
    for (const [method, params] of [
      ["library.source.exclude", { qualifiedRef: "lab-shared:S-0001" }],
      ["library.source.delete", { qualifiedRef: "lab-shared:S-0001", confirm: true }],
    ] as const) {
      const refused = errorOf(await raw(method, params));
      assert.equal(refused.code, "read_only_library", method);
      assert.match(refused.message, /read-only/);
    }
    assert.equal(existsSync(join(root, "library", "exclusions")), false);
    assert.equal(existsSync(inboxRoot(fixture.projectDir)), false);
    assert.equal(
      errorOf(await raw("library.source.exclude", { qualifiedRef: "thesis:S-9999" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("library.source.exclude", { qualifiedRef: "nonsense" })).code,
      "invalid_params",
    );
  }));

test("importing a bibliography file tells the window, so the documents to review are listed without a reload", () =>
  withHarness(async ({ call, events, fixture }) => {
    writeFileSync(
      join(fixture.projectDir, "told.bib"),
      "@article{told,\n  title = {A paper the window must hear about},\n  author = {Doe, Jane},\n  year = {2020},\n  journal = {J},\n  doi = {10.7777/told.1}\n}\n",
    );
    events.length = 0;
    const done = await call("library.importFile", { path: "told.bib", libraryId: "thesis" });
    assert.equal(done.documents, 1);
    assert.ok(events.some((e) => e.event === "library.changed"));
    // The same file again holds nothing new: nothing changed, nothing is announced.
    events.length = 0;
    const again = await call("library.importFile", { path: "told.bib", libraryId: "thesis" });
    assert.equal(again.alreadyInInbox, 1);
    assert.ok(!events.some((e) => e.event === "library.changed"));
  }));

test("discarding a waiting document removes it for good; the same DOI can be imported again", () =>
  withHarness(async ({ call, raw, fixture }) => {
    writeFileSync(
      join(fixture.projectDir, "one.bib"),
      "@article{one,\n  title = {A waiting paper},\n  author = {Doe, Jane},\n  year = {2020},\n  journal = {J},\n  doi = {10.7777/discard.1}\n}\n",
    );
    const first = await call("library.importFile", { path: "one.bib", libraryId: "thesis" });
    const [id] = first.documentIds;
    assert.ok(id);
    const gone = await call("imports.discard", { id });
    assert.equal(gone.id, id);
    assert.equal(gone.deletedFromLibrary, false);
    assert.deepEqual(gone.keptNotes, []);
    assert.ok(!(await call("imports.list", {})).documents.some((x) => x.id === id));
    assert.equal(errorOf(await raw("imports.discard", { id })).code, "not_found");
    // The append-only log keeps the fact.
    const log = readFileSync(join(inboxRoot(fixture.projectDir), "documents.jsonl"), "utf8");
    assert.match(log, new RegExp(`"op":"discard","id":"${id}"`));
    // The same file again: a new document (the id is not reused), and it is admitted without a duplicate refusal.
    const second = await call("library.importFile", { path: "one.bib", libraryId: "thesis" });
    assert.equal(second.documentIds.length, 1);
    assert.notEqual(second.documentIds[0], id);
    const promoted = await call("imports.promote", {
      id: second.documentIds[0] as string,
      libraryId: "thesis",
    });
    assert.ok(promoted.sourceId);
    // A document already in a library is not discarded from here.
    const refused = errorOf(await raw("imports.discard", { id: second.documentIds[0] as string }));
    assert.equal(refused.code, "rejected");
    assert.match(refused.message, /exclude or delete it/);
  }));

test("discarding removes the PDF copy, but keeps the bytes while another document still names them", () =>
  withHarness(async ({ call, fixture }) => {
    const inbox = inboxRoot(fixture.projectDir);
    // The first PDF of the folder is byte-identical to the one S-0001 holds (the fixture says so). Once S-0001
    // has left, the library no longer knows the file, so it waits as a second document naming the same bytes.
    const left = await call("library.source.exclude", { qualifiedRef: "thesis:S-0001" });
    const same = await call("library.importFile", {
      path: "papers/known.pdf",
      libraryId: "thesis",
    });
    const [waiting] = same.documentIds;
    assert.ok(waiting);
    assert.equal(blobCount(inbox), 1, "the same bytes are one file in the inbox");
    // Deleting the excluded document: the other document still names the bytes, so the inbox keeps them.
    const first = await call("imports.discard", { id: left.id });
    assert.equal(first.deletedFromLibrary, true);
    assert.equal(first.bytesDeleted, false);
    assert.equal(blobCount(inbox), 1);
    const last = await call("imports.discard", { id: waiting });
    assert.equal(last.bytesDeleted, true);
    assert.equal(blobCount(inbox), 0);
  }));

test("deleting a reference is excluding and discarding in one act; its files go, its DOI is free, its notes stay", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const ref = "thesis:S-0003";
    const root = await rootOf(call, "thesis");
    const detail = await call("library.source", { qualifiedRef: ref });
    const doi = detail.metadata.doi;
    assert.ok(doi);
    const blobs = blobCount(root);
    // A note of the person on this reference's PDF.
    mkdirSync(layoutPath(fixture.projectDir, "notes"), { recursive: true });
    writeFileSync(
      layoutPath(fixture.projectDir, "notes", "n-1.md"),
      formatAnnotation({
        actor: { id: "human:ana" },
        project: "p",
        id: "R-0badcafe",
        kind: "note",
        author: "person",
        created: "2026-10-25T12:00:00.000Z",
        updated: "2026-10-25T12:00:00.000Z",
        ref,
        anchor: {
          asset: "sha256:" + "0".repeat(64),
          page: 1,
          selectors: [{ type: "TextQuoteSelector", exact: "wave" }],
          rects: [[0, 0, 10, 10]],
        },
        text: "my own note",
      }),
    );
    // The confirmation is required.
    assert.equal(
      errorOf(await raw("library.source.delete", { qualifiedRef: ref, confirm: false })).code,
      "invalid_params",
    );
    assert.ok((await refsOf(call)).includes(ref));
    const deleted = await call("library.source.delete", { qualifiedRef: ref, confirm: true });
    assert.equal(deleted.qualifiedRef, ref);
    assert.deepEqual(
      deleted.keptNotes.map((x) => x.id),
      ["R-0badcafe"],
    );
    assert.ok(!(await refsOf(call)).includes(ref));
    assert.ok(!(await call("imports.list", {})).documents.some((x) => x.id === deleted.id));
    assert.equal(
      blobCount(root) < blobs,
      true,
      "the library's own copies of the files were removed",
    );
    assert.equal(blobCount(inboxRoot(fixture.projectDir)), 0);
    // The person's note is untouched.
    assert.ok(existsSync(layoutPath(fixture.projectDir, "notes", "n-1.md")));
    assert.match(
      readFileSync(layoutPath(fixture.projectDir, "notes", "n-1.md"), "utf8"),
      /my own note/,
    );
    // The log keeps the facts: the source's records, the act of excluding and the act of deleting.
    assert.ok(existsSync(join(root, "library", "sources", "S-0003.json")));
    const acts = readdirSync(join(root, "library", "exclusions")).sort();
    assert.equal(acts.length, 2);
    assert.equal(
      (
        JSON.parse(
          readFileSync(join(root, "library", "exclusions", acts[1] as string), "utf8"),
        ) as { op: string }
      ).op,
      "delete",
    );
    // Its DOI is free: the same work can be imported and admitted again as a new record.
    writeFileSync(
      join(fixture.projectDir, "again.bib"),
      `@article{again,\n  title = {${detail.metadata.title}},\n  author = {Doe, Jane},\n  year = {2020},\n  journal = {J},\n  doi = {${doi}}\n}\n`,
    );
    const imported = await call("library.importFile", { path: "again.bib", libraryId: "thesis" });
    const [fresh] = imported.documentIds;
    assert.ok(fresh);
    const admitted = await call("imports.promote", { id: fresh, libraryId: "thesis" });
    assert.notEqual(admitted.sourceId, "S-0003");
  }));

test("an excluded reference whose document is discarded cannot come back", () =>
  withHarness(async ({ call, raw }) => {
    const done = await call("library.source.exclude", { qualifiedRef: "thesis:S-0004" });
    await call("imports.discard", { id: done.id });
    assert.equal(
      errorOf(await raw("imports.promote", { id: done.id, libraryId: "thesis" })).code,
      "not_found",
    );
    assert.ok(!(await refsOf(call)).includes("thesis:S-0004"));
  }));

test("claims and evidence that rest on a reference: exclude warns, delete and discard refuse naming them", () =>
  withHarness(async ({ call, raw }) => {
    const root = await rootOf(call, "thesis");
    await seedClaimOn(root, "S-0002");
    const ref = "thesis:S-0002";
    const refused = errorOf(
      await raw("library.source.delete", { qualifiedRef: ref, confirm: true }),
    );
    assert.equal(refused.code, "has_dependants");
    assert.match(refused.message, /C-0001/);
    assert.match(refused.message, /EL-0001/);
    assert.ok((await refsOf(call)).includes(ref), "nothing was written");
    assert.equal(existsSync(join(root, "library", "exclusions")), false);
    // Excluding is reversible, so it goes ahead and tells the person what rests on the reference.
    const done = await call("library.source.exclude", { qualifiedRef: ref });
    assert.deepEqual(done.dependants.claims, ["C-0001"]);
    assert.deepEqual(done.dependants.evidenceLinks, ["EL-0001"]);
    // Discarding the excluded document would delete it for good: refused the same way, and it stays waiting.
    const again = errorOf(await raw("imports.discard", { id: done.id }));
    assert.equal(again.code, "has_dependants");
    assert.match(again.message, /C-0001/);
    assert.ok((await call("imports.list", {})).documents.some((x) => x.id === done.id));
    const back = await call("imports.promote", { id: done.id, libraryId: "thesis" });
    assert.equal(back.sourceId, "S-0002");
  }));

test("a restore is refused when another record took the identifier while the reference waited", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    const doi = detail.metadata.doi;
    assert.ok(doi);
    const done = await call("library.source.exclude", { qualifiedRef: "thesis:S-0001" });
    writeFileSync(
      join(fixture.projectDir, "twin.bib"),
      `@article{twin,\n  title = {Another record},\n  author = {Doe, Jane},\n  year = {2020},\n  journal = {J},\n  doi = {${doi}}\n}\n`,
    );
    const twin = await call("library.importFile", { path: "twin.bib", libraryId: "thesis" });
    const refused = errorOf(await raw("imports.promote", { id: done.id, libraryId: "thesis" }));
    assert.equal(refused.code, "duplicate");
    assert.match(refused.message, /already belongs to/);
    assert.ok(twin.documentIds[0]);
  }));
