import assert from "node:assert/strict";
import { test } from "node:test";
import { recordInferredKeyword } from "@kinquiria/harness";
import { errorOf, NOW, withHarness } from "./test-support.js";

test("provenance counts the documents that declare each keyword, per form, and nothing else yet", () =>
  withHarness(async ({ call }) => {
    const { keywords } = await call("keywords.provenance", {});
    const mesh = keywords.find((row) => row.normalForm === "solver");
    assert.ok(mesh);
    assert.deepEqual(
      { extracted: mesh.extracted, inferred: mesh.inferred, manual: mesh.manual },
      { extracted: 4, inferred: 0, manual: 0 },
    );
    assert.equal(mesh.documentCount, 4);
    assert.deepEqual(mesh.forms, [{ label: "solvers", extracted: 4, inferred: 0, manual: 0 }]);
    assert.deepEqual(mesh.assertions, []);
    assert.deepEqual((await call("keywords.provenance", { libraryId: "lab-shared" })).keywords, []);
  }));

test("a manual keyword is created once, with who and when, and counted as manual", () =>
  withHarness(async ({ call, events }) => {
    const created = await call("keywords.manual.create", {
      label: "  Scarf Repair ",
      refs: ["thesis:S-0001", "thesis:S-0002"],
    });
    assert.equal(created.keyword.normalForm, "scarf repair");
    assert.equal(created.keyword.label, "Scarf Repair");
    assert.deepEqual(created.keyword.refs, ["thesis:S-0001", "thesis:S-0002"]);
    assert.match(created.keyword.by, /^human:/);
    assert.equal(created.keyword.ts, NOW.toISOString());
    assert.ok(events.some((event) => event.event === "keywords.changed"));
    const row = (await call("keywords.provenance", {})).keywords.find(
      (entry) => entry.normalForm === "scarf repair",
    );
    assert.ok(row);
    assert.deepEqual(
      { extracted: row.extracted, inferred: row.inferred, manual: row.manual },
      { extracted: 0, inferred: 0, manual: 2 },
    );
    assert.deepEqual(row.forms, [{ label: "Scarf Repair", extracted: 0, inferred: 0, manual: 2 }]);
    assert.equal(row.assertions[0]?.origin, "manual");
    assert.equal(row.assertions[0]?.by, created.keyword.by);
  }));

test("a manual keyword without documents is a vocabulary keyword with zero counts", () =>
  withHarness(async ({ call }) => {
    await call("keywords.manual.create", { label: "Damage tolerance" });
    const row = (await call("keywords.provenance", {})).keywords.find(
      (entry) => entry.normalForm === "damage tolerance",
    );
    assert.ok(row);
    assert.equal(row.documentCount, 0);
    assert.deepEqual([row.extracted, row.inferred, row.manual], [0, 0, 0]);
    assert.equal(row.assertions.length, 1);
  }));

test("a duplicate is refused with the keyword it collides with, and nothing is written", () =>
  withHarness(async ({ call, raw }) => {
    const before = (await call("keywords.provenance", {})).keywords;
    const response = await raw("keywords.manual.create", {
      label: "Solver",
      refs: ["thesis:S-0005"],
    });
    const error = errorOf(response);
    assert.equal(error.code, "duplicate_keyword");
    const data = error.data as unknown as { existing: Record<string, unknown> };
    assert.equal(data.existing.normalForm, "solver");
    assert.equal(data.existing.documentCount, 4);
    assert.equal(data.existing.reason, "keyword");
    assert.equal(data.existing.preferredTerm, undefined);
    assert.deepEqual((await call("keywords.provenance", {})).keywords, before);

    await call("keywords.manual.create", { label: "Scarf repair" });
    const again = errorOf(await raw("keywords.manual.create", { label: "scarf-repairs" }));
    assert.equal(again.code, "duplicate_keyword");
  }));

test("a preferred term holds its forms and its own name against a new keyword", () =>
  withHarness(async ({ call, raw }) => {
    const bound = await call("vocabulary.concept.bind", {
      preferredLabel: "Numerical methods",
      forms: ["meshe", "solver"],
    });
    const viaForm = await call("keywords.manual.check", { label: "Solvers" });
    assert.equal(viaForm.available, false);
    assert.equal(viaForm.existing?.reason, "keyword");
    assert.deepEqual(viaForm.existing?.preferredTerm, {
      id: bound.conceptId,
      label: "Numerical methods",
    });
    assert.equal(viaForm.existing?.documentCount, 4);

    const viaName = await call("keywords.manual.check", { label: "numerical method" });
    assert.equal(viaName.available, false);
    assert.equal(viaName.existing?.reason, "preferred-term");
    assert.equal(viaName.existing?.normalForm, "numerical method");
    assert.equal(viaName.existing?.documentCount, 4);
    assert.equal(viaName.existing?.preferredTerm?.id, bound.conceptId);

    const refused = errorOf(await raw("keywords.manual.create", { label: "Numerical Methods" }));
    assert.equal(refused.code, "duplicate_keyword");
  }));

test("check is read-only and says whether the name is free", () =>
  withHarness(async ({ call, events }) => {
    const before = events.length;
    const free = await call("keywords.manual.check", { label: "Fresh idea" });
    assert.deepEqual(free, { normalForm: "fresh idea", available: true });
    assert.equal(events.length, before);
    assert.equal(
      (await call("keywords.provenance", {})).keywords.some(
        (row) => row.normalForm === "fresh idea",
      ),
      false,
    );
  }));

test("refs must be sources the project has; bad labels are invalid", () =>
  withHarness(async ({ call, raw }) => {
    assert.equal(
      errorOf(await raw("keywords.manual.create", { label: "x", refs: ["thesis:S-9999"] })).code,
      "rejected",
    );
    assert.equal(
      errorOf(await raw("keywords.manual.create", { label: " " })).code,
      "invalid_params",
    );
    assert.equal(errorOf(await raw("keywords.manual.check", { label: "" })).code, "invalid_params");
    assert.equal(errorOf(await raw("keywords.manual.create", { label: "---" })).code, "rejected");
    assert.equal(
      (await call("keywords.provenance", {})).keywords.some((r) => r.manual > 0),
      false,
    );
  }));

test("an accepted inferred keyword is counted as inferred and stays marked", () =>
  withHarness(async ({ call, fixture }) => {
    await recordInferredKeyword(fixture.thesisRoot, {
      label: "Damage accumulation",
      refs: ["thesis:S-0003", "thesis:S-0004", "thesis:S-0003"],
      proposedBy: "agent:keywords",
      procedure: "procedure:abstract-keywords",
      acceptedBy: "human:ed",
      ts: NOW.toISOString(),
    });
    const row = (await call("keywords.provenance", {})).keywords.find(
      (entry) => entry.normalForm === "damage accumulation",
    );
    assert.ok(row);
    assert.deepEqual([row.extracted, row.inferred, row.manual], [0, 2, 0]);
    assert.equal(row.assertions[0]?.origin, "inferred");
    assert.equal(row.assertions[0]?.by, "human:ed");
    // The references come only when they are asked for, and only for the keywords that have some.
    assert.equal(row.inferredRefs, undefined);
    const { keywords } = await call("keywords.provenance", { inferredRefs: true });
    assert.deepEqual(
      keywords.flatMap((entry) =>
        entry.inferredRefs === undefined ? [] : [[entry.normalForm, entry.inferredRefs]],
      ),
      [["damage accumulation", ["thesis:S-0003", "thesis:S-0004"]]],
    );
    // The references of a keyword: the suggested ones only when they are asked for.
    const normalForms = ["damage accumulation"];
    assert.deepEqual((await call("keywords.documents", { normalForms })).documents, []);
    assert.deepEqual(
      (await call("keywords.documents", { normalForms, inferred: true })).documents.map((doc) => [
        doc.qualifiedRef,
        doc.origin,
      ]),
      [
        ["thesis:S-0003", "inferred"],
        ["thesis:S-0004", "inferred"],
      ],
    );
  }));

test("keywords.documents lists declared and manual references once each, with their origin", () =>
  withHarness(async ({ call }) => {
    const declared = (
      await call("keywords.documents", { normalForms: ["solver"], libraryId: "thesis" })
    ).documents;
    assert.equal(declared.length, 4);
    assert.ok(declared.every((doc) => doc.origin === "declared" && doc.title.length > 0));
    await call("keywords.manual.create", { label: "Scarf Repair", refs: ["thesis:S-0001"] });
    // Attach a keyword the library already holds to a reference that does not declare it, and to one that does.
    const holders = new Set(declared.map((doc) => doc.qualifiedRef));
    const other = ["S-0001", "S-0002", "S-0003", "S-0004", "S-0005", "S-0006", "S-0007"]
      .map((id) => `thesis:${id}`)
      .find((ref) => !holders.has(ref));
    assert.ok(other, "the fixture has a reference without the solver keyword");
    await call("library.source.edit", { qualifiedRef: other, fields: { keywords: ["Solvers"] } });
    const after = (
      await call("keywords.documents", { normalForms: ["solver"], libraryId: "thesis" })
    ).documents;
    assert.equal(after.length, 5);
    assert.equal(after.find((doc) => doc.qualifiedRef === other)?.origin, "manual");
    assert.equal(after.filter((doc) => doc.origin === "declared").length, 4);
    const fresh = (
      await call("keywords.documents", { normalForms: ["scarf repair"], libraryId: "thesis" })
    ).documents;
    assert.deepEqual(
      fresh.map((doc) => [doc.qualifiedRef, doc.origin]),
      [["thesis:S-0001", "manual"]],
    );
    // Several normal forms (a preferred term) fold into one list, a reference once.
    const both = (
      await call("keywords.documents", {
        normalForms: ["solver", "scarf repair"],
        libraryId: "thesis",
      })
    ).documents;
    assert.equal(new Set(both.map((doc) => doc.qualifiedRef)).size, both.length);
    assert.deepEqual(
      (await call("keywords.documents", { normalForms: ["nothing here"] })).documents,
      [],
    );
  }));

test("library bibliometrics counts manual keywords: a new one, an attached one, never twice for a reference", () =>
  withHarness(async ({ call }) => {
    const count = async (key: string) =>
      (await call("library.bibliometrics", { libraryId: "thesis" })).byKeyword.rows.find(
        (row) => row.key === key,
      )?.count ?? 0;
    const before = await count("solver");
    assert.equal(before, 4);
    await call("keywords.manual.create", {
      label: "Scarf Repair",
      refs: ["thesis:S-0001", "thesis:S-0002"],
    });
    assert.equal(await count("scarf repair"), 2);
    const declared = (
      await call("keywords.documents", { normalForms: ["solver"], libraryId: "thesis" })
    ).documents;
    const other = ["S-0001", "S-0002", "S-0003", "S-0004", "S-0005", "S-0006", "S-0007"]
      .map((id) => `thesis:${id}`)
      .find((ref) => !declared.some((doc) => doc.qualifiedRef === ref));
    assert.ok(other);
    await call("library.source.edit", { qualifiedRef: other, fields: { keywords: ["Solvers"] } });
    assert.equal(await count("solver"), 5);
    // The Keywords view's own counts are unchanged in kind: declared stays extracted, written stays manual.
    const row = (await call("keywords.provenance", { libraryId: "thesis" })).keywords.find(
      (k) => k.normalForm === "solver",
    );
    assert.equal(row?.extracted, 4);
  }));
