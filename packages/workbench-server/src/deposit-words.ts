/** What a package and its two statements say, in the language of the person's texts. Each sentence says one thing they gave. */
import type { CREDIT_ROLES } from "./deposit-methods.js";
import { LICENCES, ROLE_NAMES } from "./ro-crate.js";
import { listed } from "./systematic-words.js";

/** What a package shares, as a statement names it. */
export type Shared = "data" | "code" | "results";

const EN = {
  and: "and",
  availability: "Data availability",
  contributions: "Author contributions",
  the: { data: "data", code: "code", results: "results" } as Record<Shared, string>,
  article: { data: "the ", code: "the ", results: "the " } as Record<Shared, string>,
  open: (what: string, place: string) => `${what} of this study are openly available at ${place}.`,
  request: (what: string) => `${what} of this study are available from the authors on request.`,
  closed: (what: string) => `${what} of this study cannot be shared.`,
  dataUnder: (licence: string) => `The data are under the licence ${licence}.`,
  codeUnder: (licence: string) => `The code is under the licence ${licence}.`,
  // The package itself.
  made: (day: string) => `Package made on ${day}.`,
  who: "Who did what",
  what: "What is here",
  files: {
    data: "Data",
    code: "Code",
    results: "Results",
    environment: "Environment",
    plan: "Study plan",
    references: "References",
    claims: "What this work claims, and what it rests on",
    manuscript: "Manuscript",
    other: "Other files",
  },
  claimsSaid:
    "The passages are quoted from the works of `references.bib`, by the key that each has there. A page is the one of the PDF file.",
  relation: { supports: "Supports it", refutes: "Goes against it", mentions: "Mentions it" },
  page: (page: string) => `page ${page}`,
  retracted: "retracted",
  rests: "What it rests on",
  usesReferences: (file: string, n: number) =>
    `${file}: the ${n === 1 ? "reference" : `${n} references`} that this work uses.`,
  usesClaims: (file: string) =>
    `${file}: each thing that it claims, with the passages it rests on.`,
  usesArticles: (folder: string) =>
    `${folder}: articles of others. The licences below are not theirs: each has its own.`,
  results: "What made each result",
  by: (program: string, cell: number | undefined) =>
    cell === undefined ? program : `${program}, cell ${cell}`,
  reads: (files: string) => `reads ${files}`,
  proved: "What is proved",
  provedBy: (versions: string) =>
    `Lean ${versions}, with the Mathlib of its version, accepts the proof of each of these statements, and they rest on no axiom beyond Lean's own unless it is said. It does not say whether a statement is what the article says in words. A theorem of the files that is not here is not proved.`,
  equation: (label: string, file: string, statement: boolean) =>
    `the ${statement ? "statement" : "equation"} ${label} of ${file}`,
  equations: (all: string) => `Its authors say that it states ${all}`,
  assumes: (axioms: string) => `It also takes as true ${axioms}`,
  columns: "What the columns are",
  columnsOf: (table: string) => `What the columns of ${table} are`,
  unsaid: "not described",
  again: "How to run it again",
  againWith: (folder: string) =>
    `The exact version of every program is in \`${folder}/pixi.lock\`. With pixi (https://pixi.sh), from this folder: \`pixi install --frozen --manifest-path ${folder}/pixi.toml\`, and then \`pixi run --manifest-path ${folder}/pixi.toml python <script>\`. The scripts look for their files from this folder.`,
  licences: "Licences",
  dataLicence: "Data",
  codeLicence: "Code",
  noLicence: "none was given: ask the authors before you use it",
  metadata:
    "`ro-crate-metadata.json` says the same for programs (RO-Crate 1.1, Process Run Crate 0.5).",
  plan: {
    question: "Question",
    expects: "What was expected",
    measures: "What is measured, and how many",
    analysis: "Analysis",
    excludes: "What is left out, and why",
    wrong: "What would show that it is wrong",
  },
  version: (n: number, day: string) => `Version ${n}, fixed on ${day}`,
  reason: (text: string) => `Why it changed: ${text}`,
};
export type DepositWords = typeof EN;
const ES: DepositWords = {
  and: "y",
  availability: "Disponibilidad de los datos",
  contributions: "Contribuciones de los autores",
  the: { data: "datos", code: "código", results: "resultados" },
  article: { data: "los ", code: "el ", results: "los " },
  open: (what, place) => `${what} de este estudio están disponibles en abierto en ${place}.`,
  request: (what) => `${what} de este estudio se pueden pedir a los autores.`,
  closed: (what) => `${what} de este estudio no se pueden compartir.`,
  dataUnder: (licence) => `Los datos tienen la licencia ${licence}.`,
  codeUnder: (licence) => `El código tiene la licencia ${licence}.`,
  made: (day) => `Paquete hecho el ${day}.`,
  who: "Quién hizo qué",
  what: "Qué hay aquí",
  files: {
    data: "Datos",
    code: "Código",
    results: "Resultados",
    environment: "Entorno",
    plan: "Plan del estudio",
    references: "Referencias",
    claims: "Qué afirma este trabajo y en qué se apoya",
    manuscript: "Manuscrito",
    other: "Otros archivos",
  },
  claimsSaid:
    "Los pasajes son citas de los trabajos de `references.bib`, con la clave que cada uno tiene ahí. La página es la del archivo PDF.",
  relation: { supports: "La apoya", refutes: "Va en contra", mentions: "La menciona" },
  page: (page) => `página ${page}`,
  retracted: "retractado",
  rests: "En qué se apoya",
  usesReferences: (file, n) =>
    `${file}: ${n === 1 ? "la referencia" : `las ${n} referencias`} que usa este trabajo.`,
  usesClaims: (file) => `${file}: cada cosa que afirma, con los pasajes en que se apoya.`,
  usesArticles: (folder) =>
    `${folder}: artículos de otros. Las licencias de abajo no son las suyas: cada uno tiene la propia.`,
  results: "De dónde sale cada resultado",
  by: (program, cell) => (cell === undefined ? program : `${program}, celda ${cell}`),
  reads: (files) => `lee ${files}`,
  proved: "Qué está demostrado",
  provedBy: (versions) =>
    `Lean ${versions}, con el Mathlib de su versión, acepta la demostración de cada uno de estos enunciados, y no se apoyan en ningún axioma aparte de los de Lean salvo que se diga. No dice si un enunciado es lo que el artículo dice con palabras. Un teorema de los archivos que no esté aquí no está demostrado.`,
  equation: (label, file, statement) =>
    `${statement ? "el enunciado" : "la ecuación"} ${label} de ${file}`,
  equations: (all) => `Sus autores dicen que enuncia ${all}`,
  assumes: (axioms) => `Además da por cierto ${axioms}`,
  columns: "Qué es cada columna",
  columnsOf: (table) => `Qué es cada columna de ${table}`,
  unsaid: "sin describir",
  again: "Cómo volver a ejecutarlo",
  againWith: (folder) =>
    `La versión exacta de cada programa está en \`${folder}/pixi.lock\`. Con pixi (https://pixi.sh), desde esta carpeta: \`pixi install --frozen --manifest-path ${folder}/pixi.toml\`, y después \`pixi run --manifest-path ${folder}/pixi.toml python <script>\`. Los scripts buscan sus archivos desde esta carpeta.`,
  licences: "Licencias",
  dataLicence: "Datos",
  codeLicence: "Código",
  noLicence: "no se dio ninguna: pregunta a los autores antes de usarlo",
  metadata:
    "`ro-crate-metadata.json` dice lo mismo para los programas (RO-Crate 1.1, Process Run Crate 0.5).",
  plan: {
    question: "Pregunta",
    expects: "Qué se esperaba",
    measures: "Qué se mide y cuánto",
    analysis: "Análisis",
    excludes: "Qué se deja fuera y por qué",
    wrong: "Qué mostraría que es falso",
  },
  version: (n, day) => `Versión ${n}, fijada el ${day}`,
  reason: (text) => `Por qué cambió: ${text}`,
};
const spanish = (language: string) => /^es\b/i.test(language);
export const depositWords = (language: string): DepositWords => (spanish(language) ? ES : EN);

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const ended = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

export interface Said {
  readonly way: "open" | "request" | "closed";
  readonly place: string;
  readonly reason: string;
  readonly dataLicence: string;
  readonly codeLicence: string;
}
/** Empty while the person has not said where the data are, or why they are not open. */
export function availabilityOf(
  { way, place, reason, dataLicence, codeLicence }: Said,
  shared: readonly Shared[],
  language: string,
): string {
  const words = depositWords(language);
  if (shared.length === 0) return "";
  const what = capital(
    listed(
      shared.map((one) => `${words.article[one]}${words.the[one]}`),
      words,
    ),
  );
  if (way !== "open")
    return reason.trim() === "" ? "" : `${words[way](what)} ${ended(capital(reason.trim()))}`;
  if (place.trim() === "") return "";
  return [
    words.open(what, place.trim()),
    ...(shared.includes("data") && dataLicence !== ""
      ? [words.dataUnder(LICENCES[dataLicence]?.name ?? dataLicence)]
      : []),
    ...(shared.includes("code") && codeLicence !== ""
      ? [words.codeUnder(LICENCES[codeLicence]?.name ?? codeLicence)]
      : []),
  ].join(" ");
}

type Person = { readonly name: string; readonly roles: readonly (typeof CREDIT_ROLES)[number][] };
export const rolesOf = ({ roles }: Person, language: string): string =>
  roles.map((role) => ROLE_NAMES[spanish(language) ? "es" : "en"][role]).join(", ");
/** Who did what, as journals print it. Empty while nobody has said what they did. */
export const contributionsOf = (people: readonly Person[], language: string): string =>
  people
    .filter(({ roles }) => roles.length > 0)
    .map((one) => `${one.name}: ${rolesOf(one, language)}.`)
    .join(" ");
