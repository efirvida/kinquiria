/**
 * What the methods say of the records, in the language of the manuscript. Each sentence says one thing that is recorded, in
 * the past or as a fact, and none says why.
 */
import { listed } from "./systematic-words.js";

const EN = {
  and: "and",
  plan: "Study plan",
  planFixed: (day: string, results: number) =>
    `The plan of the study was fixed on ${day}, ${results === 0 ? "before any result was kept" : results === 1 ? "when 1 result had been kept already" : `when ${results} results had been kept already`}.`,
  planChanged: (day: string, reason: string) =>
    `It was changed on ${day}. The reason given: ${reason}`,
  expected: "It expected:",
  search: "Literature search",
  analysis: "Data and analysis",
  programs: "Programs",
  review: (name: string) => `Systematic review: ${name}`,
  methods: "Methods",
  searched: (from: string, to: string) =>
    `The literature was searched ${from === to ? `on ${from}` : `from ${from} to ${to}`}. For each search: its words, the sources that answered, how many of their matches were read, and the day.`,
  matches: (source: string, read: number, total: number | undefined) =>
    `${source} (${total === undefined || total < read ? read : `${read} of ${total}`})`,
  years: (from: number | undefined, to: number | undefined) =>
    from === undefined
      ? `works up to ${to}`
      : to === undefined
        ? `works from ${from} on`
        : `works from ${from} to ${to}`,
  more: (n: number) => (n === 1 ? "and 1 more search" : `and ${n} more searches`),
  byModel: (n: number, all: number, models: string) =>
    `${n === all ? (n === 1 ? "A language model wrote its words" : "A language model wrote the words of all of them") : `A language model wrote the words of ${n} of the ${all} searches`}${models === "" ? "" : ` (${models})`}.`,
  followed: (n: number) =>
    `Works were also looked for through the references of known works and the works that cite them, ${n === 1 ? "once" : `${n} times`}.`,
  added: (n: number) =>
    n === 1
      ? "1 of the works found was added to the library."
      : `${n} of the works found were added to the library.`,
  results: "The results come from these analyses:",
  reads: (files: string) => `, which reads ${files}`,
  titled: (title: string) => `“${title}”`,
  original: (files: string, many: boolean) =>
    many ? `${files} are kept as they came.` : `${files} is kept as it came.`,
  again: (day: string, same: number, all: number) =>
    `The analyses were run again from the beginning on ${day}, and ${same} of ${all} results came out the same.`,
  otherAgain: (different: number, absent: number) =>
    [
      ...(different === 0 ? [] : [`${different} came out different`]),
      ...(absent === 0 ? [] : [`${absent} did not come out`]),
    ].join(", and "),
  runWith: (programs: string) =>
    `The analyses run with ${programs}. The exact version of every package is kept with the project.`,
};
export type RecordsWords = typeof EN;

const ES: RecordsWords = {
  and: "y",
  plan: "Plan del estudio",
  planFixed: (day, results) =>
    `El plan del estudio se fijó el ${day}, ${results === 0 ? "antes de guardar ningún resultado" : results === 1 ? "cuando ya se había guardado 1 resultado" : `cuando ya se habían guardado ${results} resultados`}.`,
  planChanged: (day, reason) => `Se cambió el ${day}. El motivo que se dio: ${reason}`,
  expected: "Se esperaba:",
  search: "Búsqueda bibliográfica",
  analysis: "Datos y análisis",
  programs: "Programas",
  review: (name) => `Revisión sistemática: ${name}`,
  methods: "Métodos",
  searched: (from, to) =>
    `La bibliografía se buscó ${from === to ? `el ${from}` : `del ${from} al ${to}`}. De cada búsqueda se dan sus palabras, las fuentes que respondieron, cuántos de sus resultados se leyeron y el día.`,
  matches: (source, read, total) =>
    `${source} (${total === undefined || total < read ? read : `${read} de ${total}`})`,
  years: (from, to) =>
    from === undefined
      ? `trabajos hasta ${to}`
      : to === undefined
        ? `trabajos desde ${from}`
        : `trabajos de ${from} a ${to}`,
  more: (n) => (n === 1 ? "y 1 búsqueda más" : `y ${n} búsquedas más`),
  byModel: (n, all, models) =>
    `${n === all ? (n === 1 ? "Sus palabras las escribió un modelo de lenguaje" : "Las palabras de todas las escribió un modelo de lenguaje") : `Las palabras de ${n} de las ${all} búsquedas las escribió un modelo de lenguaje`}${models === "" ? "" : ` (${models})`}.`,
  followed: (n) =>
    `También se buscaron trabajos por las referencias de los ya conocidos y por los que los citan, ${n === 1 ? "una vez" : `${n} veces`}.`,
  added: (n) =>
    n === 1
      ? "1 de los trabajos encontrados se añadió a la biblioteca."
      : `${n} de los trabajos encontrados se añadieron a la biblioteca.`,
  results: "Los resultados salen de estos análisis:",
  reads: (files) => `, que lee ${files}`,
  titled: (title) => `«${title}»`,
  original: (files, many) =>
    many ? `${files} se conservan como llegaron.` : `${files} se conserva como llegó.`,
  again: (day, same, all) =>
    `Los análisis se ejecutaron otra vez desde el principio el ${day}, y ${same} de ${all} resultados salieron iguales.`,
  otherAgain: (different, absent) =>
    [
      ...(different === 0 ? [] : [`${different} salieron distintos`]),
      ...(absent === 0 ? [] : [`${absent} no salieron`]),
    ].join(" y "),
  runWith: (programs) =>
    `Los análisis se ejecutan con ${programs}. La versión exacta de cada paquete se conserva con el proyecto.`,
};

export const recordsWords = (language: string): RecordsWords => (/^es\b/i.test(language) ? ES : EN);
export const inList = (items: readonly string[], { and }: RecordsWords): string =>
  listed(items, { and });
