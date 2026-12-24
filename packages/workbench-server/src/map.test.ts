import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { link, mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { formatNote, layoutRelative, type Note } from "@kinquiria/core";
import { buildAnchor } from "@kinquiria/library";
import { type Canvas, serializeCanvas } from "./json-canvas.js";
import type { Harness } from "./test-support.js";
import { errorOf, withHarness } from "./test-support.js";

const MAP = "maps/fatigue.canvas";
const revisionOf = (text: string | Buffer) =>
  `sha256:${createHash("sha256").update(text).digest("hex")}`;
const abs = (h: Harness, path: string) => join(h.fixture.projectDir, path);
const read = (h: Harness, path = MAP) => readFileSync(abs(h, path), "utf8");
const put = async (h: Harness, path: string, content: string | Buffer) => {
  await mkdir(join(abs(h, path), ".."), { recursive: true });
  await writeFile(abs(h, path), content);
};
type Changed = { event: string; data: { path: string; revision: string } };
const mapEvents = (h: Harness) => h.events.filter((e) => e.event === "map.changed") as Changed[];
const box = { x: 0, y: 0, width: 100, height: 50 };
const canvasOf = (...nodes: object[]): Canvas =>
  ({ nodes: nodes.map((n, i) => ({ id: `n${i}`, ...box, ...n })), edges: [] }) as unknown as Canvas;
const fileNode = (file: string) => ({ type: "file", file });

test("list returns every .canvas file with its counts and a sha256 revision", () =>
  withHarness(async (h) => {
    await put(h, "deep/er/other.canvas", serializeCanvas({ nodes: [], edges: [] }));
    await put(h, "notes.txt", "not a canvas");
    await put(h, "node_modules/x/hidden.canvas", serializeCanvas({}));
    await put(h, ".git/hidden.canvas", serializeCanvas({}));
    const { maps: rows } = await h.call("map.list", {});
    assert.deepEqual(rows, [
      {
        path: "deep/er/other.canvas",
        nodes: 0,
        edges: 0,
        revision: revisionOf(read(h, "deep/er/other.canvas")),
      },
      { path: MAP, nodes: 4, edges: 3, revision: revisionOf(read(h)) },
    ]);
  }));

test("list shows a canvas that is not valid, with the first problem, and does not drop it", () =>
  withHarness(async (h) => {
    await put(h, "bad.canvas", '{"nodes":[{"id":"a"}]}');
    await put(h, "worse.canvas", "{ not json");
    const { maps: rows } = await h.call("map.list", {});
    const bad = rows.find((r) => r.path === "bad.canvas");
    assert.match(bad?.problem ?? "", /nodes\[0\]\.type: required/);
    assert.deepEqual([bad?.nodes, bad?.edges], [0, 0]);
    assert.match(rows.find((r) => r.path === "worse.canvas")?.problem ?? "", /not valid JSON/);
    assert.equal(rows.find((r) => r.path === MAP)?.problem, undefined);
  }));

test("read returns the canvas as stored, its revision and an embed for each file node", () =>
  withHarness(async (h) => {
    const result = await h.call("map.read", { path: MAP });
    assert.deepEqual(result.canvas, JSON.parse(read(h)));
    assert.equal(result.revision, revisionOf(read(h)));
    const files = (result.canvas.nodes ?? []).filter((n) => n.type === "file");
    assert.equal(files.length, 2);
    assert.deepEqual(result.embeds.note1, {
      kind: "note",
      title: "Reading notes: Okonkwo 2019",
      excerpt: "Stiffness loss accelerated once the load ratio drifted between blocks.",
      anchor: "thesis:S-0001#p3",
    });
    assert.deepEqual(result.embeds.gone, { kind: "missing" });
    assert.deepEqual(Object.keys(result.embeds).sort(), ["gone", "note1"]);
  }));

test("a wikilink to a library reference is resolved when the qualified reference exists", () =>
  withHarness(async (h) => {
    const result = await h.call("map.read", { path: MAP });
    assert.deepEqual(result.links.claimText, [
      { target: "ref:thesis:S-0001", kind: "ref", resolved: true },
      { target: "C-004", kind: "claim", resolved: false, unchecked: true },
    ]);
    // A node with no wikilink has no entry.
    assert.deepEqual(Object.keys(result.links), ["claimText"]);
  }));

test("wikilinks: aliases and headings are cut, repeats listed once, unknown refs unresolved", () =>
  withHarness(async (h) => {
    await put(
      h,
      "w.canvas",
      serializeCanvas(
        canvasOf({
          type: "text",
          text: "[[ref:thesis:S-0002|Two]] [[ref:thesis:S-0002]] [[ref:thesis:S-9999]] [[ref:lab-shared:S-0001#x]] [[ref:okonkwo2019]] [[ref:nolib:S-1]] [[Some note#Heading]] [[ ]] [[C-12|c]] plain [single]",
        }),
      ),
    );
    const { links } = await h.call("map.read", { path: "w.canvas" });
    assert.deepEqual(links.n0, [
      { target: "ref:thesis:S-0002", kind: "ref", resolved: true },
      { target: "ref:thesis:S-9999", kind: "ref", resolved: false },
      { target: "ref:lab-shared:S-0001", kind: "ref", resolved: true },
      { target: "ref:okonkwo2019", kind: "ref", resolved: false },
      { target: "ref:nolib:S-1", kind: "ref", resolved: false },
      { target: "Some note", kind: "other", resolved: false, unchecked: true },
      { target: "C-12", kind: "claim", resolved: false, unchecked: true },
    ]);
  }));

test("embeds: notes take the first heading or the file name, about 200 characters, optional anchor", () =>
  withHarness(async (h) => {
    const long = "word ".repeat(100);
    await put(h, "n/plain.md", "No heading here.\nSecond line.\n");
    await put(h, "n/long.md", `---\ntags: [a]\n---\n\n## Second level\n\n${long}\n`);
    await put(h, "n/quoted.md", '---\nanchor: "doc:1#p2"\n---\n# Quoted\nbody');
    await put(h, "n/late.md", "text\n---\nanchor: not-front-matter\n---\n");
    await put(h, "n/empty.md", "");
    await put(
      h,
      "e.canvas",
      serializeCanvas(
        canvasOf(
          fileNode("n/plain.md"),
          fileNode("n/long.md"),
          fileNode("n/quoted.md"),
          fileNode("n/late.md"),
          fileNode("n/empty.md"),
        ),
      ),
    );
    const { embeds } = await h.call("map.read", { path: "e.canvas" });
    assert.deepEqual(embeds.n0, {
      kind: "note",
      title: "plain",
      excerpt: "No heading here. Second line.",
    });
    const longNote = embeds.n1;
    assert.equal(longNote?.kind, "note");
    if (longNote?.kind === "note") {
      assert.equal(longNote.title, "Second level");
      assert.equal(longNote.anchor, undefined);
      assert.ok(longNote.excerpt.length >= 190 && longNote.excerpt.length <= 201);
      assert.ok(longNote.excerpt.endsWith("…"));
      assert.ok(longNote.excerpt.startsWith("word word"));
    }
    assert.deepEqual(embeds.n2, {
      kind: "note",
      title: "Quoted",
      excerpt: "body",
      anchor: "doc:1#p2",
    });
    assert.equal((embeds.n3 as { anchor?: string }).anchor, undefined);
    assert.deepEqual(embeds.n4, { kind: "note", title: "empty", excerpt: "" });
  }));

test("embeds: a note on a passage says the passage, in one line", () =>
  withHarness(async (h) => {
    const quote = "stiffness loss\n  accelerated";
    const { asset, selectors, rects } = buildAnchor({
      asset: `sha256:${"a".repeat(64)}`,
      page: 1,
      rects: [[72, 74, 400, 16]],
      quote: { pageText: quote, start: 0, end: quote.length },
    });
    const file = layoutRelative("notes", "load-ratio.md");
    const note = {
      reference: {
        id: "R-0a1b2c3d",
        type: "source-passage",
        created: "2026-10-12T10:00:00.000Z",
        origin: { by: "person", actor: { id: "human:owner" }, project: "p", from: "pdf" },
        title: "Load ratio",
        tags: [],
        anchor: {
          target: { source: "thesis:S-0001" },
          locator: { assetId: asset, selectors },
          rects,
        },
      },
      body: "Check it against ours.",
    };
    await put(h, file, formatNote(note as unknown as Note));
    await put(h, "maps/passage.canvas", serializeCanvas(canvasOf(fileNode(file))));
    const { embeds } = await h.call("map.read", { path: "maps/passage.canvas" });
    assert.equal((embeds.n0 as { quote?: string }).quote, "stiffness loss accelerated");
  }));

test("embeds: an image, a .tex file and a PDF, and anything not in the project is missing", () =>
  withHarness(async (h) => {
    await put(h, "img/plot.PNG", Buffer.from("89504e470d0a1a0a", "hex"));
    const kept = layoutRelative("keptOutputs", "fit.png");
    await put(h, kept, Buffer.from("89504e470d0a1a0a", "hex"));
    await put(h, "manuscript/intro.tex", "\\section{x}");
    await put(h, "papers/a.pdf", "%PDF-1.4");
    await put(h, "data/blob.bin", Buffer.from([0, 1]));
    await mkdir(abs(h, "adir"), { recursive: true });
    await writeFile(join(h.fixture.dir, "outside.md"), "# Outside");
    await symlink(join(h.fixture.dir, "outside.md"), abs(h, "link.md"));
    await put(
      h,
      "k.canvas",
      serializeCanvas(
        canvasOf(
          fileNode("img/plot.PNG"),
          fileNode("manuscript/intro.tex"),
          fileNode("papers/a.pdf"),
          fileNode("data/blob.bin"),
          fileNode("adir"),
          fileNode("../outside.md"),
          fileNode("link.md"),
          fileNode("/etc/passwd"),
          { type: "file", file: "img/plot.PNG", subpath: "#x" },
          fileNode(kept),
        ),
      ),
    );
    await put(
      h,
      layoutRelative("keptOutputRecords", "fit.png.artifact.json"),
      JSON.stringify({ source: { notebook: "analysis/fit.ipynb" } }),
    );
    const { embeds } = await h.call("map.read", { path: "k.canvas" });
    assert.deepEqual(embeds.n0, { kind: "image" });
    assert.deepEqual(embeds.n1, { kind: "file", mediaType: "application/x-tex" });
    assert.deepEqual(embeds.n2, { kind: "file", mediaType: "application/pdf" });
    assert.deepEqual(embeds.n3, { kind: "file", mediaType: "application/octet-stream" });
    for (const id of ["n4", "n5", "n6", "n7"])
      assert.deepEqual(embeds[id], { kind: "missing" }, id);
    assert.deepEqual(embeds.n8, { kind: "image" });
    assert.deepEqual(embeds.n9, { kind: "image", madeIn: "analysis/fit.ipynb" });
  }));

test("read refuses a non-canvas, a path outside the project, a symlink, a missing and an invalid file", () =>
  withHarness(async (h) => {
    await writeFile(join(h.fixture.dir, "outside.canvas"), serializeCanvas({}));
    await symlink(join(h.fixture.dir, "outside.canvas"), abs(h, "link.canvas"));
    await put(h, "notes.txt", "x");
    await put(h, "bad.canvas", '{"edges":[{"id":"e","fromNode":"a"}]}');
    for (const [path, code] of [
      ["notes.txt", "rejected"],
      ["../outside.canvas", "rejected"],
      ["link.canvas", "rejected"],
      ["maps", "rejected"],
      ["nope.canvas", "not_found"],
      ["bad.canvas", "rejected"],
    ] as const)
      assert.equal(errorOf(await h.raw("map.read", { path })).code, code, path);
    assert.match(
      errorOf(await h.raw("map.read", { path: "bad.canvas" })).message,
      /edges\[0\]\.toNode: required/,
    );
  }));

test("save writes the canvas, returns the new revision and sends map.changed", () =>
  withHarness(async (h) => {
    const before = await h.call("map.read", { path: MAP });
    const next = { ...before.canvas, nodes: [...(before.canvas.nodes ?? [])].slice(1), edges: [] };
    const { revision } = await h.call("map.save", {
      path: MAP,
      canvas: next,
      baseRevision: before.revision,
    });
    assert.equal(read(h), serializeCanvas(next));
    assert.equal(revision, revisionOf(read(h)));
    assert.deepEqual(mapEvents(h), [{ event: "map.changed", data: { path: MAP, revision } }]);
    const after = await h.call("map.read", { path: MAP });
    assert.equal(after.revision, revision);
  }));

test("save keeps keys the app does not know, in the file", () =>
  withHarness(async (h) => {
    const before = await h.call("map.read", { path: MAP });
    const extra = {
      ...before.canvas,
      metadata: { by: "obsidian" },
      nodes: (before.canvas.nodes ?? []).map((n, i) => (i === 0 ? { ...n, "x-mine": [1] } : n)),
    };
    await h.call("map.save", { path: MAP, canvas: extra, baseRevision: before.revision });
    const stored = JSON.parse(read(h));
    assert.deepEqual(stored.metadata, { by: "obsidian" });
    assert.deepEqual(stored.nodes[0]["x-mine"], [1]);
  }));

test("save refuses a stale revision with conflict and data.revision, and writes nothing", () =>
  withHarness(async (h) => {
    const before = await h.call("map.read", { path: MAP });
    const outside = serializeCanvas({ nodes: [], edges: [] });
    await writeFile(abs(h, MAP), outside);
    const response = await h.raw("map.save", {
      path: MAP,
      canvas: before.canvas,
      baseRevision: before.revision,
    });
    assert.equal(errorOf(response).code, "conflict");
    assert.deepEqual(!response.ok && response.error.data, { revision: revisionOf(outside) });
    assert.equal(read(h), outside);
    assert.deepEqual(mapEvents(h), []);
  }));

test("save refuses an invalid canvas as invalid_params naming the first problem, and writes nothing", () =>
  withHarness(async (h) => {
    const before = await h.call("map.read", { path: MAP });
    const bad = { nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 1, height: 1 }] };
    const response = await h.raw("map.save", {
      path: MAP,
      canvas: bad,
      baseRevision: before.revision,
    });
    const error = errorOf(response);
    assert.equal(error.code, "invalid_params");
    assert.match(error.message, /nodes\[0\]\.text: required/);
    assert.equal(revisionOf(read(h)), before.revision);
    const dangling = await h.raw("map.save", {
      path: MAP,
      canvas: { edges: [{ id: "e", fromNode: "a", toNode: "b" }] },
      baseRevision: before.revision,
    });
    assert.equal(errorOf(dangling).code, "invalid_params");
    assert.deepEqual(mapEvents(h), []);
  }));

test("save is atomic: a temporary file replaces the old one by rename and none is left behind", () =>
  withHarness(async (h) => {
    const dir = abs(h, "maps");
    const before = await h.call("map.read", { path: MAP });
    // A second name for the same inode keeps the old bytes: an in-place write would change them.
    await link(join(dir, "fatigue.canvas"), join(dir, "old.txt"));
    const big = {
      ...before.canvas,
      nodes: [
        ...(before.canvas.nodes ?? []),
        { id: "big", type: "text" as const, text: "x".repeat(200_000), ...box },
      ],
    };
    await h.call("map.save", { path: MAP, canvas: big, baseRevision: before.revision });
    assert.equal(read(h), serializeCanvas(big));
    assert.equal(readFileSync(join(dir, "old.txt"), "utf8"), serializeCanvas(before.canvas));
    assert.deepEqual(readdirSync(dir).sort(), ["fatigue.canvas", "old.txt"]);
  }));

test("save is confined to existing .canvas files inside the project", () =>
  withHarness(async (h) => {
    await writeFile(join(h.fixture.dir, "outside.canvas"), "keep");
    await symlink(join(h.fixture.dir, "outside.canvas"), abs(h, "link.canvas"));
    await put(h, "notes.txt", "keep");
    const canvas = { nodes: [], edges: [] };
    for (const [path, code] of [
      ["notes.txt", "rejected"],
      ["../outside.canvas", "rejected"],
      ["link.canvas", "rejected"],
      ["absent.canvas", "not_found"],
    ] as const)
      assert.equal(
        errorOf(await h.raw("map.save", { path, canvas, baseRevision: "sha256:x" })).code,
        code,
        path,
      );
    assert.equal(readFileSync(join(h.fixture.dir, "outside.canvas"), "utf8"), "keep");
    assert.equal(readFileSync(abs(h, "notes.txt"), "utf8"), "keep");
  }));

test("create writes an empty canvas, makes parent folders, announces it and refuses an existing file", () =>
  withHarness(async (h) => {
    const { revision } = await h.call("map.create", { path: "maps/new/idea.canvas" });
    assert.equal(read(h, "maps/new/idea.canvas"), serializeCanvas({ nodes: [], edges: [] }));
    assert.equal(revision, revisionOf(read(h, "maps/new/idea.canvas")));
    assert.deepEqual(mapEvents(h), [
      { event: "map.changed", data: { path: "maps/new/idea.canvas", revision } },
    ]);
    const { maps: listed } = await h.call("map.list", {});
    assert.ok(listed.some((r) => r.path === "maps/new/idea.canvas" && r.nodes === 0));
    const before = read(h);
    for (const path of [MAP, "maps/new/idea.canvas"]) {
      const error = errorOf(await h.raw("map.create", { path }));
      assert.equal(error.code, "rejected", path);
      assert.match(error.message, /already exists/);
    }
    assert.equal(read(h), before);
    for (const path of ["notes.txt", "../x.canvas", "maps"])
      assert.equal(errorOf(await h.raw("map.create", { path })).code, "rejected", path);
    assert.deepEqual(readdirSync(abs(h, "maps/new")), ["idea.canvas"]);
  }));

test("rename moves the map's file in its folder and never over another; delete removes it and what it showed stays", () =>
  withHarness(async (h) => {
    const made = await h.call("map.create", { path: "maps/idea.canvas" });
    const moved = await h.call("map.rename", { path: "maps/idea.canvas", name: "Better idea" });
    assert.deepEqual(moved, { path: "maps/Better idea.canvas", revision: made.revision });
    assert.deepEqual(
      (await h.call("map.list", {})).maps.map(({ path }) => path).sort(),
      ["maps/Better idea.canvas", MAP].sort(),
    );
    assert.deepEqual(
      mapEvents(h)
        .slice(-2)
        .map(({ data }) => [data.path, data.revision === "absent"]),
      [
        ["maps/Better idea.canvas", false],
        ["maps/idea.canvas", true],
      ],
    );
    const taken = await h.raw("map.rename", { path: MAP, name: "Better idea" });
    assert.equal(errorOf(taken).code, "rejected");
    assert.equal(
      errorOf(await h.raw("map.rename", { path: MAP, name: "../up" })).code,
      "invalid_params",
    );
    assert.equal(
      errorOf(await h.raw("map.rename", { path: "maps/none.canvas", name: "x" })).code,
      "not_found",
    );

    const shown = Object.values((await h.call("map.read", { path: MAP })).embeds).length;
    assert.ok(shown > 0);
    const notes = (await h.call("notes.list", {})).notes.length;
    await h.call("map.delete", { path: MAP });
    assert.deepEqual(
      (await h.call("map.list", {})).maps.map(({ path }) => path),
      ["maps/Better idea.canvas"],
    );
    assert.equal((await h.call("notes.list", {})).notes.length, notes);
    assert.equal(errorOf(await h.raw("map.delete", { path: MAP })).code, "not_found");
  }));

test("an outside edit of a .canvas file sends map.changed once, a save is not repeated", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { createFixtureProject } = await import("./fixture.js");
  const { createWorkbenchServer } = await import("./server.js");
  const { NOW } = await import("./test-support.js");
  const dir = await mkdtemp(join(tmpdir(), "wb-map-watch-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
  });
  const events: { path: string; revision: string }[] = [];
  server.subscribe((event) => {
    if (event.event === "map.changed") events.push(event.data as Changed["data"]);
  });
  const wait = async (until: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !until(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 50));
  };
  try {
    const outside = serializeCanvas({ nodes: [], edges: [] });
    await writeFile(join(fixture.projectDir, MAP), outside);
    await wait(() => events.length > 0);
    assert.deepEqual(events, [{ path: MAP, revision: revisionOf(outside) }]);
    const mine = serializeCanvas({ nodes: [], edges: [], note: "mine" });
    const response = await server.handle({
      id: "s1",
      method: "map.save",
      params: { path: MAP, canvas: JSON.parse(mine), baseRevision: revisionOf(outside) },
    });
    assert.ok(response.ok);
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.deepEqual(
      events.map((e) => e.revision),
      [revisionOf(outside), revisionOf(mine)],
    );
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("the fixture's map is a valid canvas with each node and edge kind the Map view needs", () =>
  withHarness(async (h) => {
    const { canvas } = await h.call("map.read", { path: MAP });
    assert.deepEqual((canvas.nodes ?? []).map((n) => n.type).sort(), [
      "file",
      "file",
      "group",
      "text",
    ]);
    assert.equal(canvas.edges?.length, 3);
    assert.equal(canvas.edges?.filter((e) => e.label !== undefined).length, 1);
  }));

test("maps are found by type in any folder, with no configuration, and one made by name goes where new maps go", () =>
  withHarness(async (h) => {
    await put(h, "notes-viz/idea.canvas", serializeCanvas({ nodes: [], edges: [] }));
    await put(h, "a/b/c/deep.canvas", serializeCanvas({ nodes: [], edges: [] }));
    const paths = (await h.call("map.list", {})).maps.map((r) => r.path);
    assert.deepEqual(paths, ["a/b/c/deep.canvas", MAP, "notes-viz/idea.canvas"]);

    const made = await h.call("map.create", { name: "fresh.canvas" });
    assert.equal(made.path, "maps/fresh.canvas");
    assert.equal(read(h, made.path), serializeCanvas({ nodes: [], edges: [] }));
    assert.ok((await h.call("map.list", {})).maps.some((r) => r.path === made.path));
    // A map can be made with what it holds: all of it or none.
    const canvas = {
      nodes: [{ id: "a", type: "text", text: "fatigue", x: 0, y: 0, width: 180, height: 48 }],
      edges: [],
    } as const;
    const full = await h.call("map.create", { name: "full.canvas", canvas });
    assert.equal(read(h, full.path), serializeCanvas(canvas));
    const wrong = { nodes: [{ ...canvas.nodes[0], x: 0.5 }], edges: [] };
    const refused = errorOf(await h.raw("map.create", { name: "wrong.canvas", canvas: wrong }));
    assert.equal(refused.code, "invalid_params");
    assert.ok(!(await h.call("map.list", {})).maps.some((r) => r.path.includes("wrong")));
    for (const params of [{}, { path: "x.canvas", name: "y.canvas" }])
      assert.equal(errorOf(await h.raw("map.create", params)).code, "invalid_params");
  }));
