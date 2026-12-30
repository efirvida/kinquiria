/**
 * What the person's folder already says of their writing, brought to a project that begins there (ADR-0113): the language of
 * the text, and the words they taught to LTeX in VS Code (`.vscode/ltex.dictionary.<language>.txt`, one word a line).
 * Their files are read and never written.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { maskHidden } from "@kinquiria/formats";
import { createGrammarStore } from "./grammar-store.js";
import { isLtexLanguage } from "./ltex-languages.js";
import { writeConfiguration } from "./settings-store.js";

/** The names `babel` and `polyglossia` give to a language, and the checker's code for it. */
const LANGUAGE_OF_TEX: Readonly<Record<string, string>> = {
  american: "en-US",
  english: "en-US",
  usenglish: "en-US",
  british: "en-GB",
  ukenglish: "en-GB",
  australian: "en-AU",
  canadian: "en-CA",
  spanish: "es",
  french: "fr",
  german: "de-DE",
  ngerman: "de-DE",
  austrian: "de-AT",
  naustrian: "de-AT",
  portuguese: "pt-PT",
  portuges: "pt-PT",
  brazil: "pt-BR",
  brazilian: "pt-BR",
  italian: "it",
  dutch: "nl",
  catalan: "ca-ES",
  galician: "gl-ES",
  polish: "pl-PL",
  russian: "ru-RU",
  ukrainian: "uk-UA",
  slovak: "sk-SK",
  slovene: "sl-SI",
  romanian: "ro-RO",
  swedish: "sv",
  danish: "da-DK",
  greek: "el-GR",
};

/** The main language of a document: `main=`, or the last one that `babel` is given. */
function languageOfTex(text: string): string | undefined {
  const shown = maskHidden(text);
  const babel = /\\usepackage\s*\[([^\]]*)\]\s*\{babel\}/.exec(shown)?.[1];
  const names = babel?.split(",").map((name) => name.trim()) ?? [];
  const main = names.find((name) => /^main\s*=/.test(name))?.replace(/^main\s*=\s*/, "");
  const said =
    main ??
    names.filter((name) => name in LANGUAGE_OF_TEX).at(-1) ??
    /\\set(?:main|default)language\s*(?:\[[^\]]*\])?\s*\{(\w+)\}/.exec(shown)?.[1];
  return said === undefined ? undefined : LANGUAGE_OF_TEX[said.toLowerCase()];
}

export async function bringWritingHabits(root: string, manuscript?: string): Promise<void> {
  const editor = join(root, ".vscode");
  const text = (path: string) => readFile(path, "utf8").catch(() => "");
  const store = createGrammarStore({ projectDir: root });
  const taught: string[] = [];
  for (const name of (await readdir(editor).catch(() => [])).sort()) {
    const language = /^ltex\.dictionary\.(.+)\.txt$/.exec(name)?.[1];
    if (!isLtexLanguage(language)) continue;
    taught.push(language);
    store.bringWords(language, (await text(join(editor, name))).split(/\r?\n/));
  }
  // The settings of VS Code may have comments, so the line is looked for: a commented one does not begin with its name.
  const [, chosen] =
    /^\s*"ltex\.language"\s*:\s*"([^"]+)"/m.exec(await text(join(editor, "settings.json"))) ?? [];
  const language =
    (isLtexLanguage(chosen) ? chosen : undefined) ??
    (manuscript === undefined ? undefined : languageOfTex(await text(join(root, manuscript)))) ??
    (taught.length === 1 ? taught[0] : undefined);
  if (language !== undefined)
    writeConfiguration(layoutPath(root, "settings"), {
      values: { "manuscript.language": language },
      routing: {},
    });
}
