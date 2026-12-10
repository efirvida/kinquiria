import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkRename,
  followRename,
  type TreeActions,
  treeMenu,
} from "../src/renderer/views/files/treeMenu.ts";

const calls: string[] = [];
const act: TreeActions = {
  open: () => calls.push("open"),
  copyPath: () => calls.push("copyPath"),
  newFile: () => calls.push("newFile"),
  newFolder: () => calls.push("newFolder"),
  rename: () => calls.push("rename"),
  remove: () => calls.push("remove"),
  importPdfs: () => calls.push("importPdfs"),
};
const file = (path: string) => ({
  kind: "file" as const,
  path,
  name: path.split("/").at(-1) ?? path,
});

describe("the file tree's context menu (context-menus.html, File tree)", () => {
  it("a data file has the rows of the card, in its order, with its hints and separators", () => {
    const menu = treeMenu(file("data/coupons.csv"), act);
    assert.equal(menu.label, "File tree, data file");
    assert.deepEqual(
      menu.items.map((item) => [item.before === true ? "—" : "", item.label, item.hint ?? ""]),
      [
        ["", "Open", "Enter"],
        ["", "Open to the side", "Ctrl+Enter"],
        ["", "Reveal in file manager", ""],
        ["", "Copy path", "Ctrl+Alt+C"],
        ["—", "New file…", ""],
        ["", "New folder…", ""],
        ["—", "Rename…", "F2"],
        ["", "Duplicate", ""],
        ["—", "Add to notebook", ""],
        ["", "Open in data viewer", ""],
        ["—", "Ask the agent", ""],
        ["—", "Delete…", "Del"],
      ],
    );
    const agent = menu.items.find((item) => item.label === "Ask the agent");
    assert.equal(agent?.icon, "sparkle");
    assert.deepEqual(
      agent?.children?.map((child) => child.label),
      ["Summarise", "Profile data"],
    );
  });

  it("what is built runs; what is not is drawn without an action and says why", () => {
    calls.length = 0;
    const { items } = treeMenu(file("data/coupons.csv"), act);
    for (const label of ["Open", "Copy path", "New file…", "New folder…", "Rename…", "Delete…"])
      items.find((item) => item.label === label)?.run?.();
    assert.deepEqual(calls, ["open", "copyPath", "newFile", "newFolder", "rename", "remove"]);
    for (const label of [
      "Open to the side",
      "Reveal in file manager",
      "Duplicate",
      "Add to notebook",
    ]) {
      const item = items.find((candidate) => candidate.label === label);
      assert.equal(item?.run, undefined, label);
      assert.ok((item?.reason ?? "").length > 10, label);
    }
    const agent = items.find((item) => item.label === "Ask the agent");
    for (const child of agent?.children ?? []) {
      assert.equal(child.run, undefined);
      assert.ok((child.reason ?? "").length > 10);
    }
  });

  it("a file that is not data has no notebook, no data viewer and no profile", () => {
    const menu = treeMenu(file("notes/readme.md"), act);
    assert.equal(menu.label, "File tree, file");
    const labels = menu.items.map((item) => item.label);
    assert.ok(!labels.includes("Add to notebook") && !labels.includes("Open in data viewer"));
    const agent = menu.items.find((item) => item.label === "Ask the agent");
    assert.deepEqual(
      agent?.children?.map((child) => child.label),
      ["Summarise"],
    );
    assert.equal(menu.items.at(-1)?.label, "Delete…");
  });

  it("a folder: no side-by-side, no duplicate, and Import PDFs; Delete is last after a separator", () => {
    const menu = treeMenu({ kind: "dir", path: "papers", name: "papers" }, act);
    assert.equal(menu.label, "File tree, folder");
    assert.deepEqual(
      menu.items.map((item) => item.label),
      [
        "Open",
        "Reveal in file manager",
        "Copy path",
        "New file…",
        "New folder…",
        "Rename…",
        "Import PDFs into library…",
        "Delete…",
      ],
    );
    assert.equal(menu.items.at(-1)?.before, true);
    calls.length = 0;
    menu.items.find((item) => item.label === "Import PDFs into library…")?.run?.();
    assert.deepEqual(calls, ["importPdfs"]);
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
    assert.deepEqual(checkRename("  ", entry), { error: "Type a name." });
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
