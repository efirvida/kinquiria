import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createGrammarStore } from "./grammar-store.js";
import { bringWritingHabits } from "./writing-habits.js";

async function begun(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "wb-habits-"));
  try {
    await mkdir(join(root, ".vscode"));
    for (const [path, content] of Object.entries(files)) await writeFile(join(root, path), content);
    await bringWritingHabits(root, "main.tex");
    const settings = layoutPath(root, "settings");
    return {
      language: existsSync(settings)
        ? JSON.parse(await readFile(settings, "utf8")).values["manuscript.language"]
        : undefined,
      ...createGrammarStore({ projectDir: root }).read(),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const HIDDEN = JSON.stringify({ rule: "DE_QUE", sentence: "^\\QPienso de que sí.\\E$" });

test("what was taught to LTeX comes, without what is not a word, a rule or a sentence, and the language of VS Code prevails", async () => {
  assert.deepEqual(
    await begun({
      "main.tex": "\\usepackage[english]{babel}",
      ".vscode/settings.json": '{\n  // "ltex.language": "fr",\n  "ltex.language": "es",\n}',
      ".vscode/ltex.dictionary.es.txt":
        "OpenFOAM\r\n\r\nOpenFOAM\ntwo words\n:/other.txt\nbarlovento\n",
      ".vscode/ltex.dictionary.xx.txt": "nothing\n",
      ".vscode/ltex.disabledRules.es.txt": "UPPERCASE\nnot a rule\n",
      ".vscode/ltex.hiddenFalsePositives.es.txt": `${HIDDEN}\n{"rule":"X"}\nbroken\n`,
    }),
    {
      language: "es",
      dictionary: { es: ["OpenFOAM", "barlovento"] },
      ignoredRules: { es: ["UPPERCASE"] },
      ignoredHere: { es: [HIDDEN] },
    },
  );
});

test("with no VS Code the document says its language, and one that says none leaves the person's own", async () => {
  const of = async (tex: string) => (await begun({ "main.tex": tex })).language;
  assert.equal(await of("\\usepackage[english, spanish,es-tabla]{babel}"), "es");
  assert.equal(await of("\\usepackage[main=brazilian,english]{babel}"), "pt-BR");
  assert.equal(await of("\\setmainlanguage{french}"), "fr");
  assert.equal(await of("% \\usepackage[spanish]{babel}\n\\documentclass{article}"), undefined);
});
