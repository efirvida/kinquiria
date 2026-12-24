import assert from "node:assert/strict";
import { test } from "node:test";
import { declaredLanguage, languageCode } from "./latex-language.js";

test("the language of a manuscript is the main one of babel or polyglossia", () => {
  const says = (tex: string, code: string | undefined) =>
    assert.equal(declaredLanguage(tex), code, tex);
  says("\\usepackage[spanish]{babel}", "es");
  says("\\usepackage[english,spanish,es-tabla]{babel}", "es");
  says("\\usepackage[main=french,english]{babel}", "fr");
  says("\\usepackage[\n  spanish,\n  english % the last\n]{babel}", "en");
  says("\\documentclass[12pt,ngerman]{article}\n\\usepackage{babel}", "de");
  says("\\documentclass[brazil]{article}\n\\usepackage{csquotes, babel}", "pt-BR");
  says("\\usepackage[mexican]{babel}", "es-MX");
  says("\\usepackage[spanish.mexico]{babel}", "es");
  says("\\usepackage{polyglossia}\n\\setdefaultlanguage[variant=british]{english}", "en");
  says("\\setmainlanguage{spanish}\\setotherlanguage{english}", "es");
  says("% \\usepackage[spanish]{babel}", undefined);
  says("\\usepackage[klingon]{babel}", undefined);
  says("\\documentclass[spanish]{article}", undefined);
  says("", undefined);
});

test("a language of the project is written as a name or as a code", () => {
  const written = ["Spanish", "es", "es-mx", " en ", "español", "x", "es-tabla"];
  assert.deepEqual(written.map(languageCode), [
    "es",
    "es",
    "es-MX",
    "en",
    undefined,
    undefined,
    undefined,
  ]);
});
