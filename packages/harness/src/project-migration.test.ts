import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync as renameWith,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  ADOPTED_LAYOUT,
  keptPlace,
  LAYOUT_ENTRIES,
  LEGACY_LAYOUT,
  layoutPath,
  MIGRATION_FOLDER,
  projectState,
  VOCABULARY_ARCHIVE_PREFIX,
} from "@kinquiria/core";
import { parse } from "yaml";
import {
  applyMigration,
  describeMigration,
  planMigration,
  readProject,
  rollbackMigration,
} from "./index.js";
import { writeLegacyProject } from "./legacy-project.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const NOW = () => new Date("2026-12-08T12:00:00Z");
const put = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

/** Every file, folder and link of a tree, by path: what a person would see and what changing it would change. */
function tree(root: string, path = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(root, path)).sort()) {
    const rel = path === "" ? name : `${path}/${name}`;
    const stat = lstatSync(join(root, rel));
    if (stat.isSymbolicLink()) out[rel] = `link:${readlinkSync(join(root, rel))}`;
    else if (stat.isDirectory()) Object.assign(out, { [rel]: "dir" }, tree(root, rel));
    else
      out[rel] = createHash("sha256")
        .update(readFileSync(join(root, rel)))
        .digest("hex");
  }
  return out;
}

const legacyProject = (options: { person?: boolean; absolute?: boolean } = {}): string => {
  const root = mkdtempSync(join(tmpdir(), "kq-mig-"));
  made.push(root);
  writeLegacyProject(root, options);
  return root;
};

const PERSON = ["analysis", "data", "manuscript", "my work", "shortcut"];
const mine = (all: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(all).filter(([path]) =>
      PERSON.some((own) => path === own || path.startsWith(`${own}/`)),
    ),
  );

/** A rename that works `allowed` times and then fails for good, as a disk that went away does. */
function failingAfter(allowed: number) {
  let calls = 0;
  const rename = (from: string, to: string) => {
    if (calls++ >= allowed) throw new Error("the disk is gone");
    renameWith(from, to);
  };
  return { rename, calls: () => calls };
}

const migrated = (root: string) => {
  const result = applyMigration(root, { now: NOW });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
};

describe("migrating a project made before ADR-0067", () => {
  it("plans every move from the two tables, and names what is not touched", () => {
    const root = legacyProject();
    const before = tree(root);
    const plan = planMigration(root);
    assert.deepEqual(plan.blockers, []);
    const expected = LAYOUT_ENTRIES.filter(
      (entry) =>
        entry !== "applicationFolder" &&
        entry !== "keptOutputs" &&
        entry !== "keptOutputRecords" &&
        existsSync(join(root, LEGACY_LAYOUT[entry])),
    ).map((entry) => [LEGACY_LAYOUT[entry], ADOPTED_LAYOUT[entry]]);
    const planned = plan.moves.map((move) => [move.from, move.to]);
    for (const pair of expected)
      assert.ok(
        planned.some(([a, b]) => a === pair[0] && b === pair[1]),
        String(pair),
      );
    assert.ok(
      planned.some(
        ([a, b]) =>
          a === "artifacts/fit.artifact.json" &&
          b === `${ADOPTED_LAYOUT.keptOutputRecords}/fit.artifact.json`,
      ),
      "the records of kept outputs move",
    );
    assert.ok(
      planned.some(
        ([a, b]) => a === "artifacts/fit.png" && b === `${ADOPTED_LAYOUT.keptOutputs}/fit.png`,
      ),
      "and so do the kept files",
    );
    assert.ok(planned.some(([a]) => a === `${VOCABULARY_ARCHIVE_PREFIX}20260101`));
    assert.equal(plan.moves.at(-1)?.entry, "projectFile", "the descriptor goes last");
    assert.deepEqual(plan.untouched, [
      "analysis",
      "artifacts",
      "data",
      "manuscript",
      "maps",
      "my work",
      "shortcut",
    ]);
    assert.deepEqual(
      plan.rewrites.map((r) => [r.kind, r.was, r.changes]).sort(),
      [
        ["descriptor", "project.yaml", 3],
        ["map", "maps/m.canvas", 2],
        ["note", "notes/a.md", 4],
        ["note", "notes/ünï note.md", 1],
        ["registry", ".workbench/libraries.json", 1],
      ].sort(),
    );
    assert.deepEqual(tree(root), before, "planning writes nothing");
    const summary = describeMigration(plan);
    assert.equal(summary.moves.find((m) => m.label === "Notes")?.files, 4);
    assert.deepEqual(
      summary.rewrites.map((r) => r.label),
      [
        "Folders in the description",
        "Folders of the libraries",
        "Links to notes in maps",
        "Figures in notes",
      ],
    );
  });

  it("moves everything the application made, rewrites the paths, and leaves the person's files alone", () => {
    const root = legacyProject({ absolute: true });
    const original = tree(root);
    const rewritten = ["project.yaml", "maps/m.canvas", "notes/a.md", ".workbench/libraries.json"];
    const was = Object.fromEntries(
      rewritten.map((path) => [path, readFileSync(join(root, path), "utf8")]),
    );
    migrated(root);
    const after = tree(root);
    assert.deepEqual(mine(after), mine(original), "the person's files are byte for byte the same");
    assert.equal(projectState(root), "project");
    for (const entry of LAYOUT_ENTRIES) {
      const legacy = LEGACY_LAYOUT[entry];
      if (legacy === ADOPTED_LAYOUT[entry] || entry === "applicationFolder") continue;
      if (entry === "keptOutputRecords") {
        assert.equal(existsSync(join(root, "artifacts/fit.artifact.json")), false);
        assert.ok(existsSync(layoutPath(root, "keptOutputRecords", "fit.artifact.json")));
      } else {
        assert.equal(existsSync(join(root, legacy)), false, `${legacy} was moved`);
        assert.ok(existsSync(layoutPath(root, entry)), `${ADOPTED_LAYOUT[entry]} arrived`);
      }
    }
    assert.ok(existsSync(layoutPath(root, "keptOutputs", "fit.png")), "the kept file moved");
    assert.equal(existsSync(join(root, "artifacts")), false, "its folder was left empty");
    assert.equal(existsSync(join(root, ".workbench")), false);
    assert.equal(existsSync(join(root, `${VOCABULARY_ARCHIVE_PREFIX}20260101`)), false);
    assert.ok(
      existsSync(
        join(root, ".kinquiria", `${VOCABULARY_ARCHIVE_PREFIX}20260101`, "concepts.jsonl"),
      ),
    );
    // The descriptor: comments kept, paths of moved folders rewritten, the person's and outside paths not.
    const text = readFileSync(layoutPath(root, "projectFile"), "utf8");
    assert.match(text, /# Hand-written comment/);
    const descriptor = readProject(root);
    assert.equal(descriptor?.locations?.notes?.path, ".kinquiria/notes");
    assert.equal(descriptor?.locations?.ledger?.path, ".kinquiria/ledger");
    assert.equal(descriptor?.locations?.notebooks?.path, "analysis");
    assert.equal(descriptor?.locations?.maps?.path, "maps");
    assert.deepEqual(
      descriptor?.libraries?.map((l) => l.root),
      [".kinquiria/library", "../outside/shared"],
    );
    // The registry: an absolute root inside the project follows the folder; one outside does not.
    const registry = JSON.parse(readFileSync(layoutPath(root, "libraryRegistry"), "utf8"));
    assert.equal(registry.libraries[0].root, join(root, ".kinquiria/library"));
    assert.equal(registry.libraries[1].root, "/elsewhere/shared");
    // A map: its note nodes follow the notes; its text and its other files do not; its indentation stays.
    const map = readFileSync(join(root, "maps/m.canvas"), "utf8");
    assert.match(map, /\n\t"nodes"/);
    const nodes = JSON.parse(map).nodes;
    assert.deepEqual(
      nodes.map((n: { file?: string; text?: string }) => n.file ?? n.text),
      [
        ".kinquiria/notes/a.md",
        ".kinquiria/notes/ünï note.md",
        "see notes/a.md",
        "analysis/run.ipynb",
      ],
    );
    // A note: relative links reach the same files from the new place.
    const note = readFileSync(layoutPath(root, "notes", "a.md"), "utf8");
    assert.match(note, /!\[kept\]\(\.\.\/kept-outputs\/files\/fit\.png\)/);
    assert.match(note, /\[run\]\(\.\.\/\.\.\/analysis\/run\.ipynb\)/);
    assert.match(note, /\[spaced\]\(\.\.\/\.\.\/my%20work\/read%20me\.md#top\)/);
    assert.match(
      note,
      /\[web\]\(https:\/\/example\.org\/x\) \[here\]\(#a\) \[sibling\]\(b\.md\) \[abs\]\(\/etc\/hosts\)/,
    );
    assert.match(note, /\[ref\]: \.\.\/kept-outputs\/files\/fit\.png/);
    // The record and the backups.
    const record = JSON.parse(readFileSync(join(root, MIGRATION_FOLDER, "record.json"), "utf8"));
    assert.equal(record.version, 1);
    assert.equal(record.migratedAt, "2026-12-08T12:00:00.000Z");
    assert.ok(record.moves.length > 10);
    assert.equal(record.rewrites.length, 5);
    for (const path of rewritten)
      assert.equal(readFileSync(join(root, MIGRATION_FOLDER, "backup", path), "utf8"), was[path]);
    assert.equal(existsSync(join(root, MIGRATION_FOLDER, "journal.json")), false);
  });

  it("keeps a relative library root relative to the registry's new place", () => {
    const root = legacyProject();
    migrated(root);
    const registry = JSON.parse(readFileSync(layoutPath(root, "libraryRegistry"), "utf8"));
    assert.equal(registry.libraries[0].root, "library");
    assert.equal(
      join(root, ".kinquiria", registry.libraries[0].root),
      layoutPath(root, "defaultLibrary"),
    );
  });

  it("migrates a project with only some of the entries", () => {
    const root = mkdtempSync(join(tmpdir(), "kq-mig-"));
    made.push(root);
    put(
      root,
      "project.yaml",
      "schema: kinquiria.project/1\nproject: { title: Small }\nlocations:\n  notes: { path: notes }\n",
    );
    put(root, "notes/only.md", "x\n");
    migrated(root);
    assert.deepEqual(
      Object.keys(tree(root)).filter((p) => !p.startsWith(".kinquiria/migration")),
      [".kinquiria", ".kinquiria/notes", ".kinquiria/notes/only.md", ".kinquiria/project.yaml"],
    );
  });

  it("does nothing the second time", () => {
    const root = legacyProject();
    migrated(root);
    const done = tree(root);
    assert.deepEqual(applyMigration(root, { now: NOW }), { ok: true, moved: 0, rewritten: 0 });
    assert.deepEqual(tree(root), done);
  });

  it("stops before the first move when a destination exists, and changes nothing", () => {
    const root = legacyProject();
    put(root, ".kinquiria/notes/theirs.md", "already here\n");
    const before = tree(root);
    const result = applyMigration(root, { now: NOW });
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.code, "blocked");
    assert.deepEqual(
      result.ok === false &&
        result.code === "blocked" &&
        result.blockers.map((b) => [b.code, b.path]),
      [["destination_exists", ".kinquiria/notes"]],
    );
    assert.deepEqual(tree(root), before);
  });

  it("stops on a descriptor it cannot read, on a link where a folder should be, and on no descriptor", () => {
    const broken = legacyProject();
    put(broken, "project.yaml", "project: [unclosed\n");
    assert.deepEqual(
      planMigration(broken).blockers.map((b) => b.code),
      ["unreadable"],
    );
    const linked = legacyProject();
    rmSync(join(linked, "notes"), { recursive: true });
    symlinkSync("analysis", join(linked, "notes"));
    const before = tree(linked);
    assert.deepEqual(
      planMigration(linked).blockers.map((b) => [b.code, b.path]),
      [["linked", "notes"]],
    );
    assert.equal(applyMigration(linked, { now: NOW }).ok, false);
    assert.deepEqual(tree(linked), before);
    const bare = mkdtempSync(join(tmpdir(), "kq-mig-"));
    made.push(bare);
    mkdirSync(join(bare, ".workbench"));
    assert.deepEqual(
      planMigration(bare).blockers.map((b) => b.code),
      ["no_descriptor"],
    );
  });

  it("leaves an unreadable map as it is and says so", () => {
    const root = legacyProject();
    put(root, "maps/broken.canvas", "{ not json");
    const plan = planMigration(root);
    assert.deepEqual(
      plan.warnings.map((w) => w.path),
      ["maps/broken.canvas"],
    );
    migrated(root);
    assert.equal(readFileSync(join(root, "maps/broken.canvas"), "utf8"), "{ not json");
  });

  it("is put back exactly as it was when a move fails, wherever it fails", () => {
    const probe = legacyProject();
    const counter = failingAfter(Number.POSITIVE_INFINITY);
    assert.equal(applyMigration(probe, { now: NOW, rename: counter.rename }).ok, true);
    const total = counter.calls();
    assert.ok(total > 10);
    for (let step = 0; step < total; step++) {
      const root = legacyProject();
      const before = tree(root);
      let calls = 0;
      // One rename fails and the disk is fine again: the migration undoes itself.
      const result = applyMigration(root, {
        now: NOW,
        rename: (from, to) => {
          if (calls++ === step) throw new Error("one rename failed");
          renameWith(from, to);
        },
      });
      assert.equal(result.ok, false, `step ${step}`);
      assert.equal(
        result.ok === false && result.code === "failed" && result.rolledBack,
        true,
        `step ${step}`,
      );
      assert.deepEqual(tree(root), before, `the project is as it was after a failure at ${step}`);
      assert.equal(projectState(root), "legacy");
    }
  });

  it("finishes in the next call when it was stopped for good at any step, to the same result", () => {
    const clean = legacyProject();
    const counter = failingAfter(Number.POSITIVE_INFINITY);
    applyMigration(clean, { now: NOW, rename: counter.rename });
    const wanted = tree(clean);
    for (let step = 0; step < counter.calls(); step++) {
      const root = legacyProject();
      const stopped = applyMigration(root, { now: NOW, rename: failingAfter(step).rename });
      assert.equal(stopped.ok, false);
      assert.equal(
        stopped.ok === false && stopped.code === "failed" && stopped.rolledBack,
        // Before the first move there is nothing to undo; after it the disk is gone and the undo cannot run.
        step === 0,
        `step ${step}`,
      );
      // Half of one layout and half of the other, with a journal: it is still an old project.
      assert.equal(projectState(root), "legacy");
      assert.equal(planMigration(root).resuming, step > 0);
      assert.equal(applyMigration(root, { now: NOW }).ok, true, `step ${step}`);
      assert.deepEqual(tree(root), wanted, `resumed after ${step} moves`);
    }
  });

  it("can be undone by hand after it was stopped for good", () => {
    const root = legacyProject();
    const before = tree(root);
    const stopped = applyMigration(root, { now: NOW, rename: failingAfter(6).rename });
    assert.equal(stopped.ok, false);
    assert.notDeepEqual(tree(root), before);
    assert.equal(rollbackMigration(root), true);
    assert.deepEqual(tree(root), before);
    assert.equal(rollbackMigration(root), true, "nothing to undo is not a failure");
  });

  it("copies, checks and deletes when the file system will not rename across devices", () => {
    const clean = legacyProject();
    migrated(clean);
    const root = legacyProject();
    const result = applyMigration(root, {
      now: NOW,
      rename: (from, to) => {
        // A folder cannot cross; a file can (the descriptor), as when only a mount point is another device.
        if (lstatSync(from).isDirectory())
          throw Object.assign(new Error("cross-device link not permitted"), { code: "EXDEV" });
        renameWith(from, to);
      },
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(tree(root), tree(clean));
  });

  it("does not follow or move links, and handles paths with spaces and non-Latin letters", () => {
    const root = legacyProject();
    symlinkSync("../notes/a.md", join(root, "analysis/to-note"));
    const link = readlinkSync(join(root, "analysis/to-note"));
    migrated(root);
    assert.equal(readlinkSync(join(root, "analysis/to-note")), link, "a link is not rewritten");
    assert.equal(readlinkSync(join(root, "shortcut")), "analysis");
    assert.ok(existsSync(layoutPath(root, "notes", "ünï note.md")));
    assert.equal(existsSync(join(root, "my work/ünï ñame/ünï.txt")), true);
  });

  it("ignores maps in hidden folders and what is not a map", () => {
    const root = legacyProject();
    put(
      root,
      ".hidden/h.canvas",
      JSON.stringify({ nodes: [{ type: "file", file: "notes/a.md" }] }),
    );
    put(root, "analysis/readme.md", "[a note](../notes/a.md)\n");
    const before = readFileSync(join(root, ".hidden/h.canvas"), "utf8");
    migrated(root);
    assert.equal(readFileSync(join(root, ".hidden/h.canvas"), "utf8"), before);
    assert.equal(
      readFileSync(join(root, "analysis/readme.md"), "utf8"),
      "[a note](../notes/a.md)\n",
    );
    assert.equal(
      parse(readFileSync(layoutPath(root, "projectFile"), "utf8")).schema,
      "kinquiria.project/1",
    );
  });

  describe("the kept files of a project of the present layout", () => {
    /** What the application wrote between ADR-0067 and the day the kept files moved, and what the person has beside it. */
    const between = () => {
      const root = legacyProject({ absolute: true });
      migrated(root);
      rmSync(join(root, MIGRATION_FOLDER), { recursive: true });
      const put = (path: string, text: string) => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      };
      rmSync(layoutPath(root, "keptOutputs"), { recursive: true });
      rmSync(layoutPath(root, "keptOutputRecords"), { recursive: true });
      for (const name of ["fit.png", "used.csv"]) {
        put(`artifacts/${name}`, name);
        put(
          `${ADOPTED_LAYOUT.keptOutputRecords}/${name}.artifact.json`,
          `${JSON.stringify({ file: name })}\n`,
        );
      }
      put("artifacts/mine.txt", "of the person");
      put("notes/of the person.md", "a folder that only looks like the application's");
      put("analysis/reads.py", 'open("../artifacts/used.csv")\n');
      put(
        `${ADOPTED_LAYOUT.notes}/fig.md`,
        '---\nid: R-1\nanchor: {"artifact":"artifacts/fit.png","hash":"x"}\n---\n\n![fit](../../artifacts/fit.png)\n',
      );
      put("maps/kept.canvas", '{"nodes":[{"id":"a","type":"file","file":"artifacts/fit.png"}]}\n');
      return root;
    };

    it("move, with what names them, and what is the person's stays", () => {
      const root = between();
      assert.equal(projectState(root), "legacy");
      const plan = planMigration(root);
      assert.deepEqual(plan.blockers, []);
      assert.deepEqual(
        plan.moves.map(({ from, stays }) => [from, stays === true]),
        [
          ["artifacts/fit.png", false],
          ["artifacts/used.csv", true],
        ],
      );
      assert.deepEqual(
        describeMigration(plan).moves.map(({ from, to, files }) => [from, to, files]),
        [["artifacts", ADOPTED_LAYOUT.keptOutputs, 2]],
      );
      migrated(root);
      assert.equal(projectState(root), "project");
      const text = (path: string) => readFileSync(join(root, path), "utf8");
      assert.equal(text(`${ADOPTED_LAYOUT.keptOutputs}/fit.png`), "fit.png");
      assert.equal(existsSync(join(root, "artifacts/fit.png")), false);
      assert.equal(text(`${ADOPTED_LAYOUT.keptOutputs}/used.csv`), "used.csv");
      assert.equal(text("artifacts/used.csv"), "used.csv", "a script reads it from there");
      assert.equal(text("artifacts/mine.txt"), "of the person");
      assert.ok(existsSync(join(root, "notes/of the person.md")));
      const note = text(`${ADOPTED_LAYOUT.notes}/fig.md`);
      assert.match(note, /"artifact":"\.kinquiria\/kept-outputs\/files\/fit\.png"/);
      assert.match(note, /!\[fit\]\(\.\.\/kept-outputs\/files\/fit\.png\)/);
      assert.match(
        text("maps/kept.canvas"),
        /"file": ?"\.kinquiria\/kept-outputs\/files\/fit\.png"/,
      );
      assert.equal(keptPlace(root, "artifacts/fit.png"), `${ADOPTED_LAYOUT.keptOutputs}/fit.png`);
      assert.equal(keptPlace(root, "artifacts/mine.txt"), "artifacts/mine.txt");
    });

    it("go back when the move fails, and the copy that stays is not touched", () => {
      const root = between();
      const before = tree(root);
      const result = applyMigration(root, {
        rename: () => {
          throw new Error("no room");
        },
      });
      assert.equal(result.ok, false);
      assert.deepEqual(tree(root), before);
    });
  });
});
