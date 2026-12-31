import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { OPEN_DIALOGS, openOptions } from "../src/main/open-dialogs.ts";
import { dictionaries, textMenu, writingOf } from "../src/main/text-menu.ts";

const words = {
  cut: "Cortar",
  copy: "Copiar",
  paste: "Pegar",
  selectAll: "Seleccionar todo",
  addWord: "Añadir al diccionario",
  references: "Referencias",
  fullTexts: "Textos completos",
  vocabularies: "Vocabularios",
  reviewFiles: "Copias para revisar",
  libraries: "Bibliotecas",
  allFiles: "Todos los archivos",
};
const pressed = {
  isEditable: true,
  selectionText: "",
  misspelledWord: "",
  dictionarySuggestions: [] as string[],
  editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
};
const nothing = { replace() {}, learn() {} };

describe("the menu of a text (ADR-0109 item 10)", () => {
  it("has cut, copy, paste and select all in a field, in the person's words", () => {
    const rows = textMenu(pressed, words, nothing);
    assert.deepEqual(
      rows.filter(({ role }) => role).map(({ role, label, enabled }) => [role, label, enabled]),
      [
        ["cut", "Cortar", false],
        ["copy", "Copiar", false],
        ["paste", "Pegar", true],
        ["selectAll", "Seleccionar todo", true],
      ],
    );
  });

  it("offers the right words for one that is misspelled, and to learn it", () => {
    const done: string[] = [];
    const rows = textMenu(
      { ...pressed, misspelledWord: "metabolca", dictionarySuggestions: ["metabólica"] },
      words,
      { replace: (word) => done.push(`= ${word}`), learn: (word) => done.push(`+ ${word}`) },
    );
    for (const row of rows.slice(0, 2)) (row.click as () => void)();
    assert.deepEqual(done, ["= metabólica", "+ metabolca"]);
  });

  it("over a text that is only read, copies what is selected and is not there with nothing selected", () => {
    const read = { ...pressed, isEditable: false };
    assert.deepEqual(textMenu(read, words, nothing), []);
    assert.deepEqual(textMenu({ ...read, selectionText: "abc" }, words, nothing), [
      { role: "copy", label: "Copiar" },
    ]);
  });

  it("looks at the spelling in the person's language and in English", () => {
    assert.deepEqual(dictionaries("es", ["de", "en-GB", "en-US", "es", "es-ES"]), ["es", "en-US"]);
    assert.deepEqual(dictionaries("en", ["en-GB", "en-US"]), ["en-US"]);
    assert.deepEqual(dictionaries("xx", ["en-US"]), ["en-US"]);
  });

  it("takes from the page only whole words", () => {
    assert.equal(writingOf({ language: "es", words: { ...words, cut: 3 } }), undefined);
    assert.deepEqual(writingOf({ language: "es", words }), { language: "es", words });
  });
});

it("what main answers and what the page may ask of it are the same", () => {
  const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const answered = [...read("main/main.ts").matchAll(/ipcMain\.handle\("([^"]+)"/g)].map(
    ([, name]) => name,
  );
  const list = /OF_MAIN[^=]*= new Set\(\[([^\]]+)\]/.exec(read("preload/preload.cts"))?.[1] ?? "";
  const asked = [...list.matchAll(/"([^"]+)"/g)].map(([, name]) => name);
  assert.deepEqual(
    [...asked, "files.add"].sort(),
    [...new Set([...answered, ...Object.keys(OPEN_DIALOGS)])].sort(),
  );
});

it("a dialog says its kinds of files in the person's words, and opens where they are", () => {
  const folders = { project: "/work", keys: "/me/.ssh" };
  const { "dialog.chooseFile": file, "dialog.chooseKey": key } = OPEN_DIALOGS;
  assert.ok(file && key);
  assert.deepEqual(openOptions(file, folders, words), {
    properties: ["openFile"],
    defaultPath: "/work",
    filters: [
      { name: "Referencias", extensions: ["bib", "ris", "json", "pdf"] },
      { name: "Todos los archivos", extensions: ["*"] },
    ],
  });
  assert.deepEqual(openOptions(key, folders, {}), {
    properties: ["openFile", "showHiddenFiles"],
    defaultPath: "/me/.ssh",
  });
});
