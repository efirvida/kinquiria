import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { MethodName, Methods } from "./protocol.js";
import { errorOf, importBibliography, withHarness } from "./test-support.js";

// Invented works: no ORCID, so every work has author records of its own.
const BIB = [
  ["one", "Okonkwo, C. and Haverkamp, Lena"],
  ["two", "Okonkwo, Chidi and Haverkamp, Lena"],
  ["three", "Okonkwo, C. and Haverkamp, L."],
  ["four", "Okonkwo, C. and Zhang, Wei"],
]
  .map(
    ([key, author], at) =>
      `@article{${key},\n  title={People ${key}},\n  author={${author}},\n  year={2024},\n  doi={10.5555/people.${at + 1}}\n}`,
  )
  .join("\n\n");

test("authors that may be one person wait for the person, and Bibliometrics counts the ones they join", () =>
  withHarness(async ({ call, raw, fixture }) => {
    writeFileSync(join(fixture.projectDir, "people.bib"), BIB);
    await importBibliography(call, "people.bib", "thesis");
    const all = async () => (await call("library.people.list", {})).proposals;
    const okonkwo = async () =>
      (await all()).find(({ names }) => names.some(({ name }) => name === "Chidi Okonkwo"));
    const first = await okonkwo();
    assert.ok(first);
    assert.deepEqual(first.names, [
      { name: "C. Okonkwo", references: 2, orcid: false },
      { name: "Chidi Okonkwo", references: 1, orcid: false },
    ]);
    assert.deepEqual(
      [first.state, first.references, first.sameOrcid, first.coauthors.length],
      ["pending", 3, false, 1],
    );

    const authors = async () =>
      (
        await call("library.bibliometrics", {
          libraryId: "thesis",
        } as Methods["library.bibliometrics"]["params"])
      ).byAuthor.rows
        .filter(({ label }) => label?.includes("Okonkwo"))
        .map(({ label, count }) => [label, count]);
    assert.equal((await authors()).length, 4);

    const { libraryId, authorIds } = first;
    const decide = (decision: Methods["library.people.decide"]["params"]["decision"]) =>
      call("library.people.decide", { libraryId, authorIds: [...authorIds], decision });
    await decide("same-person");
    const accepted = await okonkwo();
    assert.equal(accepted?.id, first.id);
    assert.equal(accepted?.state, "accepted");
    assert.match(accepted?.decidedBy ?? "", /^human:/);
    assert.deepEqual(await authors(), [
      ["Chidi Okonkwo", 3],
      ["C. Okonkwo", 1],
    ]);
    // The reference keeps what it prints.
    const { rows } = await call("library.sources", {});
    const one = rows.find(({ title }) => title === "People one");
    const { metadata } = await call("library.source", { qualifiedRef: one?.qualifiedRef ?? "" });
    assert.equal(metadata.authors[0], "C. Okonkwo");

    await decide("undecided");
    assert.equal((await okonkwo())?.state, "pending");
    assert.equal((await authors()).length, 4);
    await decide("different-people");
    assert.equal((await okonkwo())?.state, "rejected");

    const refused = async (params: Methods["library.people.decide"]["params"]) =>
      errorOf(await raw("library.people.decide" as MethodName, params)).code;
    assert.equal(
      await refused({ libraryId: "lab-shared", authorIds, decision: "same-person" }),
      "read_only_library",
    );
    assert.equal(
      await refused({ libraryId, authorIds: ["P-9998", "P-9999"], decision: "same-person" }),
      "rejected",
    );
  }));
