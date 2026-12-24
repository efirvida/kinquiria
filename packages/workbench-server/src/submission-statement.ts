/**
 * The statement on the use of AI, made from what is recorded (ADR-0023 decision 7): the models that worked, the work they
 * did, the parts of the manuscript with accepted suggestions, and the texts put in another language. It is in the language
 * of the manuscript, not of the screen, because it goes into it. That a person reviewed the text is written only when that
 * person says so.
 */
export interface AiUse {
  /** The models that worked in the project, `provider/id`. */
  readonly models: readonly string[];
  readonly tasks: ReadonlySet<AiTask>;
  /** The sections with an accepted suggestion, by name; `abstract` is the abstract. */
  readonly sections: readonly string[];
  /** Accepted suggestions whose place in the text cannot be told now. */
  readonly unplaced: number;
  /** The languages texts were put into, by their name in the language of the statement. */
  readonly languages: readonly string[];
}
export type AiTask = "searching" | "reading" | "analysis" | "reviewing";

interface Words {
  readonly and: string;
  readonly tasks: Readonly<Record<AiTask, string>>;
  readonly wording: (where: string) => string;
  readonly wordingSomewhere: string;
  readonly abstract: string;
  readonly section: (name: string) => string;
  readonly translated: (languages: string) => string;
  readonly model: (names: string, many: boolean) => string;
  readonly all: (models: string, tasks: string) => string;
  readonly accepted: string;
  readonly responsible: (name: string) => string;
  readonly title: string;
}
const EN: Words = {
  and: "and",
  tasks: {
    searching: "to search the literature",
    reading: "to read sources and notes",
    analysis: "to write part of the analysis code",
    reviewing: "to look for weaknesses in the work",
  },
  wording: (where) => `to suggest wording in ${where}`,
  wordingSomewhere: "to suggest wording",
  abstract: "the abstract",
  section: (name) => `the section “${name}”`,
  translated: (languages) => `to put text of the authors into ${languages}`,
  model: (names, many) => `the ${many ? "models" : "model"} ${names}`,
  all: (models, tasks) => `The authors used Kinquiria with ${models} ${tasks}.`,
  accepted: "The authors decided on each suggestion, and the accepted ones are recorded.",
  responsible: (name) => `${name} reviewed the text and takes responsibility for it.`,
  title: "Statement on the use of AI",
};
const ES: Words = {
  and: "y",
  tasks: {
    searching: "para buscar bibliografía",
    reading: "para leer fuentes y notas",
    analysis: "para escribir parte del código del análisis",
    reviewing: "para buscar puntos débiles del trabajo",
  },
  wording: (where) => `para proponer cambios de redacción en ${where}`,
  wordingSomewhere: "para proponer cambios de redacción",
  abstract: "el resumen",
  section: (name) => `la sección «${name}»`,
  translated: (languages) => `para pasar texto propio a ${languages}`,
  model: (names, many) => (many ? `los modelos ${names}` : `el modelo ${names}`),
  all: (models, tasks) => `Se usó Kinquiria con ${models} ${tasks}.`,
  accepted: "Cada propuesta la decidió una persona, y las aceptadas están registradas.",
  responsible: (name) => `${name} revisó el texto y se hace responsable de él.`,
  title: "Declaración sobre el uso de IA",
};
const wordsOf = (language: string): Words => (/^es\b/i.test(language) ? ES : EN);

const listed = (items: readonly string[], and: string): string =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`;

/** Empty when no use of AI is recorded: then there is nothing to state from the records. */
export function statementOf(use: AiUse, language: string): string {
  const words = wordsOf(language);
  const order: readonly AiTask[] = ["searching", "reading", "analysis", "reviewing"];
  const tasks = order.filter((task) => use.tasks.has(task)).map((task) => words.tasks[task]);
  const suggested = use.sections.length > 0 || use.unplaced > 0;
  if (use.sections.length > 0)
    tasks.push(
      words.wording(
        listed(
          use.sections.map((name) => (name === "abstract" ? words.abstract : words.section(name))),
          words.and,
        ),
      ),
    );
  else if (use.unplaced > 0) tasks.push(words.wordingSomewhere);
  if (use.languages.length > 0) tasks.push(words.translated(listed(use.languages, words.and)));
  if (tasks.length === 0) return "";
  const names = use.models.map((model) => {
    const cut = model.indexOf("/");
    return cut < 0 ? model : `${model.slice(cut + 1)} (${model.slice(0, cut)})`;
  });
  const models =
    names.length === 0
      ? language.startsWith("es")
        ? "un modelo de lenguaje"
        : "a language model"
      : words.model(listed(names, words.and), names.length > 1);
  return [words.all(models, listed(tasks, words.and)), ...(suggested ? [words.accepted] : [])].join(
    " ",
  );
}

export const responsibility = (name: string, language: string): string =>
  wordsOf(language).responsible(name);
export const statementTitle = (language: string): string => wordsOf(language).title;
/** The name of a language in the statement. */
export const languageName = (code: string, language: string): string =>
  new Intl.DisplayNames([language], { type: "language" }).of(code) ?? code;

/** The words of a person as LaTeX prints them. */
export const asLatex = (text: string): string =>
  text
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/[&%$#_{}]/g, (sign) => `\\${sign}`)
    .replace(/\\textbackslash\\\{\\\}/g, "\\textbackslash{}")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/“/g, "``")
    .replace(/”/g, "''");
