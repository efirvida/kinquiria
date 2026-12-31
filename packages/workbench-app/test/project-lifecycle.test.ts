import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { sayIt } from "@kinquiria/core";
import { layoutPath } from "@kinquiria/workbench-server";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import {
  appDataDirectory,
  createProjectLifecycle,
  explicitProject,
  projectHistoryPath,
} from "../src/main/project-lifecycle.ts";

async function fixture(t: import("node:test").TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-project-test-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const history = join(root, "user", "projects.json");
  const registry = join(root, "user", "libraries.json");
  const closed: string[] = [];
  const started: string[] = [];
  const listeners = new Map<string, (event: { event: string; data: unknown }) => void>();
  let prepare: (path: string, signal: AbortSignal) => Promise<void> = async () => {};
  let respond: (method: string, path: string) => Promise<unknown> = async (method, path) =>
    method === "project.prepare"
      ? { projectPath: path, stages: [], records: [] }
      : method === "app.info"
        ? { protocol: 1, projectName: path, serverPid: 123 }
        : { path };
  let closing: (path: string) => Promise<void> | void = () => {};
  const service = createProjectLifecycle({
    history,
    registry,
    example: join(import.meta.dirname, "..", "example"),
    start: async (path, signal) => {
      started.push(path);
      await prepare(path, signal);
      return {
        request: (method: string) => respond(method, path),
        subscribe: (listener) => {
          listeners.set(path, listener);
          return () => listeners.delete(path);
        },
        close: () => {
          closed.push(path);
          return closing(path);
        },
      };
    },
  });
  t.after(() => service.close());
  let id = 0;
  const call = (method: string, params: unknown = {}) =>
    service.handle({ id: String(++id), method, params });
  const ok = async <T = Session>(method: string, params: unknown = {}): Promise<T> => {
    const response = await call(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    return (response as { result: T }).result;
  };
  /** A folder that is not a project: no descriptor, nothing in it. */
  const plain = (name: string) => {
    const path = join(root, name);
    mkdirSync(path);
    return path;
  };
  /** A project: a folder with the descriptor in the application's folder (ADR-0067 d.2). */
  const folder = (name: string) => {
    const path = plain(name);
    mkdirSync(join(path, ".kinquiria"));
    writeFileSync(
      join(path, ".kinquiria", "project.yaml"),
      `schema: kinquiria.project/1\nproject:\n  id: ${name.toLowerCase()}-0001\n  title: ${name}\n`,
    );
    return path;
  };
  return {
    root,
    history,
    registry,
    service,
    call,
    ok,
    folder,
    plain,
    closed,
    started,
    listeners,
    prepare: (fn: typeof prepare) => {
      prepare = fn;
    },
    closing: (fn: typeof closing) => {
      closing = fn;
    },
    respond: (fn: typeof respond) => {
      respond = fn;
    },
  };
}

/** What the tests read from a project session; the server validates the full shape. */
interface Session {
  active: { path: string; name: string };
  recent: { path: string }[];
  last: { path: string };
}

const failure = (response: unknown, code: string, message: string) => {
  const { ok, error } = response as { ok: boolean; error?: Record<string, unknown> };
  // `said` is the same sentence, for the page to write it in the person's language.
  const { said, ...told } = error ?? {};
  assert.deepEqual({ ok, error: told }, { ok: false, error: { code, message } });
  if (said !== undefined) assert.equal(sayIt(said as Parameters<typeof sayIt>[0]), message);
};

test("first launch has no cwd project; explicit flags/env and isolated history locations remain supported", async (t) => {
  const f = await fixture(t);
  assert.deepEqual(await f.ok("project.session"), {
    active: null,
    recent: [],
    last: null,
    error: null,
    home: homedir(),
  });
  assert.deepEqual(f.started, []);
  assert.equal(explicitProject([], {}), undefined);
  assert.equal(explicitProject(["--project", f.root], { WORKBENCH_PROJECT: "/other" }), f.root);
  assert.equal(explicitProject([], { WORKBENCH_PROJECT: f.root }), f.root);
  assert.throws(() => explicitProject(["--project"], {}), /--project needs a folder/);
  // A project is named by its folder.
  assert.equal(projectHistoryPath({ WORKBENCH_REGISTRY: f.registry }, "/unused"), f.history);
  assert.equal(
    projectHistoryPath({ KINQUIRIA_HOME: f.root }, "/unused"),
    join(f.root, "projects.json"),
  );
  // With nothing set, the history lives in the app's own folder, whatever Electron calls its userData.
  assert.equal(
    projectHistoryPath({}, "/some/userData", f.root),
    join(appDataDirectory({}, f.root), "projects.json"),
  );
  failure(await f.call("app.info"), "no_project", "Open or create a project first");
});

test("create writes a validated descriptor, open syncs locations, history restores last without duplicating recent", async (t) => {
  const f = await fixture(t);
  const created = await f.ok("project.create", { parent: f.root, name: "Research" });
  const path = join(f.root, "Research");
  assert.equal(created.active.path, path);
  const descriptor = readFileSync(join(path, ".kinquiria", "project.yaml"), "utf8");
  assert.match(descriptor, /schema: kinquiria.project\/1/);
  assert.match(descriptor, /title: Research/);
  mkdirSync(layoutPath(path, "notes"), { recursive: true });
  await f.ok("project.open", { path });
  assert.match(readFileSync(join(path, ".kinquiria", "project.yaml"), "utf8"), /notes:/);
  assert.equal((await f.ok("project.session")).recent.length, 1);
  const other = createProjectLifecycle({
    history: f.history,
    registry: f.registry,
    start: async (path) => {
      return {
        request: async (method) =>
          method === "project.prepare"
            ? { projectPath: path, stages: [], records: [] }
            : { protocol: 1, projectName: "Research", serverPid: 12 },
        subscribe: () => () => {},
        close() {},
      };
    },
  });
  t.after(() => other.close());
  await other.restore();
  const restored = await other.handle({ id: "s", method: "project.session", params: {} });
  assert.equal((restored as { result: { active: { path: string } } }).result.active.path, path);
  assert.equal((restored as { result: { recent: unknown[] } }).result.recent.length, 1);
  assert.deepEqual(await f.ok("files.tree"), { path });
  await f.ok("project.clearRecent");
  assert.deepEqual((await f.ok("project.session")).recent, []);
  assert.equal((await f.ok("project.session")).last.path, path);
});

test("invalid IPC params, traversal names, existing folders and broken descriptors preserve history and active workspace", async (t) => {
  const f = await fixture(t);
  await f.ok("project.create", { parent: f.root, name: "Good" });
  const before = await f.ok("project.session");
  const history = readFileSync(f.history, "utf8");
  const good = readFileSync(join(f.root, "Good", ".kinquiria", "project.yaml"), "utf8");
  failure(
    await f.call("project.open", { path: 1 }),
    "invalid_params",
    "params.path: expected a non-empty string",
  );
  failure(
    await f.call("project.session", { extra: true }),
    "invalid_params",
    "params.extra: unknown field",
  );
  for (const name of ["../escape", ".", "..", "a/b", "a\\b", " ", "bad\u0000name"]) {
    failure(
      await f.call("project.create", { parent: f.root, name }),
      "invalid_params",
      name.trim()
        ? "name must be a single folder name"
        : "params.name: expected a non-empty string",
    );
  }
  failure(
    await f.call("project.create", { parent: f.root, name: "Good" }),
    "project_exists",
    "Project folder already exists",
  );
  const bad = f.folder("Bad");
  const broken = "schema: kinquiria.project/99\nproject:\n  title: Future\n";
  writeFileSync(join(bad, ".kinquiria", "project.yaml"), broken);
  failure(
    await f.call("project.open", { path: bad }),
    "invalid_project",
    "project.yaml schema kinquiria.project/99 is not supported (this app reads kinquiria.project/1)",
  );
  assert.equal(readFileSync(join(bad, ".kinquiria", "project.yaml"), "utf8"), broken);
  assert.equal(readFileSync(join(f.root, "Good", ".kinquiria", "project.yaml"), "utf8"), good);
  assert.equal(readFileSync(f.history, "utf8"), history);
  assert.deepEqual(await f.ok("project.session"), before);
  assert.deepEqual(await f.ok("files.tree"), { path: join(f.root, "Good") });
  assert.equal(f.started.length, 1);
});

test("failed readiness closes only candidate; cancel discards stale readiness and queued opens", async (t) => {
  const f = await fixture(t);
  const old = f.folder("Old");
  await f.ok("project.open", { path: old });
  const history = readFileSync(f.history, "utf8");
  const candidate = f.folder("Candidate");
  f.prepare(async () => {
    throw new Error("startup failed");
  });
  failure(await f.call("project.open", { path: candidate }), "project_failed", "startup failed");
  assert.deepEqual(await f.ok("files.tree"), { path: old });
  assert.equal(readFileSync(f.history, "utf8"), history);
  let release!: () => void;
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  f.prepare(async () => {
    entered();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  const opening = f.call("project.open", { path: candidate });
  await ready;
  const queued = f.call("project.open", { path: candidate });
  await f.ok("project.cancel");
  failure(await opening, "cancelled", "Project opening cancelled");
  failure(await queued, "cancelled", "Project opening cancelled");
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(f.closed.includes(candidate));
  assert.ok(!f.closed.includes(old));
  assert.equal(readFileSync(f.history, "utf8"), history);
  assert.deepEqual(await f.ok("files.tree"), { path: old });
});

test("concurrent opens serialize; committed switch rejects old replies and stops old events", async (t) => {
  const f = await fixture(t);
  const first = f.folder("First");
  const second = f.folder("Second");
  const events: unknown[] = [];
  f.service.subscribe((event) => events.push(event));
  await Promise.all([
    f.ok("project.open", { path: first }),
    f.ok("project.open", { path: second }),
  ]);
  assert.deepEqual(f.started, [first, second]);
  assert.deepEqual(f.closed, [first]);
  assert.deepEqual(
    (await f.ok<{ recent: { path: string }[] }>("project.session")).recent.map((p) => p.path),
    [second, first],
  );
  assert.equal(f.listeners.has(first), false);
  f.listeners.get(second)?.({ event: "files.changed", data: { paths: ["x"] } });
  assert.deepEqual(events.at(-1), { event: "files.changed", data: { paths: ["x"] } });
});

test("malformed history is visible and never overwritten", async (t) => {
  const f = await fixture(t);
  mkdirSync(join(f.root, "user"));
  writeFileSync(f.history, "{broken");
  const s = createProjectLifecycle({
    history: f.history,
    registry: f.registry,
    start: async () => {
      throw new Error("must not start");
    },
  });
  t.after(() => s.close());
  await s.restore();
  const result = await s.handle({ id: "s", method: "project.session", params: {} });
  assert.equal((result as { result: { active: unknown } }).result.active, null);
  assert.equal(
    (result as { result: { error: string } }).result.error,
    "Project history is invalid",
  );
  failure(
    await s.handle({ id: "o", method: "project.open", params: { path: f.folder("Valid") } }),
    "invalid_history",
    "Project history is invalid",
  );
  assert.equal(readFileSync(f.history, "utf8"), "{broken");
});

test("a create whose open fails or is cancelled removes only what it made, so Retry works", async (t) => {
  const f = await fixture(t);
  f.prepare(async () => {
    throw new Error("startup failed");
  });
  failure(
    await f.call("project.create", { parent: f.root, name: "Fresh" }),
    "project_failed",
    "startup failed",
  );
  assert.equal(existsSync(join(f.root, "Fresh")), false);
  f.prepare(async () => {});
  assert.equal(
    (await f.ok("project.create", { parent: f.root, name: "Fresh" })).active.path,
    join(f.root, "Fresh"),
  );

  let entered!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  f.prepare(async (_path, signal) => {
    entered();
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  });
  const creating = f.call("project.create", { parent: f.root, name: "Gone" });
  await ready;
  await f.ok("project.cancel");
  failure(await creating, "cancelled", "Project opening cancelled");
  assert.equal(existsSync(join(f.root, "Gone")), false);
  f.prepare(async () => {});
  await f.ok("project.create", { parent: f.root, name: "Gone" });
  // A folder that already existed is never removed.
  failure(
    await f.call("project.create", { parent: f.root, name: "Gone" }),
    "project_exists",
    "Project folder already exists",
  );
  assert.equal(existsSync(join(f.root, "Gone", ".kinquiria", "project.yaml")), true);
});

test("a failed open restores the descriptor it changed and writes nothing else", async (t) => {
  const f = await fixture(t);
  const described = f.folder("Described");
  const file = join(described, ".kinquiria", "project.yaml");
  const original = "schema: kinquiria.project/1\nproject:\n  title: Mine\n";
  writeFileSync(file, original);
  mkdirSync(layoutPath(described, "notes"), { recursive: true });
  f.prepare(async () => {
    throw new Error("startup failed");
  });
  failure(await f.call("project.open", { path: described }), "project_failed", "startup failed");
  assert.equal(readFileSync(file, "utf8"), original);
});

test("a folder that is not a project is not made one by opening it", async (t) => {
  const f = await fixture(t);
  const plain = f.plain("Plain");
  writeFileSync(join(plain, "paper.tex"), "x");
  failure(
    await f.call("project.open", { path: plain }),
    "not_project",
    "This folder is not a project yet. Nothing in it was changed.",
  );
  assert.deepEqual(readdirSync(plain), ["paper.tex"]);
  assert.equal(f.started.length, 0);
  assert.equal((await f.ok("project.session")).recent.length, 0);
});

test("a folder that has work becomes a project where it is, and only the folder of the application is added (ADR-0113)", async (t) => {
  const f = await fixture(t);
  const work = f.plain("Thesis");
  const text =
    "\\documentclass{book}\\usepackage[spanish]{babel}\\begin{document}\\bibliography{refs}\\end{document}";
  writeFileSync(join(work, "thesis.tex"), text);
  writeFileSync(join(work, "refs.bib"), "@book{a,\n}\n");
  mkdirSync(join(work, ".vscode"));
  writeFileSync(join(work, ".vscode", "ltex.dictionary.es.txt"), "aeroelástico\n");
  const look = await f.ok<Record<string, unknown>>("project.look", { path: work });
  assert.deepEqual(look, {
    path: work,
    name: "Thesis",
    manuscript: "thesis.tex",
    bibliographies: [{ path: "refs.bib", references: 1 }],
    pdfs: 0,
  });
  assert.deepEqual(readdirSync(work).sort(), [".vscode", "refs.bib", "thesis.tex"]);
  // A start that fails takes away what it added, and nothing else.
  f.prepare(async () => {
    throw new Error("startup failed");
  });
  failure(
    await f.call("project.begin", { path: work, manuscript: "thesis.tex" }),
    "project_failed",
    "startup failed",
  );
  assert.deepEqual(readdirSync(work).sort(), [".vscode", "refs.bib", "thesis.tex"]);
  f.prepare(async () => undefined);
  const session = await f.ok("project.begin", { path: work, manuscript: "thesis.tex" });
  assert.equal(session.active?.path, work);
  assert.deepEqual(readdirSync(work).sort(), [".kinquiria", ".vscode", "refs.bib", "thesis.tex"]);
  assert.equal(readFileSync(join(work, "thesis.tex"), "utf8"), text);
  assert.match(
    readFileSync(join(work, ".kinquiria", "project.yaml"), "utf8"),
    /manuscript:\s+path: thesis\.tex/,
  );
  const own = (name: string) => readFileSync(join(work, ".kinquiria", name), "utf8");
  assert.deepEqual(JSON.parse(own("settings.json")).values, { "manuscript.language": "es" });
  assert.deepEqual(JSON.parse(own("grammar.json")).dictionary, { es: ["aeroelástico"] });
  assert.match(own(".gitignore"), /^\/library\/library\/blobs\/$/m);
  failure(
    await f.call("project.look", { path: work }),
    "invalid_project",
    "This folder is a project already.",
  );
  for (const path of ["/", homedir()])
    failure(
      await f.call("project.begin", { path }),
      "too_wide",
      "This folder holds more than one work. Choose the folder of the one you want to work on.",
    );
});

test("a project of the layout before ADR-0067 is answered with a migration message and not touched", async (t) => {
  const f = await fixture(t);
  const old = f.plain("Old");
  writeFileSync(join(old, "project.yaml"), "schema: kinquiria.project/1\nproject:\n  title: Old\n");
  mkdirSync(join(old, ".workbench"));
  const hidden = f.plain("OnlyHidden");
  mkdirSync(join(hidden, ".workbench"));
  for (const path of [old, hidden]) {
    const before = readdirSync(path).sort();
    failure(
      await f.call("project.open", { path }),
      "needs_migration",
      "This project was made by an earlier version and needs to be migrated before it can be opened. Nothing in the folder was changed.",
    );
    assert.deepEqual(readdirSync(path).sort(), before);
  }
  assert.equal(existsSync(join(old, ".kinquiria")), false);
  assert.equal(f.started.length, 0);
});

/** A project as the application wrote it before ADR-0067. */
function legacy(path: string) {
  writeFileSync(
    join(path, "project.yaml"),
    "schema: kinquiria.project/1\nproject:\n  id: old-0001\n  title: Old\nlocations:\n  notes: { path: notes }\n",
  );
  mkdirSync(join(path, "notes"));
  writeFileSync(join(path, "notes", "a.md"), "![f](../artifacts/f.png)\n");
  mkdirSync(join(path, ".workbench"));
  writeFileSync(join(path, ".workbench", "settings.json"), "{}\n");
  mkdirSync(join(path, "analysis"));
  writeFileSync(join(path, "analysis", "run.ipynb"), "{}\n");
}
const tree = (path: string): string[] =>
  readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? [entry.name, ...tree(join(path, entry.name)).map((name) => `${entry.name}/${name}`)]
      : [entry.name],
  );

test("an old-layout project says what migrating it would do, and writes nothing", async (t) => {
  const f = await fixture(t);
  const old = f.plain("Old");
  legacy(old);
  const before = tree(old).sort();
  const migration = await f.ok<Methods["project.migration"]["result"]>("project.migration", {
    path: old,
  });
  assert.equal(migration.name, "Old");
  assert.equal(migration.resuming, false);
  assert.deepEqual(migration.blockers, []);
  assert.deepEqual(
    migration.moves.map((m) => [m.label, m.from, m.to, m.files]),
    [
      ["Notes", "notes", ".kinquiria/notes", 1],
      ["Settings and searches", ".workbench", ".kinquiria", 1],
      ["Description of the project", "project.yaml", ".kinquiria/project.yaml", 1],
    ],
  );
  assert.deepEqual(
    migration.rewrites.map((r) => [r.label, r.files, r.changes]),
    [
      ["Folders in the description", 1, 1],
      ["Figures in notes", 1, 1],
    ],
  );
  assert.deepEqual(migration.untouched, ["analysis"]);
  assert.deepEqual(tree(old).sort(), before);
  failure(
    await f.call("project.migration", { path: f.folder("Fresh") }),
    "invalid_project",
    "This project does not need to be migrated.",
  );
});

test("migrating an old-layout project moves it and then opens it", async (t) => {
  const f = await fixture(t);
  const old = f.plain("Old");
  legacy(old);
  const session = await f.ok("project.migrate", { path: old });
  assert.equal(session.active?.path, realpathSync(old));
  assert.equal(f.started.length, 1);
  assert.deepEqual(readdirSync(old).sort(), [".kinquiria", "analysis"]);
  assert.ok(existsSync(join(old, ".kinquiria", "notes", "a.md")));
  assert.match(
    readFileSync(join(old, ".kinquiria", "project.yaml"), "utf8"),
    /path: \.kinquiria\/notes/,
  );
  assert.ok(existsSync(join(old, ".kinquiria", "migration", "record.json")));
  // It is a project now: opening it again does not ask to migrate.
  await f.ok("project.open", { path: old });
});

test("a project that cannot be migrated is left as it is and the answer says why", async (t) => {
  const f = await fixture(t);
  const old = f.plain("Old");
  legacy(old);
  mkdirSync(join(old, ".kinquiria", "notes"), { recursive: true });
  const before = tree(old).sort();
  failure(
    await f.call("project.migrate", { path: old }),
    "migration_blocked",
    "This project cannot be migrated. .kinquiria/notes already exists, and nothing is overwritten. Nothing in the folder was changed.",
  );
  assert.deepEqual(tree(old).sort(), before);
  assert.equal(f.started.length, 0);
});

test("a migration that fails puts the folder back and says so", {
  // Neither root nor Windows is stopped by the permissions of a folder.
  skip: process.getuid?.() === 0 || process.platform === "win32",
}, async (t) => {
  const f = await fixture(t);
  const old = f.plain("Old");
  legacy(old);
  const before = tree(old).sort();
  chmodSync(old, 0o555);
  let response: Awaited<ReturnType<typeof f.call>>;
  try {
    response = await f.call("project.migrate", { path: old });
  } finally {
    chmodSync(old, 0o755);
  }
  assert.equal(response.ok, false);
  const error = (response as { error: { code: string; message: string } }).error;
  assert.equal(error.code, "migration_failed");
  assert.match(error.message, /^The migration failed: .*Nothing in the folder was changed\.$/);
  assert.deepEqual(tree(old).sort(), before);
  assert.equal(f.started.length, 0);
});

test("a new project is an empty folder holding only the application's folder", async (t) => {
  const f = await fixture(t);
  await f.ok("project.create", { parent: f.root, name: "Fresh" });
  const path = join(f.root, "Fresh");
  assert.deepEqual(readdirSync(path), [".kinquiria"]);
  assert.deepEqual(readdirSync(join(path, ".kinquiria")), [".gitignore", "project.yaml"]);
  failure(
    await f.call("project.create", { parent: f.root, name: "Fresh" }),
    "project_exists",
    "Project folder already exists",
  );
  f.prepare(async () => {
    throw new Error("startup failed");
  });
  failure(
    await f.call("project.create", { parent: f.root, name: "Failed" }),
    "project_failed",
    "startup failed",
  );
  assert.equal(existsSync(join(f.root, "Failed")), false);
});

test("project.changed is emitted before the previous project finishes closing", async (t) => {
  const f = await fixture(t);
  const first = f.folder("First");
  const second = f.folder("Second");
  await f.ok("project.open", { path: first });
  const events: { event: string; data: { active?: { path: string } } }[] = [];
  f.service.subscribe((event) => events.push(event));
  let release!: () => void;
  f.closing(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const opening = f.call("project.open", { path: second });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const announced = events.some(
    (e) => e.event === "project.changed" && e.data.active.path === second,
  );
  release();
  f.closing(() => {});
  assert.equal(announced, true);
  assert.equal((await opening).ok, true);
});

test("a project that changes while it is prepared is prepared again, a few times, before the open fails", async (t) => {
  const f = await fixture(t);
  const path = f.folder("Busy");
  let prepares = 0;
  f.respond(async (method, projectPath) => {
    if (method === "project.prepare") {
      // The first two preparations are interrupted by a change in the project's own files.
      if (++prepares <= 2)
        f.listeners.get(projectPath)?.({ event: "files.changed", data: { paths: ["x"] } });
      return { projectPath, stages: [], records: [] };
    }
    return method === "app.info"
      ? { protocol: 1, projectName: "Busy", serverPid: 1 }
      : { path: projectPath };
  });
  const opened = await f.ok("project.open", { path });
  assert.equal(opened.active.name, "Busy");
  assert.equal(prepares, 3);

  const other = f.folder("Never");
  prepares = -100;
  const failed = await f.call("project.open", { path: other });
  assert.equal(failed.ok, false);
  assert.match(
    (failed as { error: { message: string } }).error.message,
    /changed during preparation/,
  );
  assert.equal((await f.ok("project.session")).active.name, "Busy");
});

test("the history file keeps to the data folder, not the configuration one, which a reset may delete", (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "gs-home-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  assert.equal(
    projectHistoryPath({}, "/x", home),
    join(appDataDirectory({}, home), "projects.json"),
  );
  assert.equal(
    projectHistoryPath({ KINQUIRIA_HOME: "/data/app" }, "/x", home),
    join("/data/app", "projects.json"),
  );
});

test("the list of recent projects says when each was last open and what it held as it was left", async (t) => {
  const f = await fixture(t);
  f.respond(async (method, path) => {
    switch (method) {
      case "project.prepare":
        return { projectPath: path, stages: [], records: [] };
      case "app.info":
        return { protocol: 1, projectName: path.split("/").at(-1), serverPid: 1 };
      case "library.libraries": {
        const library = { id: "a", root: "/a", name: "A", status: "ok", policy: "readwrite" };
        return {
          path: [
            { ...library, sourceCount: 40, problems: [] },
            { ...library, id: "b", sourceCount: 1, problems: [] },
          ].map(({ policy: _policy, ...entry }) => entry),
          registered: [],
          defaultUnnamed: false,
        };
      }
      case "manuscript.list":
        return {
          files: [
            { path: "a.tex", document: true, bytes: 1, revision: "sha256:0" },
            { path: "chapters/one.tex", bytes: 1, revision: "sha256:1" },
          ],
        };
      case "notebook.list":
        return { notebooks: [] };
      default:
        return {};
    }
  });
  type Recent = { path: string; openedAt?: string; holds?: object };
  const recents = async () => (await f.ok<{ recent: Recent[] }>("project.session")).recent;
  await f.ok("project.open", { path: f.folder("A") });
  const [open] = await recents();
  assert.ok(Math.abs(Date.now() - Date.parse(open?.openedAt ?? "")) < 60_000);
  assert.equal(open?.holds, undefined, "it is counted when the project is left");
  await f.ok("project.open", { path: f.folder("B") });
  const [, left] = await recents();
  assert.deepEqual(left?.holds, { references: 41, manuscripts: 1, notebooks: 0 });
  // The project that is open when the application ends is counted too, and the file is read back.
  await f.service.close();
  const again = createProjectLifecycle({
    history: f.history,
    registry: f.registry,
    start: async () => {
      throw new Error("nothing is opened");
    },
  });
  const session = await again.handle({ id: "1", method: "project.session", params: {} });
  const kept = (session as { result: { recent: Recent[]; error: string | null } }).result;
  assert.equal(kept.error, null);
  assert.ok(kept.recent.every((project) => project.holds !== undefined));
  await again.close();
});

test("a list of recent projects written before this, with names and paths only, is still read", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-old-history-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const history = join(root, "projects.json");
  const old = { path: join(root, "Old"), name: "Old" };
  writeFileSync(history, JSON.stringify({ version: 1, recent: [old], last: old }));
  const service = createProjectLifecycle({
    history,
    registry: join(root, "libraries.json"),
    start: async () => {
      throw new Error("nothing is opened");
    },
  });
  const answer = await service.handle({ id: "1", method: "project.session", params: {} });
  assert.deepEqual((answer as { result: { recent: unknown[] } }).result.recent, [old]);
  await service.close();
});

test("the example is copied whole into the folder the person chose, and a second one gets a number", async (t) => {
  const f = await fixture(t);
  const at = join(realpathSync(f.root), "Metabolic scaling");
  const opened = await f.ok("project.openExample", { parent: f.root });
  assert.equal(opened.active.path, at);
  const source = join(import.meta.dirname, "..", "example");
  const files = (folder: string) =>
    readdirSync(folder, { recursive: true, encoding: "utf8" }).sort();
  assert.deepEqual(files(at), files(source));
  writeFileSync(join(at, "README.md"), "mine");
  assert.equal((await f.ok("project.openExample", { parent: f.root })).active.path, `${at} 2`);
  assert.equal(readFileSync(join(at, "README.md"), "utf8"), "mine");

  failure(
    await f.call("project.openExample", { parent: join(f.root, "nowhere") }),
    "invalid_project",
    "Parent folder does not exist or is not a directory",
  );
  f.prepare(async () => {
    throw new Error("startup failed");
  });
  await f.call("project.openExample", { parent: f.root });
  assert.equal(existsSync(`${at} 3`), false);
});

test("a copy to review becomes a project beside its file, once; one that is no copy leaves nothing", async (t) => {
  const f = await fixture(t);
  const file = join(f.root, "main-review.kqreview");
  writeFileSync(
    file,
    gzipSync(
      JSON.stringify({
        kind: "kinquiria-review-copy",
        schemaVersion: 1,
        id: "K-00000000-0001",
        from: "M. Alvarez",
        at: "2026-10-25T12:00:00.000Z",
        main: "main.tex",
        files: [{ path: "main.tex", bytes: Buffer.from("The text.").toString("base64") }],
        comments: [],
      }),
    ),
  );
  const path = join(realpathSync(f.root), "main-review");
  assert.equal((await f.ok("project.openReview", { file })).active.path, path);
  assert.equal(readFileSync(join(path, "main.tex"), "utf8"), "The text.");
  assert.ok(existsSync(layoutPath(path, "projectFile")));
  assert.equal((await f.ok("project.openReview", { file })).active.path, path);
  assert.equal((await f.ok("project.session")).recent.length, 1);

  const other = join(f.root, "other.kqreview");
  writeFileSync(other, "not a review file");
  failure(
    await f.call("project.openReview", { file: other }),
    "rejected",
    "this is not a review file, or it is damaged",
  );
  failure(
    await f.call("project.openReview", { file: "main-review.kqreview" }),
    "invalid_params",
    "file must be a full path",
  );
  // One that cannot be opened is taken away again.
  f.prepare(async () => {
    throw new Error("startup failed");
  });
  const again = join(f.root, "again.kqreview");
  writeFileSync(again, readFileSync(file));
  assert.equal((await f.call("project.openReview", { file: again })).ok, false);
  assert.deepEqual(readdirSync(f.root).sort(), [
    "again.kqreview",
    "main-review",
    "main-review.kqreview",
    "other.kqreview",
    "user",
  ]);
});

test("what the server refuses reaches the page whole: its data, and its sentence with the values", async (t) => {
  const f = await fixture(t);
  await f.ok("project.open", { path: f.folder("Whole") });
  const refused = {
    code: "conflict",
    message: "2 left",
    data: { revision: "sha256:ab" },
    said: { text: "{n} left", values: { n: 2 } },
  };
  f.respond(() => Promise.reject(refused));
  assert.deepEqual(await f.call("notes.list"), { id: "2", ok: false, error: refused });
});
