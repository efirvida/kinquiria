import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { root } from "./fixtures.ts";
import { type EditorActions, type EditorTarget, editorRows, valueAt } from "../../../packages/workbench-app/src/renderer/viewers/manuscript/contextMenu.ts";

/** The editor's menu items are a pure function of the target; the three cards of context-menus.html are read from the file. */
type MenuItem = ReturnType<typeof editorRows>[number];
const html = readFileSync(join(root, "docs/design/mockups/context-menus.html"), "utf8");

/** A card's menu as `separator`, `note: …` and `label | code | hint` lines, its open submenus dropped, in the mockup's order. */
function drawn(label: string): string[] {
  const start = html.indexOf(`aria-label="${label}"`);
  const block = html
    .slice(start, html.indexOf("</article>", start))
    .replace(/<div class="menu cm-submenu"[\s\S]*?\n {6}<\/div>/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, "");
  const lines: string[] = [];
  for (const found of block.matchAll(/<hr class="menu-sep"|<p class="menu-note">([^<]*)<|<div class="menu-item[^"]*"[^>]*>([^<]*)(?:<code>([^<]*)<\/code>)?(?:<span class="hint">([^<]*)<\/span>)?/g)) {
    if (found[0].startsWith("<hr")) lines.push("separator");
    else if (found[1] !== undefined) lines.push(`note: ${found[1]}`);
    else lines.push(`${(found[2] ?? "").trim()} | ${found[3] ?? ""} | ${found[4] ?? ""}`);
  }
  return lines;
}

function flat(items: readonly MenuItem[]): string[] {
  return items.flatMap((item) => [
    ...(item.before === true ? ["separator"] : []),
    item.note === true ? `note: ${item.label}` : `${item.label} | ${item.code ?? ""} | ${item.hint ?? ""}`,
  ]);
}

const act: EditorActions = { clipboard() {}, wrap() {}, insert() {}, replace() {}, addWord() {}, ignoreRule() {} };

test("on a selection: the items are the card's, in order", () => {
  assert.deepEqual(flat(editorRows({ kind: "selection" }, act)), drawn("Editor, selection"));
});

test("on a \\kqvalue value: the items are the card's, in order", () => {
  assert.deepEqual(flat(editorRows({ kind: "value" }, act)), drawn("Editor, ledger value"));
});

test("on a grammar finding: the rule, the suggestions, then the card's rest", () => {
  const target: EditorTarget = { kind: "finding", rule: "Subject–verb agreement", suggestions: ["were", "have been"] };
  assert.deepEqual(flat(editorRows(target, act)), drawn("Editor, grammar finding"));
});

test("on a grammar finding, the suggestions, the dictionary and the rule act; a finding over several words cannot be added", () => {
  const calls: string[] = [];
  const live: EditorActions = { ...act, replace: (text) => calls.push(`replace ${text}`), addWord: () => calls.push("word"), ignoreRule: () => calls.push("rule") };
  const rows = editorRows({ kind: "finding", rule: "Subject–verb agreement", suggestions: ["were", "have been"], word: "was" }, live);
  for (const label of ["were", "have been", "Add to dictionary", "Ignore this rule"]) rows.find((row) => row.label === label)?.run?.();
  assert.deepEqual(calls, ["replace were", "replace have been", "word", "rule"]);
  const many = editorRows({ kind: "finding", rule: "x", suggestions: [] }, live).find((row) => row.label === "Add to dictionary");
  assert.equal(many?.run, undefined);
  assert.match(many?.reason ?? "", /more than one word/);
});

test("Format wraps with the marks the card names", () => {
  const calls: string[] = [];
  const format = editorRows({ kind: "selection" }, { ...act, wrap: (before, after) => calls.push(`${before}…${after}`) }).find((item) => item.label === "Format");
  for (const item of format?.children ?? []) item.run?.();
  assert.deepEqual(calls, ["\\textbf{…}", "\\emph{…}", "\\texttt{…}", "$…$", "\\[ … \\]"]);
});

test("valueAt finds the \\kqvalue that holds an offset and nothing else", () => {
  const text = "was \\kqvalue{C-004/mean}\\, cycles";
  assert.deepEqual(valueAt(text, 10), { from: 4, to: 24 });
  assert.equal(valueAt(text, 2), undefined);
  assert.equal(valueAt(text, 28), undefined);
});
