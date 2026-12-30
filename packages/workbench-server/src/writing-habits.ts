/**
 * What the person's folder already says of their writing, brought to a project that begins there (ADR-0113): the language of
 * the text, and what they taught to LTeX in VS Code: words, rules it does not report and findings hidden in one sentence
 * (`.vscode/ltex.dictionary.<language>.txt` and its two sisters, one a line).
 * Their files are read and never written.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { declaredLanguage } from "@kinquiria/formats";
import { createGrammarStore } from "./grammar-store.js";
import { isLtexLanguage, LTEX_LANGUAGE_CODES } from "./ltex-languages.js";
import { writeConfiguration } from "./settings-store.js";

/** The language a document declares, as the checker names it: English is of the United States when nothing else is said. */
function languageOf(tex: string): string | undefined {
  const declared = declaredLanguage(tex);
  if (declared === undefined) return undefined;
  const base = declared.slice(0, 2);
  return (
    [declared, base === "en" ? "en-US" : base].find(isLtexLanguage) ??
    LTEX_LANGUAGE_CODES.find((code) => code.startsWith(`${base}-`))
  );
}

export async function bringWritingHabits(root: string, manuscript?: string): Promise<void> {
  const editor = join(root, ".vscode");
  const text = (path: string) => readFile(path, "utf8").catch(() => "");
  const store = createGrammarStore({ projectDir: root });
  const taught: string[] = [];
  for (const name of (await readdir(editor).catch(() => [])).sort()) {
    const [, list, language] =
      /^ltex\.(dictionary|disabledRules|hiddenFalsePositives)\.(.+)\.txt$/.exec(name) ?? [];
    if (!isLtexLanguage(language)) continue;
    if (!taught.includes(language)) taught.push(language);
    const lines = (await text(join(editor, name))).split(/\r?\n/);
    if (list === "dictionary") store.bringWords(language, lines);
    else if (list === "disabledRules") store.bringRules(language, lines);
    else store.bringHere(language, lines);
  }
  // The settings of VS Code may have comments, so the line is looked for: a commented one does not begin with its name.
  const [, chosen] =
    /^\s*"ltex\.language"\s*:\s*"([^"]+)"/m.exec(await text(join(editor, "settings.json"))) ?? [];
  const language =
    (isLtexLanguage(chosen) ? chosen : undefined) ??
    (manuscript === undefined ? undefined : languageOf(await text(join(root, manuscript)))) ??
    (taught.length === 1 ? taught[0] : undefined);
  if (language !== undefined)
    writeConfiguration(layoutPath(root, "settings"), {
      values: { "manuscript.language": language },
      routing: {},
    });
}
