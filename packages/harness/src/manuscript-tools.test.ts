import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  guardManuscriptCall,
  type ManuscriptOverview,
  type ManuscriptPort,
  manuscriptTools,
} from "./manuscript-tools.js";
import { VOICE_RULE } from "./voice.js";

const OVERVIEW: ManuscriptOverview = {
  main: "main.tex",
  files: ["main.tex"],
  sections: Array.from({ length: 230 }, (_, n) => `${n + 1} Part (main.tex:${n + 1})`),
  floats: [],
  citations: 0,
  notChecked: ["packagesNotInstalled: no LaTeX was found on this computer"],
  problems: {
    citationsWithoutEntry: [],
    referencesWithoutLabel: [],
    labelsWrittenTwice: [],
    packagesNotInstalled: [],
    commandsWithoutPackage: [],
  },
};

const port = (suggest: ManuscriptPort["suggest"]): ManuscriptPort => ({
  overview: async () => OVERVIEW,
  list: async () => ["main.tex"],
  read: async (path) => ({
    path,
    text: Array.from({ length: 500 }, (_, i) => `l${i + 1}`).join("\n"),
  }),
  have: async ({ type, file }) => ({
    rows: Array.from({ length: file === undefined ? 41 : 1 }, (_, i) => ({
      id: `R-${i}`,
      title: `${type ?? file} ${i}`,
      text: `\\kqtable{R-${i}}`,
    })),
    definitions: { path: "main.tex", line: "\\input{kq-generated/references}" },
  }),
  suggest,
});
const call = async (name: string, params: object, suggest: ManuscriptPort["suggest"]) => {
  const tool = manuscriptTools(port(suggest)).find((one) => one.name === name);
  return (await tool?.execute(params as never))?.details as Record<string, unknown>;
};
const never = async () => assert.fail("nothing is suggested");

test("a manuscript is read in parts, with the number of each line", async () => {
  const first = await call("manuscript_read", { path: "main.tex" }, never);
  assert.equal(first.next, 401);
  const rest = await call("manuscript_read", { path: "main.tex", from: 401 }, never);
  assert.match(String(rest.text), /^401: l401\n[\s\S]*\n500: l500$/);
  assert.equal(rest.next, undefined);
  assert.deepEqual(await call("manuscript_read", {}, never), { manuscripts: ["main.tex"] });
});

test("a long manuscript at a glance says how many of its parts are not listed", async () => {
  const seen = await call("manuscript_overview", { path: "main.tex" }, never);
  assert.equal((seen.sections as unknown[]).length, 200);
  assert.equal(seen.partsNotListed, 30);
  assert.deepEqual(seen.problems, {}, "only what there is");
  assert.match(String(seen.checked), /do not look for it again/);
  assert.deepEqual(
    seen.notChecked,
    OVERVIEW.notChecked,
    "what is not known is not said to be right",
  );
});

test("what the text can have comes with the text that puts it in, and with the line the manuscript lacks", async () => {
  const all = await call("manuscript_have", { type: "table" }, never);
  assert.equal((all.rows as unknown[]).length, 40);
  assert.equal(all.more, 1);
  const one = await call("manuscript_have", { file: "data/life.csv" }, never);
  assert.deepEqual(one, {
    rows: [{ id: "R-0", title: "data/life.csv 0", text: "\\kqtable{R-0}" }],
    definitions: { path: "main.tex", line: "\\input{kq-generated/references}" },
  });
  assert.equal((await call("manuscript_have", {}, never)).status, "refused");
});

test("a suggestion says whether it waits, is blocked, or could not be made", async () => {
  const params = { path: "main.tex", quote: "l1", replacement: "l2", why: "Clearer." };
  const changes = [{ kind: "number" as const, change: "removed" as const, item: "12" }];
  const said = async (suggest: ManuscriptPort["suggest"]) =>
    (await call("manuscript_suggest", params, suggest)).status;
  assert.equal(
    await said(async () => ({ proposalId: "P-1", blocked: false, changes: [] })),
    "waiting",
  );
  assert.equal(await said(async () => ({ proposalId: "P-1", blocked: true, changes })), "blocked");
  assert.equal(await said(async () => Promise.reject(new Error("not found"))), "refused");
});

test("a suggestion that repeats a source is blocked and comes back with the source", async () => {
  const runs = [
    {
      words: "the crack grows by a fixed amount in every block",
      count: 10,
      source: { id: "S-0001", title: "Crack growth", library: "main" },
    },
  ];
  const answered = await call(
    "manuscript_suggest",
    { path: "main.tex", quote: "l1", replacement: "l2", why: "Clearer." },
    async () => ({ proposalId: "P-1", blocked: true, changes: [], repeats: runs }),
  );
  assert.equal(answered.status, "blocked");
  assert.match(String(answered.reason), /^It repeats words of a source/);
  assert.deepEqual(answered.repeats, runs);
});

test("the start of a manuscript is read with the voice it is written in, under its rule", async () => {
  const tools = manuscriptTools({
    overview: async () => OVERVIEW,
    list: async () => [],
    have: never,
    read: async (path) => ({
      path,
      text: Array.from({ length: 500 }, (_, i) => `l${i + 1}`).join("\n"),
      voice: { text: "Short sentences.", sections: { methods: "Past tense." } },
    }),
    suggest: never,
  });
  const read = async (params: object) =>
    (await tools[0]?.execute(params as never))?.details as Record<string, unknown>;
  const first = await read({ path: "main.tex" });
  assert.equal(
    first.voice,
    `${VOICE_RULE}\n\nWhole text:\nShort sentences.\n\nMethods:\nPast tense.`,
  );
  assert.equal((await read({ path: "main.tex", from: 401 })).voice, undefined);
});

test("the general file tools do not write a manuscript, by name or by symlink", () => {
  const cwd = mkdtempSync(join(tmpdir(), "manuscript-tools-"));
  try {
    writeFileSync(join(cwd, "main.tex"), "x");
    symlinkSync(join(cwd, "main.tex"), join(cwd, "innocent.txt"));
    const refused = (tool: string, path: string) =>
      guardManuscriptCall(cwd, tool, { path })?.block ?? false;
    assert.equal(refused("write", "main.tex"), true);
    assert.equal(refused("edit", "@sections/New.TEX"), true);
    assert.equal(refused("write", "innocent.txt"), true);
    assert.equal(refused("read", "main.tex"), false);
    assert.equal(refused("write", "notes.md"), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
