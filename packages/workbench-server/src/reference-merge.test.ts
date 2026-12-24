/**
 * Joining two references of one work, and splitting them (ADR-0005): what a person made on either one, and what
 * rests on it, keeps working while they are one; split, each is what it was.
 */
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildAnchor } from "@kinquiria/library";
import { fixturePdf } from "./fixture.js";
import { seedLedger } from "./ledger-test-fixture.js";
import { errorOf, type Harness, withHarness } from "./test-support.js";

const MINE = "thesis:S-0001";
const THEIRS = "thesis:S-0002";
const HOUR = 60;

/** A PDF, a note, a keyword, a claim with its passage looked for, a map card and a `\cite` on the second reference. */
async function useBoth({ call, fixture }: Harness) {
  const dir = fixture.projectDir;
  const words = "The scheme keeps the conserved quantities of every cell. ".repeat(4);
  for (const [sourceId, name] of [
    ["S-0001", "mine"],
    ["S-0002", "theirs"],
  ] as const) {
    writeFileSync(join(dir, `${name}.pdf`), fixturePdf(`${name}. ${words}`));
    await call("library.attachFile", {
      libraryId: "thesis",
      sourceId,
      path: join(dir, `${name}.pdf`),
    });
  }
  const opened = await call("reader.open", { qualifiedRef: THEIRS });
  const anchor = buildAnchor({
    asset: opened.byteHash,
    page: 1,
    rects: [[10, 20, 100, 12]],
    quote: { pageText: words, start: 4, end: 20 },
  });
  const note = await call("references.create", {
    from: "pdf",
    kind: "note",
    qualifiedRef: THEIRS,
    anchor,
    text: "This is the conservative form.",
  });
  await call("library.source.edit", {
    qualifiedRef: THEIRS,
    fields: { keywords: ["conservative form"] },
  });
  await seedLedger(fixture.thesisRoot, new Date("2026-10-25T10:00:00.000Z"), [
    {
      id: "C-0100",
      text: "The scheme conserves mass",
      scope: "Cells",
      revisions: 1,
      links: ["supports"],
      from: ["S-0002"],
      checks: [
        {
          dimension: "locator-validity",
          outcome: "pass",
          by: "locator-check",
          minutesAgo: HOUR,
          onLink: true,
        },
      ],
    },
  ]);
  const { key } = await call("library.source.citation", { qualifiedRef: THEIRS });
  mkdirSync(join(dir, "text"), { recursive: true });
  writeFileSync(
    join(dir, "text", "main.tex"),
    `\\documentclass{article}\\begin{document}As shown~\\cite{${key}}.\\end{document}\n`,
  );
  const maps = join(dir, "maps");
  mkdirSync(maps, { recursive: true });
  writeFileSync(
    join(maps, "ideas.canvas"),
    JSON.stringify({
      nodes: [{ id: "n1", type: "text", text: `ref:${THEIRS}`, x: 0, y: 0, width: 10, height: 10 }],
      edges: [],
    }),
  );
  return { opened, note, key };
}

const files = (root: string): Record<string, string> => {
  const found: Record<string, string> = {};
  for (const directory of ["sources", "versions", "assets", "authorships", "imports"])
    for (const name of readdirSync(join(root, "library", directory)))
      found[`${directory}/${name}`] = readFileSync(join(root, "library", directory, name), "utf8");
  return found;
};

test("two references become one, and everything made on either one keeps working", () =>
  withHarness(async (harness) => {
    const { call, raw, fixture } = harness;
    const { opened, key } = await useBoth(harness);
    const before = {
      mine: await call("library.source", { qualifiedRef: MINE }),
      theirs: await call("library.source", { qualifiedRef: THEIRS }),
      records: files(fixture.thesisRoot),
    };
    const count = async () => (await call("library.sources", { libraryId: "thesis" })).total;
    const total = await count();

    const { differ, claims } = await call("library.merge.preview", {
      qualifiedRef: MINE,
      otherRef: THEIRS,
    });
    assert.deepEqual(claims, ["C-0100"]);
    assert.ok(differ.some(({ field }) => field === "title"));
    assert.ok(differ.some(({ field }) => field === "year"));

    await call("library.merge", {
      qualifiedRef: MINE,
      otherRef: THEIRS,
      keep: ["title", "authors"],
    });
    assert.equal(await count(), total - 1);
    const one = await call("library.source", { qualifiedRef: MINE });
    assert.equal(one.metadata.title, before.theirs.metadata.title, "the title kept from the other");
    assert.deepEqual(one.metadata.authors, before.theirs.metadata.authors);
    assert.equal(one.metadata.year, before.mine.metadata.year, "the year kept from this one");
    assert.equal(one.metadata.joined?.records, 2);
    const dois = one.metadata.identifiers.filter(({ scheme }) => scheme === "doi");
    assert.deepEqual(dois.map(({ value }) => value).sort(), [
      "10.5555/thesis.1",
      "10.5555/thesis.2",
    ]);

    // The ref of the other is the ref of this one: old links, notes and cards open it.
    assert.equal((await call("library.source", { qualifiedRef: THEIRS })).qualifiedRef, MINE);
    const pdf = await call("reader.open", { qualifiedRef: THEIRS, byteHash: opened.byteHash });
    assert.equal(pdf.byteHash, opened.byteHash, "the other PDF still opens");
    const notes = await call("annotations.list", { qualifiedRef: MINE, byteHash: opened.byteHash });
    assert.deepEqual(
      notes.annotations.map(({ text, ref }) => [text, ref]),
      [["This is the conservative form.", MINE]],
    );
    assert.ok(one.metadata.keywords.includes("conservative form"));

    const uses = await call("library.source.uses", { qualifiedRef: MINE });
    assert.ok(uses.maps.includes("maps/ideas.canvas"));
    assert.ok(uses.manuscripts.includes("text/main.tex"), "the key of the other still cites it");
    assert.deepEqual(
      uses.claims.map(({ id, states }) => [id, states["locator-validity"]]),
      [["C-0100", "not_run"]],
      "a passage checked in the other record has to be looked for again",
    );
    assert.match((await call("library.source.citation", { qualifiedRef: MINE })).bibtex, /@/);

    // An edit made on it later is what it says.
    await call("library.source.edit", { qualifiedRef: MINE, fields: { title: "Edited since" } });
    assert.equal(
      (await call("library.source", { qualifiedRef: MINE })).metadata.title,
      "Edited since",
    );
    const { records } = await call("library.source.history", { qualifiedRef: MINE });
    assert.deepEqual(
      records.map(({ before, after }) => [before, after]),
      [[1, 2]],
    );
    // Nothing recorded was rewritten.
    assert.deepEqual(files(fixture.thesisRoot), before.records);

    // A reference is not merged with itself, by either of its refs, nor across libraries.
    const itself = await raw("library.merge", { qualifiedRef: MINE, otherRef: THEIRS, keep: [] });
    assert.equal(errorOf(itself).code, "invalid_params");
    const across = await raw("library.merge", {
      qualifiedRef: MINE,
      otherRef: "lab-shared:S-0001",
      keep: [],
    });
    assert.equal(errorOf(across).code, "rejected");
    assert.notEqual(key, "");
  }));

test("split, each reference is what it was, with what was made on it", () =>
  withHarness(async (harness) => {
    const { call, raw } = harness;
    const { opened } = await useBoth(harness);
    const theirs = await call("library.source", { qualifiedRef: THEIRS });
    const mine = await call("library.source", { qualifiedRef: MINE });
    assert.equal(errorOf(await raw("library.split", { qualifiedRef: MINE })).code, "rejected");
    await call("library.merge", { qualifiedRef: MINE, otherRef: THEIRS, keep: ["title", "year"] });

    const { records } = await call("library.split.preview", { qualifiedRef: MINE });
    // The fixture gives each a PDF already.
    assert.deepEqual(
      records.map(({ qualifiedRef, title, files: pdfs }) => [qualifiedRef, title, pdfs]),
      [
        [MINE, mine.metadata.title, 2],
        [THEIRS, theirs.metadata.title, 2],
      ],
    );
    assert.deepEqual(await call("library.split", { qualifiedRef: MINE }), {
      qualifiedRef: MINE,
      otherRef: THEIRS,
    });
    assert.deepEqual(await call("library.source", { qualifiedRef: MINE }), mine);
    assert.deepEqual(await call("library.source", { qualifiedRef: THEIRS }), theirs);
    const notes = await call("annotations.list", {
      qualifiedRef: THEIRS,
      byteHash: opened.byteHash,
    });
    assert.equal(notes.annotations[0]?.ref, THEIRS);
    const uses = await call("library.source.uses", { qualifiedRef: THEIRS });
    assert.equal(uses.claims[0]?.states["locator-validity"], "pass");
    assert.deepEqual(uses.manuscripts, ["text/main.tex"]);
    assert.deepEqual((await call("library.source.uses", { qualifiedRef: MINE })).claims, []);

    // Joined again, and split again: each is a decision of its own.
    await call("library.merge", { qualifiedRef: MINE, otherRef: THEIRS, keep: ["title", "year"] });
    assert.equal((await call("library.source", { qualifiedRef: THEIRS })).qualifiedRef, MINE);
    await call("library.split", { qualifiedRef: MINE });
    assert.equal((await call("library.source", { qualifiedRef: THEIRS })).qualifiedRef, THEIRS);
  }));

test("three references: a split undoes the last join only, and an exclusion takes all of it out and back", () =>
  withHarness(async ({ call, raw }) => {
    const [a, b, c] = ["thesis:S-0004", "thesis:S-0005", "thesis:S-0006"] as const;
    await call("library.merge", { qualifiedRef: b, otherRef: c, keep: [] });
    await call("library.merge", { qualifiedRef: a, otherRef: b, keep: [] });
    assert.equal((await call("library.source", { qualifiedRef: c })).qualifiedRef, a);
    assert.equal((await call("library.source", { qualifiedRef: a })).metadata.joined?.records, 3);

    const { id } = await call("library.source.exclude", { qualifiedRef: a });
    for (const ref of [a, b, c])
      assert.equal(errorOf(await raw("library.source", { qualifiedRef: ref })).code, "not_found");
    await call("imports.promote", { id, libraryId: "thesis" });
    assert.equal((await call("library.source", { qualifiedRef: c })).qualifiedRef, a);

    await call("library.split", { qualifiedRef: a });
    assert.equal((await call("library.source", { qualifiedRef: a })).metadata.joined, undefined);
    assert.equal((await call("library.source", { qualifiedRef: c })).qualifiedRef, b);
  }));
