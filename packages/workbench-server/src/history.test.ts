import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createHistory, hasVersions, thinned, type Version, wordsChanged } from "./history.js";

const MINUTE = 60_000;
async function start(at = "2026-12-24T10:00:00.000Z") {
  const dir = await mkdtemp(join(tmpdir(), "history-"));
  let clock = Date.parse(at);
  const told: string[][] = [];
  const history = createHistory({
    projectDir: dir,
    now: () => new Date(clock),
    changed: (paths) => told.push([...paths]),
  });
  return {
    dir,
    history,
    told,
    wait: (minutes: number) => {
      clock += minutes * MINUTE;
    },
    end: () => rm(dir, { recursive: true, force: true }),
  };
}
const text = (value: string) => Buffer.from(value);

test("the saves of one sitting are one version, and what was there before the first is another", async () => {
  const h = await start();
  try {
    await h.history.wrote("a.tex", text("One two"), text("One two three"));
    h.wait(2);
    await h.history.wrote("a.tex", text("One two three"), text("One two three four"));
    let { versions } = await h.history.list("a.tex");
    assert.deepEqual(
      versions.map(({ added, removed }) => [added, removed]),
      [
        [2, 0],
        [2, 0],
      ],
    );
    h.wait(20);
    await h.history.wrote("a.tex", text("One two three four"), text("One three four"));
    versions = (await h.history.list("a.tex")).versions;
    assert.equal(versions.length, 3);
    assert.deepEqual([versions[2]?.added, versions[2]?.removed], [0, 1]);
    assert.equal(
      (await h.history.read("a.tex", versions[0]?.id as string)).toString(),
      "One two",
      "the text from before the application is kept",
    );
    assert.match(await readFile(join(layoutPath(h.dir, "history"), ".gitignore"), "utf8"), /^\*$/m);
  } finally {
    await h.end();
  }
});

test("many words taken out are never lost inside a sitting", async () => {
  const h = await start();
  try {
    const long = Array.from({ length: 50 }, (_, i) => `word${i}`).join(" ");
    await h.history.wrote("a.tex", undefined, text(long));
    h.wait(1);
    await h.history.wrote("a.tex", text(long), text("word0"));
    const { versions } = await h.history.list("a.tex");
    assert.equal(versions.length, 2);
    assert.equal((await h.history.read("a.tex", versions[0]?.id as string)).toString(), long);
  } finally {
    await h.end();
  }
});

test("a change of another program is its own version, seen by the watcher or at the next save", async () => {
  const h = await start();
  try {
    await h.history.outside("a.tex", text("not known"));
    assert.equal(
      (await h.history.list("a.tex")).versions.length,
      0,
      "a file never saved here has none",
    );
    await h.history.wrote("a.tex", undefined, text("one"));
    await h.history.outside("a.tex", text("one outside"));
    await h.history.wrote("a.tex", text("one outside more"), text("one outside more mine"));
    assert.deepEqual(
      (await h.history.list("a.tex")).versions.map(({ by }) => by),
      [["you"], ["outside"], ["outside"], ["you"]],
    );
  } finally {
    await h.end();
  }
});

test("the agent and the person in one sitting are both named", async () => {
  const h = await start();
  try {
    await h.history.wrote("a.tex", undefined, text("one"));
    await h.history.wrote("a.tex", text("one"), text("one two"), "agent");
    assert.deepEqual(
      (await h.history.list("a.tex")).versions.map(({ by }) => by),
      [["you", "agent"]],
    );
  } finally {
    await h.end();
  }
});

test("versions are thinned with their age, and the newest of each hour and day stays", () => {
  const now = Date.parse("2026-12-24T12:00:00.000Z");
  const at = (when: string) => ({ id: when, at: when }) as Version;
  const kept = thinned(
    [
      "2026-12-10T08:00:00.000Z",
      "2026-12-10T19:00:00.000Z",
      "2026-12-20T10:05:00.000Z",
      "2026-12-20T10:50:00.000Z",
      "2026-12-20T11:10:00.000Z",
      "2026-12-24T10:00:00.000Z",
      "2026-12-24T10:20:00.000Z",
    ].map(at),
    now,
  );
  assert.deepEqual(
    kept.map(({ id }) => id.slice(8, 16)),
    ["10T19:00", "20T10:50", "20T11:10", "24T10:00", "24T10:20"],
  );
});

test("a version with a name outlives the emptying, and what nothing names is removed", async () => {
  const h = await start("2026-10-01T10:00:00.000Z");
  try {
    await h.history.wrote("a.tex", undefined, text("draft one"));
    const named = await h.history.name(
      [
        { path: "a.tex", bytes: text("draft one") },
        { path: "fig.png", bytes: Buffer.from([1, 2, 3]) },
      ],
      { name: "First" },
    );
    h.wait(60);
    await h.history.wrote("a.tex", text("draft one"), text("draft two"));
    h.wait(60);
    await h.history.wrote("a.tex", text("draft two"), text("draft three"));
    h.wait(60 * 24 * 40);
    const before = await h.history.space();
    assert.deepEqual(
      [before.versions, before.files, before.named, before.old.versions],
      [4, 2, 1, 2],
    );
    assert.ok(before.old.bytes > 0);
    await h.history.clear();
    const { versions, named: names } = await h.history.list("a.tex");
    assert.equal(versions.length, 1);
    assert.deepEqual(
      names.map(({ name }) => name),
      ["First"],
    );
    assert.equal((await h.history.read("a.tex", named.id)).toString(), "draft one");
    const contents = await readdir(join(layoutPath(h.dir, "history"), "contents"), {
      recursive: true,
    });
    assert.equal(contents.filter((name) => name.endsWith(".gz")).length, 3);
    await h.history.rename(named.id, null);
    assert.equal((await h.history.list("a.tex")).named.length, 0);
  } finally {
    await h.end();
  }
});

test("the versions follow a file that takes another name", async () => {
  const h = await start();
  try {
    await h.history.wrote("old/a.tex", undefined, text("one"));
    const named = await h.history.name([{ path: "old/a.tex", bytes: text("one") }], { name: "N" });
    await h.history.moved("old", "new");
    assert.equal((await h.history.list("old/a.tex")).versions.length, 0);
    assert.equal((await h.history.list("new/a.tex")).versions.length, 1);
    assert.equal((await h.history.read("new/a.tex", named.id)).toString(), "one");
  } finally {
    await h.end();
  }
});

test("a history that cannot be written says so and throws nothing", async () => {
  const h = await start();
  try {
    await h.history.wrote("a.tex", undefined, text("one"));
    await rm(layoutPath(h.dir, "history"), { recursive: true });
    await writeFile(layoutPath(h.dir, "history"), "a file in its place");
    await h.history.wrote("a.tex", text("one"), text("two"));
    assert.ok(h.told.length >= 2);
    await rm(layoutPath(h.dir, "history"));
    assert.ok((await h.history.list("a.tex")).problem);
  } finally {
    await h.end();
  }
});

test("texts have versions; data and what a program makes do not", () => {
  for (const path of ["a.tex", "refs.bib", "n.md", "s.py", "x.ipynb"])
    assert.ok(hasVersions(path), path);
  for (const path of ["d.csv", "d.json", "a.log", "a.pdf", "f.png"])
    assert.ok(!hasVersions(path), path);
  assert.deepEqual(wordsChanged("much longer", "markedly longer"), { added: 1, removed: 1 });
});
