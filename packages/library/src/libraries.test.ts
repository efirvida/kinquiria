import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import {
  createLibrary,
  listLibraries,
  parseQualifiedRef,
  qualifyRef,
  readLibraryManifest,
  registerLibrary,
  renameLibrary,
  resolveLibraryPath,
  unregisterLibrary,
  writeLibraryPath,
} from "./index.js";

let dir: string;
const ts = "2026-10-25T00:00:00.000Z";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "named-libraries-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const create = (id = "private") => createLibrary({ root: join(dir, id), id, name: id, ts });

test("manifest creation, reading and rename preserve the immutable id and timestamp", () => {
  assert.equal(readLibraryManifest(dir), undefined);
  create();
  assert.deepEqual(readLibraryManifest(join(dir, "private")), {
    id: "private",
    name: "private",
    createdAt: ts,
  });
  renameLibrary({ root: join(dir, "private"), name: "My research" });
  assert.deepEqual(readLibraryManifest(join(dir, "private")), {
    id: "private",
    name: "My research",
    createdAt: ts,
  });
});

test("manifest refusals leave existing data unchanged and validate slug boundaries", () => {
  create();
  const root = join(dir, "private");
  const before = readFileSync(join(root, "library.json"), "utf8");
  for (const id of ["private", "different"])
    assert.throws(() => createLibrary({ root, id, name: "No", ts }), /manifest already exists/);
  assert.throws(() => renameLibrary({ root, name: " " }), /name/);
  assert.equal(readFileSync(join(root, "library.json"), "utf8"), before);
  for (const id of ["", "Upper", "-bad", "a".repeat(64), "a:b"])
    assert.throws(() => createLibrary({ root: join(dir, "invalid"), id, name: "N", ts }), /id/);
  for (const id of ["a", "a".repeat(63)]) create(id);
  assert.throws(() => renameLibrary({ root: dir, name: "N" }), /manifest/);
});

test("registry uniqueness, removal without deleting files, missing, mismatch and unnamed", () => {
  const registry = join(dir, "registry.json");
  assert.deepEqual(listLibraries(registry), []);
  create();
  create("shared");
  registerLibrary({ registry, root: join(dir, "private") });
  registerLibrary({ registry, root: join(dir, "private") });
  registerLibrary({ registry, root: join(dir, "shared") });
  assert.deepEqual(
    listLibraries(registry).map(({ id, status, sourceCount }) => ({ id, status, sourceCount })),
    [
      { id: "private", status: "ok", sourceCount: 0 },
      { id: "shared", status: "ok", sourceCount: 0 },
    ],
  );
  createLibrary({ root: join(dir, "duplicate"), id: "private", name: "Other", ts });
  const before = readFileSync(registry, "utf8");
  assert.throws(
    () => registerLibrary({ registry, root: join(dir, "duplicate") }),
    /already registered/,
  );
  assert.equal(readFileSync(registry, "utf8"), before);
  writeFileSync(
    join(dir, "private", "library.json"),
    JSON.stringify({ id: "moved", name: "Moved", createdAt: ts }),
  );
  mkdirSync(join(dir, "unnamed", "library"), { recursive: true });
  writeFileSync(
    registry,
    JSON.stringify({
      libraries: [
        { id: "private", root: join(dir, "private") },
        { id: "absent", root: join(dir, "absent") },
        { id: "legacy", root: join(dir, "unnamed") },
      ],
    }),
  );
  assert.deepEqual(
    listLibraries(registry).map((x) => x.status),
    ["id_mismatch", "missing", "unnamed"],
  );
  unregisterLibrary({ registry, id: "private" });
  assert.equal(listLibraries(registry).length, 2);
  assert.equal(readLibraryManifest(join(dir, "private"))?.id, "moved");
});

test("resolution retains order, policies and missing entries without losing good libraries", () => {
  const registry = join(dir, "registry.json");
  create();
  create("shared");
  for (const id of ["private", "shared"]) registerLibrary({ registry, root: join(dir, id) });
  mkdirSync(layoutPath(dir, "applicationFolder"), { recursive: true });
  writeFileSync(
    layoutPath(dir, "librarySelection"),
    JSON.stringify({
      resolution: ["shared", "absent", "private"],
      policies: { shared: { share: "group", read_only: true } },
    }),
  );
  const path = resolveLibraryPath({ projectDir: dir, registry });
  assert.deepEqual(
    path.map((x) => [x.id, x.status]),
    [
      ["shared", "ok"],
      ["absent", "missing"],
      ["private", "ok"],
    ],
  );
  assert.deepEqual(path[0]?.policy, { share: "group", read_only: true });
});

test("qualified references split only the first colon", () => {
  assert.equal(qualifyRef("private", "doi:10.1/x:version"), "private:doi:10.1/x:version");
  assert.deepEqual(parseQualifiedRef(qualifyRef("private", "doi:10.1/x:version")), {
    libraryId: "private",
    sourceId: "doi:10.1/x:version",
  });
  assert.throws(() => parseQualifiedRef("unqualified"), /qualified/);
});

test("writeLibraryPath validates before replacing, leaves no temporary file and keeps the old path on refusal", () => {
  const registry = join(dir, "registry.json");
  const project = join(dir, "project");
  mkdirSync(project);
  create("one");
  create("two");
  registerLibrary({ registry, root: join(dir, "one") });
  registerLibrary({ registry, root: join(dir, "two") });
  const saved = writeLibraryPath({
    projectDir: project,
    registry,
    resolution: ["two", "one"],
    policies: { two: { read_only: true } },
  });
  assert.deepEqual(
    saved.map((x) => [x.id, x.status, x.policy]),
    [
      ["two", "ok", { read_only: true }],
      ["one", "ok", undefined],
    ],
  );
  assert.deepEqual(JSON.parse(readFileSync(layoutPath(project, "librarySelection"), "utf8")), {
    resolution: ["two", "one"],
    policies: { two: { read_only: true } },
  });
  assert.deepEqual(readdirSync(layoutPath(project, "applicationFolder")), [
    basename(layoutRelative("librarySelection")),
  ]);
  const before = readFileSync(layoutPath(project, "librarySelection"), "utf8");
  for (const bad of [
    { resolution: ["one", "one"] },
    { resolution: ["Bad Id"] },
    { resolution: ["one"], policies: { one: { share: "everyone" } } },
    { resolution: ["one"], policies: { "../x": {} } },
  ])
    assert.throws(() =>
      writeLibraryPath({ projectDir: project, registry, ...bad } as Parameters<
        typeof writeLibraryPath
      >[0]),
    );
  assert.equal(readFileSync(layoutPath(project, "librarySelection"), "utf8"), before);
  assert.deepEqual(readdirSync(layoutPath(project, "applicationFolder")), [
    basename(layoutRelative("librarySelection")),
  ]);
});
