import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import {
  admitImport,
  attachFullText,
  ingestBibtex,
  LibraryFileProblem,
  libraryContents,
  loadCatalogState,
  loadLibraryState,
  packLibrary,
  proposeTaxonomy,
  readLibraryHeader,
  recordExclusion,
  storeAsset,
  taxonomyVersions,
  unpackLibrary,
  withoutFolders,
} from "./index.js";

const TS = "2026-12-29T00:00:00.000Z";
const actor = { id: "human:ada" };
const made: string[] = [];
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "library-file-"));
  made.push(path);
  return path;
};
after(() => {
  for (const path of made) rmSync(path, { recursive: true, force: true });
});

const BIB = String.raw`@article{one, title = {Open work}, doi = {10.1000/one}, author = {Lovelace, Ada}, year = 2015, file = {:/home/ada/My papers/one.pdf:pdf}}
@article{two, title = {Closed work}, doi = {10.1000/two}, author = {Turing, Alan}, year = 2016}
@article{three, title = {Deleted work}, doi = {10.1000/three}, author = {Hopper, Grace}, year = 2017}
`;

/** Three references: one that anybody can read and one that belongs to its publisher, each with its article; one deleted. */
async function library(): Promise<string> {
  const root = folder();
  const admit = async (
    importId: string,
    ingested: ReturnType<typeof ingestBibtex>,
    name: string,
  ) => {
    const done = await admitImport({
      root,
      importId,
      format: ingested.format,
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      inputName: name,
      entries: ingested.entries,
      state: loadLibraryState(root),
      actor,
      ts: TS,
    });
    assert.ok(done.accepted, done.problems.join("; "));
  };
  await admit("I-0001", ingestBibtex(BIB), "/home/ada/thesis/refs.bib");
  for (const [n, sourceId] of ["S-0001", "S-0002"].entries()) {
    const stored = storeAsset(root, Buffer.from(`%PDF-1.7\narticle ${n}\n%%EOF\n`));
    const attached = await attachFullText({
      root,
      sourceId,
      versionKind: "publication",
      acquired: {
        byteHash: stored.byteHash,
        bytes: stored.bytes,
        mediaType: "application/pdf",
        retrievedFrom: `/home/ada/papers/${n}.pdf`,
        retrievedAt: TS,
      },
      actor,
      ts: TS,
    });
    assert.ok(attached.accepted, attached.problems.join("; "));
  }
  await recordExclusion(root, { sourceId: "S-0003", op: "exclude", actor, ts: TS });
  await proposeTaxonomy({
    root,
    taxonomyId: "main",
    themes: [
      { id: "fracture", label: "Fracture", definition: "Cracks", includes: [], excludes: [] },
    ],
    origin: { kind: "person" },
    actor,
    ts: TS,
  });
  return root;
}

/** What `packLibrary` made, with its articles in their places, as an unpacked file has them. */
async function packed(root: string, articles: "none" | "open" | "all") {
  const to = folder();
  const { header, files } = await packLibrary({
    root,
    to,
    id: "thesis",
    name: "Thesis",
    at: TS,
    articles,
  });
  for (const { path, from } of files)
    if (from !== undefined) {
      mkdirSync(dirname(join(to, path)), { recursive: true });
      writeFileSync(join(to, path), readFileSync(from));
    }
  return { to, header };
}

test("a library that is packed and opened has the same references, articles, themes and history", async () => {
  const root = await library();
  assert.deepEqual(
    (({ references, deleted, all }) => ({ references, deleted, articles: all.count }))(
      await libraryContents(root),
    ),
    { references: 2, deleted: 1, articles: 2 },
  );
  const { to, header } = await packed(root, "all");
  assert.deepEqual(await readLibraryHeader(to), header);
  const opened = join(folder(), "made");
  await unpackLibrary(to, opened);
  const [before, now] = [loadCatalogState(root), loadCatalogState(opened)];
  assert.deepEqual(now.problems, []);
  assert.deepEqual(
    now.state.sources.map(({ id, title }) => [id, title]),
    before.state.sources.map(({ id, title }) => [id, title]),
  );
  for (const key of ["versions", "authors", "authorships", "assets", "exclusions"] as const)
    assert.equal(now.state[key].length, before.state[key].length, key);
  assert.equal(taxonomyVersions(opened).length, taxonomyVersions(root).length);
  assert.ok(taxonomyVersions(opened).length > 0);
});

test("no folder of the owner goes, and an article goes only when it was chosen", async () => {
  const root = await library();
  const { to } = await packed(root, "none");
  const said = readdirSync(join(to, "records"))
    .map((name) => readFileSync(join(to, "records", name), "utf8"))
    .join("");
  assert.doesNotMatch(said, /home\/ada|My papers/);
  assert.match(said, /refs\.bib/);
  assert.equal(readdirSync(to).includes("articles"), false);
  const opened = join(folder(), "made");
  await unpackLibrary(to, opened);
  const { state, problems } = loadCatalogState(opened);
  assert.deepEqual(problems, []);
  assert.equal(state.assets.length, 0);
  assert.equal(state.sources.length, 2);
  assert.ok(state.versions.every(({ assetIds }) => assetIds.length === 0));
  // Nobody said that either can be read by anybody.
  assert.equal((await packed(root, "open")).header.articles, 0);
});

test("a file that is not right is refused", async () => {
  const root = await library();
  const wrong = async (change: (to: string) => void, articles: "none" | "all" = "all") => {
    const { to } = await packed(root, articles);
    change(to);
    const opened = join(folder(), "made");
    await assert.rejects(
      async () => {
        await readLibraryHeader(to);
        await unpackLibrary(to, opened);
      },
      (error) =>
        error instanceof LibraryFileProblem || (error as { code?: string }).code === "EEXIST",
    );
  };
  const edit = (path: string, how: (text: string) => string) => (to: string) =>
    writeFileSync(join(to, path), how(readFileSync(join(to, path), "utf8")));
  await wrong(edit("library.json", () => "{}"));
  await wrong(
    edit("library.json", (text) => text.replace('"schemaVersion": 1', '"schemaVersion": 2')),
  );
  await wrong(edit("library.json", (text) => text.replace('"thesis"', '"../thesis"')));
  await wrong(edit("records/sources.jsonl", (text) => text.replace('"S-0001"', '"../../S-0001"')));
  await wrong(edit("records/sources.jsonl", (text) => `${text}not json\n`));
  await wrong(edit("records/sources.jsonl", (text) => text + text));
  await wrong(edit("records/sources.jsonl", (text) => text.replace('"title"', '"titles"')));
  await wrong((to) => {
    const [name] = readdirSync(join(to, "articles"));
    writeFileSync(join(to, "articles", name as string), "another article");
  });
});

test("only the folders of a computer are taken out of a text", () => {
  const same = [
    "https://example.org/home/papers/a.pdf",
    "https://doi.org/10.1000/one",
    "either/or, and/or",
    "doi:10.1000/home/x",
    "ratio 1:/2",
  ];
  for (const text of same) assert.equal(withoutFolders(text), text);
  assert.equal(withoutFolders("file = {/home/ada/My papers/a.pdf}"), "file = {a.pdf}");
  assert.equal(withoutFolders(":home/ada/a.pdf:pdf"), ":a.pdf:pdf");
  assert.equal(withoutFolders(String.raw`{C\:\\Users\\Ada\\a.pdf}`), "{a.pdf}");
  assert.equal(withoutFolders("file:///Users/ada/a.pdf"), "a.pdf");
  assert.deepEqual(withoutFolders({ inputName: "D:\\refs\\my refs.bib" }), {
    inputName: "my refs.bib",
  });
  assert.deepEqual(withoutFolders({ retrievedFrom: "https://a.org/b.pdf" }), {
    retrievedFrom: "https://a.org/b.pdf",
  });
});
