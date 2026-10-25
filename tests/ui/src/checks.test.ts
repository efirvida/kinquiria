import assert from "node:assert/strict";
import { test } from "node:test";
import { checkCss, fixturePath, references } from "./checks.ts";

test("colours are allowed only in token definitions; comments and selectors are not colours", () => {
  assert.deepEqual(checkCss(":root { --ink: #123; } #abc { color: var(--ink); } /* red */", new Set()), []);
  assert.deepEqual(checkCss("a { color: #123; background: rgb(1 2 3); border-color: red; }", new Set()), ["hard-coded colour: #123", "hard-coded colour: rgb(", "hard-coded colour: red"]);
});

test("token-based colour mixing is not a literal colour", () => {
  assert.deepEqual(checkCss("a { color: color-mix(in srgb, var(--ink) 30%, transparent); }", new Set(["--ink"])), []);
  assert.deepEqual(checkCss("a { color: color-mix(in srgb, red, var(--ink)); }", new Set(["--ink"])), ["hard-coded colour: red"]);
});

test("custom properties must resolve, including fallback references", () => {
  assert.deepEqual(checkCss("a { color: var(--ink, var(--missing)); }", new Set(["--ink"])), ["undefined token: --missing"]);
  assert.deepEqual(checkCss("a { color: var(--ink); }", new Set(["--ink"])), []);
});

test("references include HTML, CSS assets, fragments and SVG icons", () => {
  assert.deepEqual(references('<a href="page.html#x"></a><use href="#i-x"/><img src="x.png"><style>a{background:url(../x.svg)}</style>'), ["page.html#x", "#i-x", "x.png", "../x.svg"]);
});

test("uncommon named colours and literal fallbacks cannot bypass the colour rule", () => {
  assert.deepEqual(checkCss("a { color: papayawhip; background: var(--ink, #fff); }", new Set(["--ink"])), ["hard-coded colour: papayawhip", "hard-coded colour: #fff"]);
});

test("fixture paths are content-independent and unique per exact URL", () => {
  assert.match(fixturePath("https://esm.sh/a@1"), /^[a-f0-9]{64}$/);
  assert.notEqual(fixturePath("https://esm.sh/a@1"), fixturePath("https://esm.sh/a@2"));
});
