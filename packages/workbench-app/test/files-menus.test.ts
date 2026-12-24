import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MenuAction, MenuRow } from "../src/renderer/ui/Menu.tsx";
import {
  type TabActions,
  type TreeActions,
  tabRows,
  treeRows,
} from "../src/renderer/views/files/menus.ts";
import { checkRename, followRename } from "../src/renderer/views/files/newEntry.ts";

const calls: string[] = [];
const did = (name: string) => () => void calls.push(name);
const act: TreeActions & TabActions = {
  leaveTo: (place, _, make) => void calls.push(`leave ${place}${make ? ` ${make}` : ""}`),
  openInSystem: did("system"),
  showInSystem: undefined,
  openAs: (_, viewer) => void calls.push(`as ${viewer}`),
  always: did("always"),
  ask: (_, task) => void calls.push(`ask ${task}`),
  copyPath: did("copyPath"),
  viewerOf: () => undefined,
  readOf: () => undefined,
  openAside: (_, down) => void calls.push(`aside ${down}`),
  newFile: did("newFile"),
  newFolder: did("newFolder"),
  rename: did("rename"),
  duplicate: did("duplicate"),
  remove: did("remove"),
  importPdfs: did("importPdfs"),
  close: did("close"),
  closeOthers: did("others"),
  closeRight: did("right"),
  reveal: did("reveal"),
};
const file = (path: string) => ({ kind: "file" as const, path });
const names = (rows: readonly MenuRow[] | undefined) =>
  rows?.map((row) => (row === "-" ? "-" : (row as MenuAction).label));
const find = (rows: readonly MenuRow[], label: string) => {
  const row = rows.find((one) => one !== "-" && one.label === label);
  assert.ok(row !== undefined && row !== "-", label);
  return row;
};

describe("the menu of a row of the tree (files-shell.js)", () => {
  it("a file has few rows, with what is not daily one level down", () => {
    const rows = treeRows(file("data/coupons.csv"), act);
    assert.deepEqual(names(rows), [
      "Open to the side",
      "Open in",
      "Open as",
      "-",
      "Rename…",
      "Duplicate",
      "Copy or show",
      "Ask the agent",
      "-",
      "Delete…",
    ]);
    assert.deepEqual(names(find(rows, "Open as").sub), [
      "Table",
      "Text",
      "-",
      "Always open .csv files as…",
    ]);
    assert.deepEqual(names(find(rows, "Ask the agent").sub), [
      "Summarise",
      "Check the data",
      "Something else…",
    ]);
  });

  it("a file with a place of work is offered there, and a file with one viewer has no Open as", () => {
    assert.deepEqual(names(find(treeRows(file("maps/plan.canvas"), act), "Open in").sub), [
      "Notes",
      "The application of your system",
    ]);
    assert.deepEqual(names(find(treeRows(file("a.txt"), act), "Open in").sub), [
      "The application of your system",
    ]);
  });

  it("a table goes into a new notebook or a new script", () => {
    const { sub = [] } = find(treeRows(file("data/a.csv"), act), "Open in");
    assert.deepEqual(names(sub), ["A notebook", "A new script", "The application of your system"]);
    calls.length = 0;
    find(sub, "A notebook").run?.();
    find(sub, "A new script").run?.();
    assert.deepEqual(calls, ["leave analysis notebook", "leave analysis script"]);
  });

  it("what this computer cannot do is drawn without an action and says why", () => {
    const rows = treeRows(file("a.csv"), act);
    const show = find(find(rows, "Copy or show").sub ?? [], "Show in the file manager");
    assert.equal(show.run, undefined);
    assert.equal(show.reason, "Only the desktop application can do this.");
  });

  it("a folder: new files, Import PDFs, and Delete last after a separator", () => {
    const rows = treeRows({ kind: "dir", path: "papers" }, act);
    assert.deepEqual(names(rows)?.slice(0, 2), ["New file…", "New folder…"]);
    assert.deepEqual(names(rows)?.slice(-2), ["-", "Delete…"]);
    calls.length = 0;
    find(rows, "Import PDFs into library…").run?.();
    find(rows, "Rename…").run?.();
    assert.deepEqual(calls, ["importPdfs", "rename"]);
  });
});

describe("the menu of a tab", () => {
  it("closes the others and the ones to the right only when there are some", () => {
    const only = tabRows("a.csv", { alone: true, last: true }, act);
    assert.equal(find(only, "Close the others").run, undefined);
    assert.equal(find(only, "Close to the right").run, undefined);
    const some = tabRows("a.csv", { alone: false, last: false }, act);
    calls.length = 0;
    find(some, "Close the others").run?.();
    find(some, "Close to the right").run?.();
    find(some, "Show in the tree").run?.();
    assert.deepEqual(calls, ["others", "right", "reveal"]);
  });
});

describe("a name typed to rename", () => {
  const entry = file("data/coupons.csv");
  it("gives the new path beside the old one", () => {
    assert.deepEqual(checkRename("runs.csv", entry), { path: "data/runs.csv" });
    assert.deepEqual(checkRename("  runs.csv ", file("top.md")), { path: "runs.csv" });
  });
  it("the same name asks nothing of the server", () => {
    assert.deepEqual(checkRename("coupons.csv", entry), { unchanged: true });
  });
  it("says why a name is refused", () => {
    assert.deepEqual(checkRename("  ", entry), { error: "Write a name." });
    assert.deepEqual(checkRename("a/b.csv", entry), { error: "A name cannot contain /." });
    assert.deepEqual(checkRename("..", entry), { error: "A name cannot contain “.” or “..”." });
    assert.deepEqual(checkRename(".git", entry), {
      error: "The .git folder is not changed from here.",
    });
  });
});

describe("open tabs follow a rename", () => {
  it("a file's tab and the active tab take the new path, in place", () => {
    const next = followRename(
      ["a.txt", "data/coupons.csv", "b.txt"],
      "data/coupons.csv",
      "data/coupons.csv",
      "data/runs.csv",
    );
    assert.deepEqual(next, { tabs: ["a.txt", "data/runs.csv", "b.txt"], active: "data/runs.csv" });
  });
  it("a folder's rename moves every tab inside it and nothing that only shares the prefix", () => {
    const next = followRename(
      ["data/a.csv", "data-old/b.csv", "data/sub/c.txt"],
      "data-old/b.csv",
      "data",
      "raw",
    );
    assert.deepEqual(next, {
      tabs: ["raw/a.csv", "data-old/b.csv", "raw/sub/c.txt"],
      active: "data-old/b.csv",
    });
  });
  it("no active tab stays none", () => {
    assert.equal(followRename(["a"], undefined, "a", "b").active, undefined);
  });
});
