import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { i18n, isLanguage, localeOf, systemLocale } from "../src/renderer/i18n/language.ts";

test("the computer's language is used when we have it, else English", () => {
  assert.equal(systemLocale(["es-AR", "en"]), "es");
  assert.equal(systemLocale(["fr-FR", "es"]), "es");
  assert.equal(systemLocale(["fr"]), "en");
  assert.equal(systemLocale([]), "en");
  assert.equal(localeOf("system", ["es"]), "es");
  assert.equal(localeOf("en", ["es"]), "en");
});

test("the made-up language of the tests is not one a person can choose", () => {
  assert.equal(isLanguage("es"), true);
  assert.equal(isLanguage("pseudo"), false);
});

test("English is ready without a catalog", () => {
  assert.equal(i18n.locale, "en");
  assert.equal(i18n._("Library"), "Library");
});

test("Spanish has every sentence and every value English has", () => {
  const po = readFileSync(new URL("../src/renderer/i18n/locales/es.po", import.meta.url), "utf8");
  const pairs = [...po.matchAll(/^msgid "(.+)"\nmsgstr "(.*)"$/gm)];
  assert.ok(pairs.length > 50);
  // A value is `{name}` or `{name, plural, …}`; the words of a plural's branch are the translator's own.
  const names = (text: string) =>
    [...new Set(text.match(/(?<!\bone |\bother |=\d )\{\w+(?=[,}])/g) ?? [])].sort();
  for (const [, en, es] of pairs) {
    assert.ok(es, `no Spanish for: ${en}`);
    assert.deepEqual(names(es ?? ""), names(en ?? ""), en);
  }
});

test("Spanish calls a notebook by one word", () => {
  const po = readFileSync(new URL("../src/renderer/i18n/locales/es.po", import.meta.url), "utf8");
  // What is between braces is the name of a value, not a word a person reads.
  const said = po
    .split("\n\n")
    .map((entry) => (entry.split("\nmsgstr ")[1] ?? "").replace(/\{\w+/g, ""))
    .filter((words) => /\bnotebooks?\b/i.test(words));
  assert.deepEqual(said, []);
});
