import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  buildContextCard,
  buildWorkspaceIndex,
  proposeChange,
  workspaceNeighbors,
  workspaceRead,
  workspaceSearch,
} from "./index.js";

let workspace: string;
const where = () => ({ workspace, notesDir: "notes", proposalsRoot: "research/proposals" });

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "workspace-"));
  mkdirSync(join(workspace, "notes"));
  writeFileSync(
    join(workspace, "notes/load-ratio.md"),
    "---\ntitle: Load ratio hypotheses\ntags: [loading, spectrum]\n---\nThe load ratio may explain the scatter. See [[spectrum-loading]] and [[C-004]].\n",
  );
  writeFileSync(
    join(workspace, "notes/spectrum-loading.md"),
    "# Spectrum loading\nBlock loading changes crack growth.\n",
  );
  writeFileSync(join(workspace, "notes/long.md"), `# Long note\n${"word ".repeat(4000)}\n`);
  await proposeChange({
    workspace,
    proposalsRoot: "research/proposals",
    target: "notes/spectrum-loading.md",
    change: {
      type: "replace",
      quote: "Block",
      prefix: "",
      suffix: " loading",
      replacement: "Variable-amplitude",
    },
  });
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

describe("workspace index", () => {
  it("is derived from the files and rebuildable: the same files give the same index", () => {
    const a = buildWorkspaceIndex(where());
    const b = buildWorkspaceIndex(where());
    assert.deepEqual(a, b);
    assert.ok(
      a.items.some(
        (i) =>
          i.id === "note:load-ratio" && i.kind === "note" && i.title === "Load ratio hypotheses",
      ),
    );
    assert.ok(a.items.some((i) => i.kind === "proposal"));
  });
});

describe("workspace_search", () => {
  it("returns one line per hit with id, kind, title, locator and revision, and no content", () => {
    const out = workspaceSearch({ ...where(), query: "loading" });
    assert.ok(out.hits.length >= 2);
    for (const hit of out.hits) {
      assert.deepEqual(Object.keys(hit).sort(), ["id", "kind", "locator", "revision", "title"]);
      assert.match(hit.revision, /^sha256:[0-9a-f]{64}$/);
    }
  });

  it("defaults to 10 hits and paginates with a cursor, without repeats", () => {
    for (let i = 0; i < 15; i++)
      writeFileSync(join(workspace, `notes/n${i}.md`), `# Crack note ${i}\ncrack growth\n`);
    const first = workspaceSearch({ ...where(), query: "crack" });
    assert.equal(first.hits.length, 10);
    assert.ok(first.next);
    const second = workspaceSearch({ ...where(), query: "crack", cursor: first.next });
    const ids = [...first.hits, ...second.hits].map((h) => h.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(second.hits.length >= 5);
  });

  it("filters by kind", () => {
    const out = workspaceSearch({ ...where(), query: "loading", kinds: ["proposal"] });
    assert.ok(out.hits.length >= 1);
    assert.ok(out.hits.every((h) => h.kind === "proposal"));
  });
});

describe("workspace_read", () => {
  it("returns one item under a token cap, and a pointer to the rest when it is longer", () => {
    const short = workspaceRead({ ...where(), id: "note:spectrum-loading" });
    assert.match(short.content, /Block loading/);
    assert.equal(short.next, undefined);
    const long = workspaceRead({ ...where(), id: "note:long", maxTokens: 200 });
    assert.ok(long.content.length <= 200 * 4);
    assert.ok(long.next);
    const rest = workspaceRead({
      ...where(),
      id: "note:long",
      part: long.next as string,
      maxTokens: 200,
    });
    assert.ok(rest.content.length > 0);
    assert.notEqual(rest.content, long.content);
  });

  it("records what was read: the id and its revision", () => {
    const out = workspaceRead({ ...where(), id: "note:load-ratio" });
    assert.equal(out.read.id, "note:load-ratio");
    assert.match(out.read.revision, /^sha256:/);
  });

  it("refuses an unknown id", () => {
    assert.throws(() => workspaceRead({ ...where(), id: "note:nope" }), /no workspace item/);
  });
});

describe("workspace_neighbors", () => {
  it("walks one step of links and backlinks, including links to ids that are not notes", () => {
    const out = workspaceNeighbors({ ...where(), id: "note:load-ratio" });
    assert.ok(out.links.some((l) => l.id === "note:spectrum-loading"));
    assert.ok(out.links.some((l) => l.id === "C-004"));
    const back = workspaceNeighbors({ ...where(), id: "note:spectrum-loading" });
    assert.ok(back.backlinks.some((l) => l.id === "note:load-ratio"));
    assert.ok(
      back.backlinks.some((l) => l.kind === "proposal"),
      "a proposal targeting the note is a backlink",
    );
  });
});

describe("context card", () => {
  it("carries ids and counts only, never content", () => {
    const card = buildContextCard(
      {
        activeView: "editor",
        openFile: { path: "notes/spectrum-loading.md", revision: "sha256:abc" },
        selectedIds: ["note:spectrum-loading"],
      },
      buildWorkspaceIndex(where()),
    );
    assert.match(card.text, /note:spectrum-loading/);
    assert.match(card.text, /1 proposal awaiting a decision/);
    assert.doesNotMatch(card.text, /Block loading changes/);
    assert.equal(card.dropped, 0);
  });

  it("stays under about 300 tokens and says how many items it dropped", () => {
    const many = Array.from({ length: 400 }, (_, i) => `ref:S-${String(i).padStart(4, "0")}`);
    const card = buildContextCard(
      { activeView: "library", selectedIds: many },
      buildWorkspaceIndex(where()),
    );
    assert.ok(card.text.length <= 300 * 4, `${card.text.length}`);
    assert.ok(card.dropped > 0);
    assert.match(card.text, new RegExp(`${card.dropped} more`));
  });
});
