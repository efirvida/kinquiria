import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import {
  createLibrary,
  loadCatalogState,
  readLibraryManifest,
  readLibraryRegistry,
  registerLibrary,
} from "@kinquiria/library";
import {
  querySourcesTool,
  readProject,
  resolveProjectLibraryPath,
  sessionLibraryDefaults,
  syncProject,
  writeProjectLibraryPath,
} from "./index.js";

let workspace: string;
let registry: string;
beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "project-libraries-"));
  registry = join(workspace, "registry.json");
  for (const id of ["one", "two"]) {
    createLibrary({ root: join(workspace, id), id, name: id, ts: "2026-10-26T00:00:00Z" });
    registerLibrary({ registry, root: join(workspace, id) });
  }
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));
const yaml = () => layoutPath(workspace, "projectFile");
const legacy = () => {
  mkdirSync(layoutPath(workspace, "applicationFolder"), { recursive: true });
  return layoutPath(workspace, "librarySelection");
};
const author = (libraries: unknown[], extra = "") => {
  mkdirSync(layoutPath(workspace, "applicationFolder"), { recursive: true });
  writeFileSync(
    yaml(),
    `schema: kinquiria.project/1\nproject: { title: Mine }\nfuture: { keep: yes }\nlibraries: ${JSON.stringify(libraries)}\n${extra}`,
  );
};

test("YAML alone controls ordered selection and policies; sync keeps all authored fields", () => {
  author([
    {
      id: "two",
      root: "two",
      name: "My name",
      role: "background",
      description: "Keep",
      read_only: true,
      share: "group",
    },
  ]);
  const synced = syncProject({ workspace, registry });
  assert.deepEqual(synced.libraries, [
    {
      id: "two",
      root: "two",
      name: "My name",
      role: "background",
      description: "Keep",
      read_only: true,
      share: "group",
    },
  ]);
  assert.equal(synced.library_configuration, "project-yaml/1");
  assert.deepEqual(synced.future, { keep: "yes" });
  assert.equal(existsSync(legacy()), false);
  assert.equal(
    sessionLibraryDefaults({ registry } as Record<string, unknown>, workspace, {
      libraryRoot: true,
    }).libraryRoot,
    join(workspace, "two"),
  );
  assert.deepEqual(querySourcesTool({ workspace, registry, query: {} }).libraries, ["two"]);
});

test("resolution reads enforce inherited policies without persisting conversion", () => {
  author([{ id: "two", root: "two" }]);
  writeFileSync(
    legacy(),
    JSON.stringify({ resolution: ["two"], policies: { two: { read_only: true } } }),
  );
  const files = [yaml(), legacy(), registry];
  const before = files.map((file) => readFileSync(file));
  const entries = readdirSync(workspace);
  assert.deepEqual(
    resolveProjectLibraryPath({ projectDir: workspace, registry }).map((library) => [
      library.id,
      library.policy,
    ]),
    [["two", { read_only: true }]],
  );
  assert.deepEqual(querySourcesTool({ workspace, registry, query: {} }).libraries, ["two"]);
  assert.deepEqual(
    files.map((file) => readFileSync(file)),
    before,
  );
  assert.deepEqual(readdirSync(workspace), entries);
  assert.equal(readProject(workspace)?.library_configuration, undefined);
});

test("unspecified selection remains dynamic until explicitly saved or prepared; reads never create YAML", () => {
  assert.deepEqual(querySourcesTool({ workspace, registry, query: {} }).libraries, ["one", "two"]);
  assert.equal(existsSync(yaml()), false);
  createLibrary({
    root: join(workspace, "three"),
    id: "three",
    name: "Three",
    ts: "2026-10-26T00:00:00Z",
  });
  registerLibrary({ registry, root: join(workspace, "three") });
  assert.deepEqual(querySourcesTool({ workspace, registry, query: {} }).libraries, [
    "one",
    "two",
    "three",
  ]);
  assert.equal(existsSync(yaml()), false);
});

test("legacy-only projects import order and policies once, retaining legacy bytes", () => {
  const old = JSON.stringify({
    resolution: ["two", "one"],
    policies: { two: { read_only: true, share: "public" } },
  });
  writeFileSync(legacy(), old);
  const first = syncProject({ workspace, registry });
  assert.equal(first.library_configuration, "project-yaml/1");
  assert.deepEqual(
    first.libraries?.map((l) => {
      const fields = l as unknown as Record<string, unknown>;
      return [l.id, fields.read_only, fields.share];
    }),
    [
      ["two", true, "public"],
      ["one", undefined, undefined],
    ],
  );
  assert.equal(readFileSync(legacy(), "utf8"), old);
  author(
    [{ id: "one", root: "one", read_only: false }],
    "library_configuration: project-yaml/1\nproject_unused: keep\n",
  );
  syncProject({ workspace, registry });
  const edited = readFileSync(yaml(), "utf8");
  syncProject({ workspace, registry });
  assert.equal(readFileSync(yaml(), "utf8"), edited);
  assert.equal(readFileSync(legacy(), "utf8"), old);
});

test("old projected entries inherit missing policies without overwriting authored metadata", () => {
  author([{ id: "two", root: "two", role: "mine", share: "group" }]);
  writeFileSync(
    legacy(),
    JSON.stringify({ resolution: ["two"], policies: { two: { read_only: true, share: "group" } } }),
  );
  const result = syncProject({ workspace, registry });
  assert.deepEqual(result.libraries, [
    { id: "two", root: "two", role: "mine", share: "group", read_only: true },
  ]);
  assert.equal(result.library_configuration, "project-yaml/1");
});

test("initial order or explicit policy conflicts reject without changing either file or registry", () => {
  for (const entries of [
    [{ id: "one", root: "one" }],
    [{ id: "two", root: "two", read_only: false }],
    [{ id: "two", root: "two", share: "never" }],
  ]) {
    author(entries);
    writeFileSync(
      legacy(),
      JSON.stringify({
        resolution: ["two"],
        policies: { two: { read_only: true, share: "group" } },
      }),
    );
    const before = [yaml(), legacy(), registry].map((file) => readFileSync(file, "utf8"));
    assert.throws(() => syncProject({ workspace, registry }), /conflicting library configuration/);
    assert.deepEqual(
      [yaml(), legacy(), registry].map((file) => readFileSync(file, "utf8")),
      before,
    );
  }
});

test("legacy policies for unselected IDs reject without changing configuration, identities or catalog counters", () => {
  author([{ id: "two", root: "two", role: "Keep my wording" }]);
  writeFileSync(
    legacy(),
    JSON.stringify({
      resolution: ["two"],
      policies: { one: { read_only: true, share: "never" } },
    }),
  );
  const files = [yaml(), legacy(), registry];
  const before = files.map((file) => readFileSync(file, "utf8"));
  const roots = ["one", "two"].map((id) => join(workspace, id));
  const manifests = roots.map(readLibraryManifest);
  const catalogs = roots.map((root) => loadCatalogState(root).state);
  const registered = readLibraryRegistry(registry);
  const directoryEntries = readdirSync(workspace);

  assert.throws(() => syncProject({ workspace, registry }), {
    message: "conflicting library configuration: policy for unselected library one",
  });

  assert.deepEqual(
    files.map((file) => readFileSync(file, "utf8")),
    before,
  );
  assert.deepEqual(roots.map(readLibraryManifest), manifests);
  assert.deepEqual(
    roots.map((root) => loadCatalogState(root).state),
    catalogs,
  );
  assert.deepEqual(readLibraryRegistry(registry), registered);
  assert.deepEqual(readdirSync(workspace), directoryEntries);
  assert.equal(readProject(workspace)?.library_configuration, undefined);
});

test("missing IDs remain selected and reported; explicit empty selection never falls back to registry", () => {
  author([{ id: "ghost" }, { id: "two", root: "two" }]);
  syncProject({ workspace, registry });
  assert.deepEqual(
    readProject(workspace)?.libraries?.map((l) => l.id),
    ["ghost", "two"],
  );
  const result = querySourcesTool({ workspace, registry, query: {} });
  assert.deepEqual(result.libraries, ["two"]);
  assert.deepEqual(result.problems, ["ghost: missing"]);
  author([], "library_configuration: project-yaml/1\n");
  assert.deepEqual(querySourcesTool({ workspace, registry, query: {} }).libraries, []);
  assert.throws(
    () => sessionLibraryDefaults({ registry }, workspace, { libraryRoot: true }),
    /no library yet/,
  );
});

test("path save preserves metadata, writes only YAML and invalid candidates leave all files unchanged", () => {
  author([
    {
      id: "two",
      root: "two",
      name: "Authored",
      role: "mine",
      description: "Keep",
      read_only: true,
    },
  ]);
  syncProject({ workspace, registry });
  const old = "legacy is deliberately malformed after stamping";
  writeFileSync(legacy(), old);
  const saved = writeProjectLibraryPath({
    projectDir: workspace,
    registry,
    resolution: ["two", "one"],
    policies: { two: { share: "user", read_only: false } },
  });
  assert.deepEqual(
    saved.map((l) => [l.id, l.policy]),
    [
      ["two", { share: "user", read_only: false }],
      ["one", undefined],
    ],
  );
  assert.deepEqual(readProject(workspace)?.libraries?.[0], {
    id: "two",
    root: "two",
    name: "Authored",
    role: "mine",
    description: "Keep",
    share: "user",
    read_only: false,
  });
  assert.equal(readFileSync(legacy(), "utf8"), old);
  const files = [yaml(), legacy(), registry];
  const before = files.map((file) => readFileSync(file, "utf8"));
  for (const resolution of [["two", "two"], ["Bad ID"]]) {
    assert.throws(() => writeProjectLibraryPath({ projectDir: workspace, registry, resolution }));
    assert.deepEqual(
      files.map((file) => readFileSync(file, "utf8")),
      before,
    );
  }
});

test("invalid YAML policies and discriminator reject without mutation", () => {
  for (const [entry, extra] of [
    [{ id: "two", root: "two", read_only: "yes" }, ""],
    [{ id: "two", root: "two", share: "everyone" }, ""],
    [{ id: "two", root: "two" }, "library_configuration: other/1\n"],
  ] as const) {
    author([entry], extra);
    const before = readFileSync(yaml(), "utf8");
    assert.throws(() => syncProject({ workspace, registry }));
    assert.equal(readFileSync(yaml(), "utf8"), before);
  }
});

test("a project that was copied, moved or brought from another computer opens the library inside it", () => {
  author([{ id: "one", root: "one" }]);
  const copy = mkdtempSync(join(tmpdir(), "project-copy-"));
  try {
    cpSync(workspace, copy, { recursive: true });
    const opened = (registry: string) =>
      resolveProjectLibraryPath({ projectDir: copy, registry }).map(({ root, status }) => [
        root,
        status,
      ]);
    // The registry still names the folder of the first project, or knows nothing.
    assert.deepEqual(opened(registry), [[join(copy, "one"), "ok"]]);
    assert.deepEqual(opened(join(copy, "none.json")), [[join(copy, "one"), "ok"]]);
    assert.deepEqual(
      writeProjectLibraryPath({ projectDir: copy, registry, resolution: ["one", "two"] }).map(
        ({ root }) => root,
      ),
      // The second is not one the project names inside it: the registry says where it is.
      [join(copy, "one"), join(workspace, "two")],
    );
    // A folder that is another library is not taken for it.
    rmSync(join(copy, "one"), { recursive: true });
    cpSync(join(workspace, "two"), join(copy, "one"), { recursive: true });
    assert.deepEqual(opened(registry)[0], [join(workspace, "one"), "ok"]);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
