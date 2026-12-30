import assert from "node:assert/strict";
import { test } from "node:test";
import { monacoTheme, ownSchemesOf } from "../src/renderer/appearance/schemes.ts";
import { plainJson, readTheme } from "../src/renderer/appearance/vscode-theme.ts";

const read = (theme: object | string, file = "night-color-theme.json") =>
  readTheme(typeof theme === "string" ? theme : JSON.stringify(theme), file);

test("a theme as VS Code writes it: comments, trailing commas and scopes of every form", () => {
  const found = read(`{
    "$schema": "vscode://schemas/color-theme", // the "schema"
    "type": "dark",
    /* the window */
    "colors": { "editor.background": "#101010", "editor.foreground": "#EEE", "editor.selectionBackground": "#ffffff80", },
    "tokenColors": [
      { "settings": { "foreground": "#123456" } },
      { "scope": "comment, punctuation.definition.comment", "settings": { "foreground": "#777777" } },
      { "scope": ["keyword"], "settings": { "foreground": "#aa0000" } },
      { "scope": ["keyword.control"], "settings": { "foreground": "#bb0000" } },
      { "scope": "constant", "settings": { "foreground": "#00aaff" } },
      { "scope": "constant.numeric", "settings": { "foreground": "#00bbff" } },
      { "scope": "string", "settings": { "fontStyle": "italic" } },
      { "scope": "string", "settings": { "foreground": "#00cc00" } },
      { "scope": "source.python string", "settings": { "foreground": "#ff00ff" } },
    ],
  }`);
  assert.ok("scheme" in found);
  const { scheme } = found;
  assert.deepEqual(
    [scheme.id, scheme.name, scheme.mode, scheme.bg, scheme.text, scheme.selection],
    ["own-night", "night", "dark", "#101010", "#eeeeee", "#888888"],
  );
  assert.deepEqual(
    [scheme.comment, scheme.command, scheme.math, scheme.number, scheme.string, scheme.function],
    ["#777777", "#bb0000", "#00aaff", "#00bbff", "#00cc00", "#eeeeee"],
  );
  assert.equal(scheme.brackets.length, 3);
  assert.equal(monacoTheme(scheme).base, "vs-dark");
  // It is kept with the settings and read again as it was.
  assert.deepEqual(ownSchemesOf(JSON.stringify([scheme, { id: "own-broken" }])), [scheme]);
});

test("a light theme is known by its background, and a text with marks of a comment is not cut", () => {
  const found = read({
    name: "Día // claro",
    colors: { "editor.background": "#fafafa" },
    tokenColors: [{ scope: "comment", settings: { foreground: "#888" } }],
  });
  assert.ok("scheme" in found);
  assert.deepEqual(
    [found.scheme.mode, found.scheme.name, found.scheme.id],
    ["light", "Día // claro", "own-d-a-claro"],
  );
  assert.equal(plainJson('{"a": "x, ]",}'), '{"a": "x, ]"}');
});

test("what is not a theme, or has no colours for the text, says so", () => {
  assert.deepEqual(read("not a theme"), { problem: "unreadable" });
  assert.deepEqual(read("[]"), { problem: "unreadable" });
  assert.deepEqual(read({ include: "./other.json" }), { problem: "no-colours" });
  assert.deepEqual(read({ tokenColors: "./x.tmTheme" }), { problem: "no-colours" });
  assert.deepEqual(ownSchemesOf("broken"), []);
});
