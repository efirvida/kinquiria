/**
 * The grammar methods over a whole server (M8b), with the stand-in LTeX+ (`test-fixtures/fake-ltex.mjs`): the language is a project
 * setting; the dictionary lives in the project's application folder; removing LTeX+ or closing the server ends its process.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { installFakeLtex } from "../test-fixtures/install-fake-ltex.mjs";
import { withHarness } from "./test-support.js";

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sample = {
  path: "manuscript/main.tex",
  text: "A tset. The results shows it.",
  revision: "r1",
};

test("the language of the project's manuscripts is a project setting, a LanguageTool code, defaulting to English (US)", () =>
  withHarness(async (h) => {
    const read = async () =>
      (await h.call("settings.get", { scope: "project" })).values["manuscript.language"];
    assert.deepEqual(await read(), { value: "en-US", overridden: false });
    await h.call("settings.set", { scope: "project", key: "manuscript.language", value: "es" });
    assert.deepEqual(await read(), { value: "es", overridden: true });
    const saved = JSON.parse(readFileSync(layoutPath(h.fixture.projectDir, "settings"), "utf8"));
    assert.equal(
      saved.values["manuscript.language"],
      "es",
      "saved in the project, not for the person",
    );
    for (const bad of ["klingon", "", "EN-us", 3, null]) {
      const refused = await h.raw("settings.set", {
        scope: "project",
        key: "manuscript.language",
        value: bad,
      });
      assert.equal(refused.ok, false, JSON.stringify(bad));
    }
    assert.equal((await read())?.value, "es");
  }));

test("with LTeX+ not installed a check starts nothing, and the dictionary is still kept in the project", () =>
  withHarness(async (h) => {
    assert.deepEqual(await h.call("manuscript.grammar.check", sample), {
      state: "not_installed",
      revision: "r1",
    });
    assert.deepEqual(await h.call("manuscript.grammar.addWord", { word: "tset" }), {
      added: true,
      language: "en-US",
    });
    assert.deepEqual(await h.call("manuscript.grammar.addWord", { word: "tset" }), {
      added: false,
      language: "en-US",
    });
    assert.deepEqual(
      await h.call("manuscript.grammar.ignoreRule", { rule: "SUBJECT_VERB_AGREEMENT" }),
      { added: true, language: "en-US" },
    );
    const file = layoutPath(h.fixture.projectDir, "applicationFolder", "grammar.json");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
      dictionary: { "en-US": ["tset"] },
      ignoredRules: { "en-US": ["SUBJECT_VERB_AGREEMENT"] },
      ignoredHere: {},
    });
    // One finding in its sentence, as LTeX+ writes it: a formula and a citation are read as an ellipsis.
    const here = JSON.stringify({
      rule: "AGREEMENT_SENT_START",
      sentence:
        "^\\QThe results shows that \\E(?:Dummy|Ina|Dummy\\+)[0-9]+\\Q is stable \\E(?:Dummy|Ina)[0-9]+\\Q.\\E$",
    });
    assert.deepEqual(await h.call("manuscript.grammar.ignoreHere", { here }), {
      added: true,
      language: "en-US",
    });
    assert.deepEqual(await h.call("manuscript.grammar.ignored", {}), {
      language: "en-US",
      rules: ["SUBJECT_VERB_AGREEMENT"],
      here: [
        {
          id: here,
          rule: "AGREEMENT_SENT_START",
          sentence: "The results shows that … is stable ….",
        },
      ],
    });
    for (const ignored of [here, "SUBJECT_VERB_AGREEMENT"])
      assert.deepEqual(await h.call("manuscript.grammar.markAgain", { ignored }), {
        removed: true,
        language: "en-US",
      });
    assert.deepEqual(await h.call("manuscript.grammar.ignored", {}), {
      language: "en-US",
      rules: [],
      here: [],
    });
    assert.equal((await h.raw("manuscript.grammar.ignoreHere", { here: "{}" })).ok, false);
    assert.deepEqual(await h.call("manuscript.grammar.words", {}), {
      language: "en-US",
      words: ["tset"],
    });
    assert.deepEqual(await h.call("manuscript.grammar.removeWord", { word: "tset" }), {
      removed: true,
      language: "en-US",
    });
    assert.deepEqual(await h.call("manuscript.grammar.removeWord", { word: "tset" }), {
      removed: false,
      language: "en-US",
    });
    assert.deepEqual((await h.call("manuscript.grammar.words", {})).words, []);
    // What is refused: not a word, not a rule.
    assert.equal((await h.raw("manuscript.grammar.addWord", { word: "two words" })).ok, false);
    assert.equal((await h.raw("manuscript.grammar.ignoreRule", { rule: "not a rule!" })).ok, false);
    assert.equal(
      (await h.raw("manuscript.grammar.check", { path: "", text: "x", revision: "r" })).ok,
      false,
    );
  }));

test("the first check starts the process, and removing LTeX+ or closing the server ends it", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  const pids = join(tmpdir(), `kq-grammar-methods-${process.pid}`);
  mkdirSync(pids, { recursive: true });
  let afterRemove = -1;
  let running = -1;
  try {
    await withHarness(async (h) => {
      const { keptIn } = await h.call("manuscript.ltex.status", {});
      installFakeLtex(keptIn, { args: ["--pid-file", join(pids, "first")] });
      assert.equal(
        existsSync(join(pids, "first")),
        false,
        "nothing starts when the project opens or LTeX+ is installed",
      );
      const got = await h.call("manuscript.grammar.check", sample);
      assert.equal(got.state, "checked");
      afterRemove = Number(readFileSync(join(pids, "first"), "utf8"));
      assert.ok(alive(afterRemove));
      await h.call("manuscript.ltex.remove", {});
      assert.equal(alive(afterRemove), false, "removing LTeX+ ends the process that runs from it");
      assert.deepEqual(await h.call("manuscript.grammar.check", sample), {
        state: "not_installed",
        revision: "r1",
      });
      installFakeLtex(keptIn, { args: ["--pid-file", join(pids, "second")] });
      assert.equal(
        (await h.call("manuscript.grammar.check", { ...sample, revision: "r2" })).state,
        "checked",
      );
      running = Number(readFileSync(join(pids, "second"), "utf8"));
      assert.ok(alive(running));
    });
    assert.equal(alive(running), false, "closing the server ends the process");
  } finally {
    if (running > 0 && alive(running)) process.kill(running, "SIGKILL");
    rmSync(pids, { recursive: true, force: true });
  }
});
