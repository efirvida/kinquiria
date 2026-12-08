import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { createDocumentService } from "./documents.js";
import { InvalidParams, MethodError } from "./errors.js";
import { validateParams, validateResult } from "./protocol.js";
import { createViewerSettings, readViewerSettings } from "./viewers.js";

const HEAD = "schema: kinquiria.project/1\nproject:\n  title: P\n";
const PROJECT_WITH_MAIN = `${HEAD}locations:\n  manuscript:\n    path: paper/main.tex\n`;

async function withProject(
  yaml: string | undefined,
  run: (ctx: {
    dir: string;
    viewers: ReturnType<typeof createViewerSettings>;
    docs: ReturnType<typeof createDocumentService>;
    changes: string[][];
  }) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "wb-viewers-"));
  if (yaml !== undefined) {
    await mkdir(layoutPath(dir, "applicationFolder"), { recursive: true });
    await writeFile(layoutPath(dir, "projectFile"), yaml);
  }
  const changes: string[][] = [];
  const docs = createDocumentService({
    projectDir: dir,
    changed: (paths) => changes.push([...paths]),
  });
  try {
    await run({
      dir,
      viewers: createViewerSettings({ projectDir: dir, documents: docs }),
      docs,
      changes,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const yamlOf = (dir: string) => readFile(layoutPath(dir, "projectFile"), "utf8");

test("no project.yaml, or none of the keys: no associations and no problem", async () => {
  await withProject(undefined, async ({ dir }) => {
    assert.deepEqual(readViewerSettings(dir), {
      associations: [],
      locationPaths: {},
      problems: [],
    });
  });
  await withProject(HEAD, async ({ dir }) => {
    assert.deepEqual(readViewerSettings(dir), {
      associations: [],
      locationPaths: {},
      problems: [],
    });
  });
});

test("set adds to the front, replaces the viewer of an equal glob in place, and removes", async () => {
  await withProject(HEAD, async ({ dir, viewers, changes }) => {
    await viewers.set({ glob: "*.dat", viewer: "text" });
    await viewers.set({ glob: "notes/*.md", viewer: "manuscript" });
    assert.deepEqual(readViewerSettings(dir).associations, [
      { glob: "notes/*.md", viewer: "manuscript" },
      { glob: "*.dat", viewer: "text" },
    ]);
    await viewers.set({ glob: "*.dat", viewer: "csv" });
    assert.deepEqual(readViewerSettings(dir).associations, [
      { glob: "notes/*.md", viewer: "manuscript" },
      { glob: "*.dat", viewer: "csv" },
    ]);
    await viewers.set({ glob: "notes/*.md", remove: true });
    await viewers.set({ glob: "*.dat", remove: true });
    assert.equal(await yamlOf(dir), HEAD, "an empty list leaves no key behind");
    assert.ok(
      changes.length >= 4 && changes.every((c) => c.includes(layoutRelative("projectFile"))),
    );
  });
});

test("the file is kept byte for byte outside the key: comments, order, quoting, CRLF, unknown keys", async () => {
  const before =
    "# my project\r\nschema: kinquiria.project/1\r\nproject:\r\n  title:   'P'   # keep\r\n\r\nextra_thing: {a: 1,   b: [1,2]}\r\n";
  const after = "\r\n# footer comment\r\nlast: yes\r\n";
  await withProject(before + after, async ({ dir, viewers }) => {
    await viewers.set({ glob: "*.dat", viewer: "text" });
    const once = await yamlOf(dir);
    assert.ok(once.startsWith(before), "everything before is identical");
    assert.ok(once.endsWith(after) || once.includes(after), "the footer is identical");
    assert.match(once, /viewers:\r\n {2}- glob: "\*\.dat"\r\n {4}viewer: "text"\r\n/);
    await viewers.set({ glob: "*.dat", remove: true });
    assert.equal(await yamlOf(dir), before + after);
  });
});

test("editing an existing key in the middle of the file leaves the keys around it untouched", async () => {
  const head = `${HEAD}# a comment\nlibraries: []\n`;
  const tail = "\n# trailing comment\nconventions:\n  citation_style: apa   # style\n";
  // A hand-written block with an extra key per entry; its other keys survive a rewrite of the list.
  const hand = `${head}viewers:\n  - glob: "*.a"\n    viewer: text\n    note: kept\n${tail}`;
  await withProject(hand, async ({ dir, viewers }) => {
    await viewers.set({ glob: "*.b", viewer: "csv" });
    const text = await yamlOf(dir);
    assert.ok(text.startsWith(head));
    assert.ok(text.endsWith(tail), "the key after it, and the comment before it, are identical");
    assert.deepEqual(readViewerSettings(dir).associations, [
      { glob: "*.b", viewer: "csv" },
      { glob: "*.a", viewer: "text" },
    ]);
    assert.match(text, /note: "kept"/);
  });
});

test("a missing final newline is added only to append; a file that does not parse is left alone", async () => {
  await withProject(HEAD.trimEnd(), async ({ dir, viewers }) => {
    await viewers.set({ glob: "*.x", viewer: "text" });
    assert.ok((await yamlOf(dir)).startsWith(`${HEAD.trimEnd()}\nviewers:`));
  });
  const broken = "schema: kinquiria.project/9\nproject:\n  title: x\n";
  await withProject(broken, async ({ dir, viewers, changes }) => {
    await assert.rejects(viewers.set({ glob: "*.x", viewer: "text" }), MethodError);
    assert.equal(await yamlOf(dir), broken);
    assert.deepEqual(changes, []);
    const settings = readViewerSettings(dir);
    assert.deepEqual(settings.associations, []);
    assert.equal(settings.problems.length, 1);
  });
  await withProject(undefined, async ({ viewers }) => {
    await assert.rejects(viewers.set({ glob: "*.x", viewer: "text" }), MethodError);
  });
});

test("set refuses a broken glob, a bad viewer id, and both or neither of viewer and remove", async () => {
  await withProject(HEAD, async ({ dir, viewers }) => {
    for (const params of [
      { glob: "*.{a", viewer: "text" },
      { glob: "/abs", viewer: "text" },
      { glob: "*.a", viewer: "Not A Viewer" },
      { glob: "*.a" },
      { glob: "*.a", viewer: "text", remove: true as const },
    ])
      await assert.rejects(viewers.set(params), InvalidParams);
    assert.equal(await yamlOf(dir), HEAD);
  });
});

test("a broken glob or a malformed entry already in the file is reported, not thrown", async () => {
  const text = `${HEAD}viewers:\n  - glob: "*.{a"\n    viewer: text\n  - glob: "*.ok"\n    viewer: csv\n  - just a string\n  - glob: 3\n    viewer: text\n`;
  await withProject(text, async ({ dir }) => {
    const settings = readViewerSettings(dir);
    assert.deepEqual(
      settings.associations.map((a) => a.glob),
      ["*.{a", "*.ok"],
    );
    assert.equal(
      settings.problems.length,
      2,
      "the two malformed entries; the glob is judged at match time",
    );
  });
  await withProject(`${HEAD}viewers: nope\n`, async ({ dir }) => {
    const settings = readViewerSettings(dir);
    assert.deepEqual(settings.associations, []);
    assert.equal(settings.problems.length, 1);
  });
});

test("locations.manuscript names the main file only when it is a file path inside the project", async () => {
  await withProject(
    `${HEAD}locations:\n  manuscript:\n    path: ./paper//main.md\n`,
    async ({ dir }) => {
      assert.equal(readViewerSettings(dir).manuscriptMain, "paper/main.md");
    },
  );
  for (const path of ["../x.tex", "/abs/x.tex", ""]) {
    await withProject(
      `${HEAD}locations:\n  manuscript:\n    path: "${path}"\n`,
      async ({ dir }) => {
        assert.equal(readViewerSettings(dir).manuscriptMain, undefined, path);
      },
    );
  }
});

test("a project.yaml that is a symlink out of the project is not edited", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-viewers-link-"));
  const outside = await mkdtemp(join(tmpdir(), "wb-viewers-out-"));
  try {
    await writeFile(join(outside, "p.yaml"), HEAD);
    await mkdir(layoutPath(dir, "applicationFolder"));
    await symlink(join(outside, "p.yaml"), layoutPath(dir, "projectFile"));
    await mkdir(join(dir, "x"));
    const docs = createDocumentService({ projectDir: dir, changed: () => undefined });
    const viewers = createViewerSettings({ projectDir: dir, documents: docs });
    await assert.rejects(viewers.set({ glob: "*.a", viewer: "text" }), MethodError);
    assert.equal(await readFile(join(outside, "p.yaml"), "utf8"), HEAD);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("the protocol knows project.viewers.set", () => {
  assert.deepEqual(validateParams("project.viewers.set", { glob: "*.a", viewer: "text" }), []);
  assert.deepEqual(validateParams("project.viewers.set", { glob: "*.a", remove: true }), []);
  assert.deepEqual(validateResult("project.viewers.set", {}), []);
  assert.notDeepEqual(validateParams("project.viewers.set", { viewer: "text" }), []);
});

test("manuscript.build with no path builds locations.manuscript; without one it asks", async () => {
  const { createManuscriptService } = await import("./manuscript.js");
  await withProject(`${PROJECT_WITH_MAIN}`, async ({ dir }) => {
    await mkdir(join(dir, "paper"));
    await writeFile(join(dir, "paper", "main.tex"), "\\title{A}\n");
    const service = createManuscriptService({
      projectDir: dir,
      now: () => new Date(0),
      changed: () => undefined,
      // No PATH: the machine's own LaTeX must not be found here.
      env: {},
    });
    assert.equal((await service.build({})).status, "toolchain_unavailable");
    assert.equal((await service.build({ path: "paper/main.tex" })).status, "toolchain_unavailable");
    await mkdir(layoutPath(dir, "applicationFolder"), { recursive: true });
    await writeFile(layoutPath(dir, "projectFile"), HEAD);
    await assert.rejects(service.build({}), InvalidParams);
    await writeFile(
      layoutPath(dir, "projectFile"),
      `${HEAD}locations:\n  manuscript:\n    path: paper/gone.tex\n`,
    );
    await assert.rejects(service.build({}), MethodError);
  });
});
