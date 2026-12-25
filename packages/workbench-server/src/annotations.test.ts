import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative, parseNote } from "@kinquiria/core";
import { buildAnchor, parseAnnotation } from "@kinquiria/library";
import { createAnnotationsService } from "./annotations.js";
import { InvalidParams, type MethodError } from "./errors.js";
import { errorOf, withHarness } from "./test-support.js";

const A = `sha256:${"a".repeat(64)}`;
const B = `sha256:${"b".repeat(64)}`;
const TEXT = "Under spectrum B the mean life to failure of adhesive T1 was 231 400 cycles.";
const anchorOn = (asset: string, page = 3) =>
  buildAnchor({
    asset,
    page,
    rects: [[10, 20, 100, 12]],
    quote: { pageText: TEXT, start: 21, end: 51 },
  });
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof InvalidParams ? "invalid_params" : (error as MethodError).code;
  }
  return "none";
};

async function withService(
  run: (ctx: {
    dir: string;
    service: ReturnType<typeof createAnnotationsService>;
    changes: number;
    again(): ReturnType<typeof createAnnotationsService>;
  }) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "wb-annotations-"));
  const ctx = { dir, changes: 0 } as {
    dir: string;
    service: ReturnType<typeof createAnnotationsService>;
    changes: number;
    again(): ReturnType<typeof createAnnotationsService>;
  };
  let tick = 0;
  const make = () =>
    createAnnotationsService({
      projectDir: dir,
      now: () => new Date(Date.UTC(2026, 10, 2, 10, 0, tick++)),
      changed: () => void ctx.changes++,
    });
  ctx.service = make();
  ctx.again = make;
  try {
    await run(ctx);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("a note is one Markdown file under the notes folder that any reader can parse, and it comes back after a restart", () =>
  withService(async ({ dir, service, again }) => {
    const { annotation } = await service.create({
      kind: "note",
      qualifiedRef: "thesis:S-0001",
      title: "Okonkwo 2019",
      text: "Holds only for spectrum B.",
      anchor: anchorOn(A),
    });
    assert.match(
      annotation.notePath,
      new RegExp(
        `^${layoutRelative("notes").replace(/\./g, "\\.")}/okonkwo-2019-p3-[0-9a-f]{8}\\.md$`,
      ),
    );
    assert.match(annotation.id, /^R-[0-9a-f]{8}$/);
    const onDisk = await readFile(join(dir, annotation.notePath), "utf8");
    assert.match(onDisk, /^---\nid: R-[0-9a-f]{8}\ntype: source-passage\n/);
    // The file is a note of core's model, its words are the body, and the quote is in the anchor.
    const parsed = parseNote(onDisk);
    assert.ok("note" in parsed, JSON.stringify(parsed));
    assert.equal(parsed.note.body, "Holds only for spectrum B.");
    assert.equal(parsed.note.reference.id, annotation.id);
    assert.equal(parsed.note.reference.origin.by, "person");
    assert.equal(parsed.note.reference.origin.from, "pdf");
    assert.equal(parsed.note.reference.origin.actor.id, `human:${userInfo().username}`);
    // The project is the `project.id` of project.yaml, or the folder's name when there is none.
    assert.equal(parsed.note.reference.origin.project, basename(dir));
    assert.equal(parseAnnotation(onDisk)?.text, "Holds only for spectrum B.");
    // A new service over the same folder: nothing is held in memory.
    const listed = await again().list({ qualifiedRef: "thesis:S-0001", byteHash: A });
    assert.equal(listed.annotations.length, 1);
    assert.equal(listed.annotations[0]?.text, "Holds only for spectrum B.");
    assert.equal(listed.annotations[0]?.current, true);
    assert.equal(listed.annotations[0]?.ref, "thesis:S-0001");
  }));

test("a highlight has no text and a note needs some", () =>
  withService(async ({ service }) => {
    const base = { qualifiedRef: "thesis:S-0001", anchor: anchorOn(A) };
    const h = await service.create({ kind: "highlight", ...base });
    assert.equal(h.annotation.text, "");
    assert.equal(await code(service.create({ kind: "note", ...base })), "rejected");
    assert.equal(await code(service.create({ kind: "highlight", ...base, text: "x" })), "rejected");
    // Adding text turns a highlight into a note; clearing a note's text is refused.
    const made = await service.update({ id: h.annotation.id, text: "now a note" });
    assert.equal(made.annotation.kind, "note");
    assert.equal(await code(service.update({ id: h.annotation.id, text: "  " })), "rejected");
    assert.equal(
      await code(service.update({ id: h.annotation.id, kind: "highlight" })),
      "rejected",
    );
  }));

test("the same passage highlighted twice is one highlight; another page, another PDF or a note is another", () =>
  withService(async (ctx) => {
    const { service, dir } = ctx;
    const base = { qualifiedRef: "thesis:S-0001", anchor: anchorOn(A) };
    const first = await service.create({ kind: "highlight", ...base });
    const changes = ctx.changes;
    const again = await service.create({ kind: "highlight", ...base });
    assert.equal(again.annotation.id, first.annotation.id);
    assert.equal(again.annotation.notePath, first.annotation.notePath);
    assert.equal(ctx.changes, changes);
    // In another colour it is the same highlight, with the new colour.
    const green = await service.create({ kind: "highlight", ...base, color: "green" });
    assert.deepEqual([green.annotation.id, green.annotation.color], [first.annotation.id, "green"]);
    // After a restart too: it is found in the files, not remembered.
    assert.equal(
      (await ctx.again().create({ kind: "highlight", ...base })).annotation.id,
      first.annotation.id,
    );
    for (const other of [
      { kind: "highlight" as const, qualifiedRef: "thesis:S-0001", anchor: anchorOn(A, 4) },
      { kind: "highlight" as const, qualifiedRef: "thesis:S-0002", anchor: anchorOn(A) },
      { kind: "highlight" as const, path: "papers/a.pdf", anchor: anchorOn(A) },
      { kind: "note" as const, ...base, text: "What it means" },
    ])
      assert.notEqual((await service.create(other)).annotation.id, first.annotation.id);
    assert.equal((await readdir(layoutPath(dir, "notes"))).length, 5);
  }));

test("a list holds the PDF's annotations by reference, by file or by the bytes, with `current` told apart", () =>
  withService(async ({ service }) => {
    await service.create({
      kind: "highlight",
      qualifiedRef: "thesis:S-0001",
      anchor: anchorOn(A, 2),
    });
    await service.create({
      kind: "highlight",
      qualifiedRef: "thesis:S-0001",
      anchor: anchorOn(B, 1),
    });
    await service.create({ kind: "highlight", path: "papers/x.pdf", anchor: anchorOn(A, 5) });
    await service.create({
      kind: "highlight",
      qualifiedRef: "thesis:S-0002",
      anchor: anchorOn(`sha256:${"c".repeat(64)}`),
    });
    const byRef = await service.list({ qualifiedRef: "thesis:S-0001", byteHash: B });
    assert.deepEqual(
      byRef.annotations.map((a) => [a.anchor.page, a.current]),
      [
        [1, true],
        [2, false],
      ],
    );
    // The same bytes under another name show the marks made on them.
    const byFile = await service.list({ path: "./papers/x.pdf", byteHash: A });
    assert.deepEqual(
      byFile.annotations.map((a) => [a.anchor.page, a.current]),
      [
        [2, true],
        [5, true],
      ],
    );
    assert.equal(
      (await service.list({ path: "papers/none.pdf", byteHash: `sha256:${"d".repeat(64)}` }))
        .annotations.length,
      0,
    );
    assert.equal(await code(service.list({ byteHash: A })), "invalid_params");
  }));

test("an edit rewrites the file, a delete removes it, and other notes are untouched", () =>
  withService(async (ctx) => {
    const { dir, service } = ctx;
    await mkdir(layoutPath(dir, "notes"), { recursive: true });
    await writeFile(layoutPath(dir, "notes", "plain.md"), "# Plain\n\nno anchor here\n");
    const a = await service.create({
      kind: "note",
      path: "p.pdf",
      text: "one",
      anchor: anchorOn(A),
    });
    const b = await service.create({ kind: "highlight", path: "p.pdf", anchor: anchorOn(A, 4) });
    const edited = await service.update({ id: a.annotation.id, text: "one, edited" });
    assert.equal(edited.annotation.text, "one, edited");
    assert.notEqual(edited.annotation.updated, a.annotation.created);
    assert.equal(
      parseAnnotation(await readFile(join(dir, a.annotation.notePath), "utf8"))?.text,
      "one, edited",
    );
    await service.delete({ id: b.annotation.id });
    assert.deepEqual(
      (await readdir(layoutPath(dir, "notes"))).filter((n) => !n.startsWith(".")).sort(),
      ["plain.md", basename(a.annotation.notePath)].sort(),
    );
    assert.equal(await code(service.delete({ id: b.annotation.id })), "not_found");
    assert.equal(await code(service.delete({ id: "../../x" })), "invalid_params");
    assert.equal(ctx.changes, 4);
  }));

test("a note that is edited by hand is read back; a damaged anchor is not an annotation", () =>
  withService(async ({ dir, service }) => {
    const { annotation } = await service.create({
      kind: "note",
      path: "p.pdf",
      text: "first",
      anchor: anchorOn(A),
    });
    const file = join(dir, annotation.notePath);
    const text = (await readFile(file, "utf8")).replace("first", "written in another editor");
    await writeFile(file, text);
    assert.equal(
      (await service.list({ path: "p.pdf", byteHash: A })).annotations[0]?.text,
      "written in another editor",
    );
    await writeFile(file, text.replace(/anchor: .*/, "anchor: {broken"));
    assert.equal((await service.list({ path: "p.pdf", byteHash: A })).annotations.length, 0);
  }));

test("an anchor that is not a PDF anchor, or text that is too long, is refused", () =>
  withService(async ({ service }) => {
    const bad = { asset: "nope", page: 1, selectors: [], rects: [] };
    assert.equal(
      await code(service.create({ kind: "highlight", path: "p.pdf", anchor: bad })),
      "invalid_params",
    );
    assert.equal(
      await code(
        service.create({
          kind: "note",
          path: "p.pdf",
          text: "x".repeat(100_001),
          anchor: anchorOn(A),
        }),
      ),
      "invalid_params",
    );
  }));

test("a region with no text layer is annotated by its rectangle alone", () =>
  withService(async ({ dir, service }) => {
    const region = buildAnchor({ asset: A, page: 2, rects: [[5, 6, 70, 40]] });
    const { annotation } = await service.create({
      kind: "note",
      path: "scan.pdf",
      text: "the figure",
      anchor: region,
    });
    assert.equal(annotation.anchor.selectors.length, 1);
    const onDisk = await readFile(join(dir, annotation.notePath), "utf8");
    assert.doesNotMatch(onDisk, /\n> /);
    assert.equal(
      (await service.list({ path: "scan.pdf", byteHash: A })).annotations[0]?.anchor.rects[0]?.[2],
      70,
    );
  }));

test("a person places an annotation again, and it keeps its words, colour and title", () =>
  withService(async ({ dir, service }) => {
    const { annotation } = await service.create({
      kind: "note",
      path: "p.pdf",
      text: "look again",
      color: "green",
      anchor: anchorOn(A),
    });
    const file = join(dir, annotation.notePath);
    await writeFile(
      file,
      (await readFile(file, "utf8")).replace(/^type:/m, 'title: "Mine"\ntype:'),
    );
    const other = `sha256:${"b".repeat(64)}`;
    const placed = await service.update({ id: annotation.id, anchor: anchorOn(other) });
    assert.equal(placed.annotation.anchor.asset, other);
    assert.equal(placed.annotation.current, true);
    assert.equal(placed.annotation.text, "look again");
    assert.equal(placed.annotation.color, "green");
    assert.match(await readFile(file, "utf8"), /^title: "Mine"$/m);
    assert.equal(
      await code(
        service.update({
          id: annotation.id,
          anchor: { asset: "nope", page: 1, selectors: [], rects: [] },
        }),
      ),
      "invalid_params",
    );
  }));

test("through the server: events fire, the note shows up in the notes folder, and a path outside the project cannot be written", () =>
  withHarness(async ({ call, raw, events, fixture }) => {
    const opened = await call("reader.open", { path: "papers/known.pdf" });
    const made = await call("references.create", {
      from: "pdf",
      kind: "highlight",
      path: "papers/known.pdf",
      anchor: anchorOn(opened.byteHash),
    });
    assert.ok(events.some((event) => event.event === "annotations.changed"));
    const listed = await call("notes.list", {});
    assert.ok(listed.notes.some((note) => note.path === made.annotation?.notePath));
    const notePath = made.annotation?.notePath ?? "";
    assert.match((await call("notes.read", { path: notePath })).text, /\S/);
    // A note a map has on its canvas is not deleted: the refusal names the map.
    const map = await call("map.create", { path: "maps/uses.canvas" });
    const { revision } = await call("map.save", {
      path: map.path,
      baseRevision: map.revision,
      canvas: {
        nodes: [{ id: "n", type: "file", file: notePath, x: 0, y: 0, width: 200, height: 80 }],
        edges: [],
      },
    });
    const refused = errorOf(await raw("annotations.delete", { id: made.id }));
    assert.equal(refused.code, "rejected");
    assert.deepEqual(refused.data, {
      uses: [{ kind: "map", path: "maps/uses.canvas", title: "uses" }],
    });
    await call("map.save", {
      path: map.path,
      baseRevision: revision,
      canvas: { nodes: [], edges: [] },
    });
    // So does a manuscript that names it by its id, whatever the command around it.
    const paper = await call("files.create", {
      path: "paper/main.tex",
      text: `Seen before \\kqcite[Fig.~3]{${made.id}}.`,
    });
    const named = errorOf(await raw("annotations.delete", { id: made.id }));
    assert.deepEqual(named.data, {
      uses: [{ kind: "manuscript", path: "paper/main.tex", title: "main.tex" }],
    });
    await call("files.write", {
      path: "paper/main.tex",
      text: "Nothing.",
      baseRevision: paper.revision,
    });
    assert.ok(await call("annotations.delete", { id: made.id }));
    // The note is in the application's folder: a view reads it through `notes.read`, not as a file.
    assert.equal(errorOf(await raw("files.read", { path: notePath })).code, "application_folder");
    assert.equal(errorOf(await raw("annotations.delete", { id: "R-00000000" })).code, "not_found");
    assert.equal(
      errorOf(
        await raw("references.create", {
          from: "pdf",
          kind: "highlight",
          path: "p.pdf",
          anchor: { nope: 1 },
        }),
      ).code,
      "invalid_params",
    );
    void fixture;
  }));

test("a highlight's colour is stored with it, changed by update, kept by a restart, refused when it is not one of the five, and old files have none", () =>
  withService(async ({ dir, service, again }) => {
    const base = { qualifiedRef: "thesis:S-0001", anchor: anchorOn(A) };
    const plain = await service.create({ kind: "highlight", ...base });
    assert.equal(plain.annotation.color, undefined);
    assert.doesNotMatch(await readFile(join(dir, plain.annotation.notePath), "utf8"), /"color"/);

    const green = await service.create({
      kind: "highlight",
      qualifiedRef: base.qualifiedRef,
      anchor: anchorOn(A, 4),
      color: "green",
    });
    assert.equal(green.annotation.color, "green");
    assert.match(
      await readFile(join(dir, green.annotation.notePath), "utf8"),
      /\nview: \{"color":"green","mark":"highlight"\}\n/,
    );
    const listed = await again().list({ qualifiedRef: "thesis:S-0001", byteHash: A });
    assert.deepEqual(listed.annotations.map((a) => a.color).sort(), [undefined, "green"].sort());

    // Changing the colour keeps the note's text and kind; it is allowed on a highlight with no text.
    const note = await service.update({
      id: green.annotation.id,
      text: "now a note",
      color: "pink",
    });
    assert.equal(note.annotation.color, "pink");
    assert.equal(note.annotation.kind, "note");
    const recoloured = await service.update({ id: plain.annotation.id, color: "orange" });
    assert.equal(recoloured.annotation.color, "orange");
    assert.equal(recoloured.annotation.kind, "highlight");
    assert.equal(
      parseAnnotation(await readFile(join(dir, plain.annotation.notePath), "utf8"))?.color,
      "orange",
    );
    // An update that names no colour keeps it.
    assert.equal(
      (await service.update({ id: plain.annotation.id, text: "text" })).annotation.color,
      "orange",
    );

    // Not one of the five: refused, on create and on update, and nothing is written.
    const before = (await readdir(layoutPath(dir, "notes"))).length;
    assert.equal(
      await code(service.create({ kind: "highlight", ...base, color: "magenta" as never })),
      "invalid_params",
    );
    assert.equal(
      await code(service.update({ id: plain.annotation.id, color: "magenta" as never })),
      "invalid_params",
    );
    assert.equal((await readdir(layoutPath(dir, "notes"))).length, before);
  }));

test("tags are saved with the note, replaced by an update, kept when absent, and refused when out of bounds", () =>
  withService(async ({ dir, service, again }) => {
    const made = await service.create({
      kind: "note",
      path: "p.pdf",
      text: "x",
      tags: [" S–N curve ", "s-n curve", 'a "b": c'],
      anchor: anchorOn(A),
    });
    assert.deepEqual(made.annotation.tags, ["S–N curve", 'a "b": c']);
    assert.deepEqual(
      parseAnnotation(await readFile(join(dir, made.annotation.notePath), "utf8"))?.tags,
      ["S–N curve", 'a "b": c'],
    );
    const kept = await service.update({ id: made.annotation.id, text: "y" });
    assert.deepEqual(kept.annotation.tags, ["S–N curve", 'a "b": c']);
    assert.deepEqual((await again().list({ path: "p.pdf", byteHash: A })).annotations[0]?.tags, [
      "S–N curve",
      'a "b": c',
    ]);
    const cleared = await service.update({ id: made.annotation.id, tags: [] });
    assert.equal(cleared.annotation.tags, undefined);
    const base = { kind: "highlight" as const, path: "p.pdf", anchor: anchorOn(A) };
    assert.equal(await code(service.create({ ...base, tags: ["x".repeat(61)] })), "invalid_params");
    assert.equal(
      await code(service.create({ ...base, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) })),
      "invalid_params",
    );
    assert.equal(
      await code(service.update({ id: made.annotation.id, tags: ["x".repeat(61)] })),
      "invalid_params",
    );
  }));
