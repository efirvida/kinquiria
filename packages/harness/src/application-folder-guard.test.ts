import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import {
  APPLICATION_FOLDER_REFUSAL,
  filterApplicationFolderResult,
  guardApplicationFolderCall,
} from "./application-folder-guard.js";
import { buildWorkspaceIndex, workspaceRead, workspaceSearch } from "./workspace.js";

function project(): { root: string; done: () => void } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "app-folder-")));
  mkdirSync(layoutPath(root, "applicationFolder", "sessions"), { recursive: true });
  writeFileSync(layoutPath(root, "projectFile"), "name: p\n");
  writeFileSync(layoutPath(root, "applicationFolder", "settings.json"), '{"secret":"x"}');
  mkdirSync(layoutPath(root, "notes"), { recursive: true });
  writeFileSync(layoutPath(root, "notes", "idea.md"), "# Idea\nfatigue life\n");
  mkdirSync(join(root, "analysis"));
  writeFileSync(join(root, "analysis", "a.py"), "print(1)\n");
  return { root, done: () => rmSync(root, { recursive: true, force: true }) };
}

const refused = { block: true, reason: APPLICATION_FOLDER_REFUSAL };

test("every file tool is refused on the application's folder, however the path is written", () => {
  const { root, done } = project();
  try {
    symlinkSync(layoutPath(root, "applicationFolder"), join(root, "shortcut"));
    const spellings = [
      ".kinquiria/project.yaml",
      "./.kinquiria/project.yaml",
      "analysis/../.kinquiria/project.yaml",
      join(root, ".kinquiria", "project.yaml"),
      "@.kinquiria/project.yaml",
      ".KINQUIRIA/project.yaml",
      ".kinquiria",
      ".kinquiria/not-yet/new.txt",
      "shortcut/project.yaml",
      "shortcut",
    ];
    for (const tool of ["read", "write", "edit", "grep", "find", "ls"])
      for (const path of spellings)
        assert.deepEqual(
          guardApplicationFolderCall(root, tool, { path }),
          refused,
          `${tool} ${path}`,
        );
  } finally {
    done();
  }
});

test("a call that names something else is left alone", () => {
  const { root, done } = project();
  try {
    for (const path of [
      "analysis/a.py",
      ".",
      "../elsewhere/.kinquiria/x",
      ".kinquiria-copy/x",
      "src/.kinquiria",
    ])
      assert.equal(guardApplicationFolderCall(root, "read", { path }), undefined, path);
    assert.equal(guardApplicationFolderCall(root, "grep", { pattern: "x" }), undefined);
    assert.equal(guardApplicationFolderCall(root, "bash", { command: "ls" }), undefined);
    assert.equal(
      guardApplicationFolderCall(root, "workspace_read", { path: ".kinquiria/x" }),
      undefined,
    );
  } finally {
    done();
  }
});

test("a search or listing of the whole project drops what it found in the hidden folder", () => {
  const { root, done } = project();
  try {
    const text = (value: string) => [{ type: "text", text: value }];
    const grep =
      ".kinquiria/settings.json:1: secret\n.kinquiria/sessions/s.md-3- context\nanalysis/a.py:1: print\n.kinquiria-copy/x.md:2: kept";
    assert.deepEqual(
      filterApplicationFolderResult(root, "grep", { pattern: "s" }, text(grep)),
      text("analysis/a.py:1: print\n.kinquiria-copy/x.md:2: kept"),
    );
    assert.deepEqual(
      filterApplicationFolderResult(
        root,
        "find",
        { pattern: "*", path: "." },
        text(".kinquiria/project.yaml\nanalysis/a.py"),
      ),
      text("analysis/a.py"),
    );
    assert.deepEqual(
      filterApplicationFolderResult(root, "ls", {}, text(".kinquiria/\nanalysis/\nnotes/")),
      text("analysis/\nnotes/"),
    );
    assert.deepEqual(
      filterApplicationFolderResult(
        root,
        "find",
        { pattern: "*", path: root },
        text("./.Kinquiria/x"),
      ),
      text(""),
    );
    // Nothing found there, or a folder that is not the project: no change.
    assert.equal(
      filterApplicationFolderResult(root, "ls", {}, text("analysis/\nnotes/")),
      undefined,
    );
    assert.equal(
      filterApplicationFolderResult(root, "grep", { pattern: "s", path: "analysis" }, text(grep)),
      undefined,
    );
    assert.equal(filterApplicationFolderResult(root, "read", {}, text(grep)), undefined);
  } finally {
    done();
  }
});

test("the workspace tools reach the notes, never the application's other files", () => {
  const { root, done } = project();
  try {
    const found = workspaceSearch({ workspace: root, query: "fatigue" });
    assert.deepEqual(
      found.hits.map((hit) => hit.kind),
      ["note"],
    );
    assert.equal(workspaceSearch({ workspace: root, query: "secret" }).hits.length, 0);
    assert.equal(workspaceSearch({ workspace: root, query: "name" }).hits.length, 0);
    assert.ok(
      buildWorkspaceIndex({ workspace: root }).items.every(
        (item) => item.kind !== "note" || item.locator.endsWith(".md"),
      ),
    );
    assert.throws(() => workspaceRead({ workspace: root, id: ".kinquiria/settings.json" }));
  } finally {
    done();
  }
});

test("a kept figure or table is read as a file, and nothing else is done to it", () => {
  const { root, done } = project();
  try {
    const kept = ".kinquiria/kept-outputs/files/fit.csv";
    const asks = (tool: string, path: string) => guardApplicationFolderCall(root, tool, { path });
    assert.equal(asks("read", kept), undefined);
    assert.equal(asks("read", join(root, kept)), undefined);
    for (const tool of ["write", "edit", "grep", "find", "ls"])
      assert.equal(asks(tool, kept)?.block, true, tool);
    for (const path of [
      `${kept}/../../../settings.json`,
      ".kinquiria/kept-outputs/fit.csv.artifact.json",
      ".kinquiria/kept-outputs/files",
    ])
      assert.equal(asks("read", path)?.block, true, path);
    // A link in the folder of the kept files does not open what it points to.
    mkdirSync(join(root, ".kinquiria/kept-outputs/files"), { recursive: true });
    symlinkSync(
      join(root, ".kinquiria/settings.json"),
      join(root, ".kinquiria/kept-outputs/files/link.csv"),
    );
    assert.equal(asks("read", ".kinquiria/kept-outputs/files/link.csv")?.block, true);
  } finally {
    done();
  }
});
