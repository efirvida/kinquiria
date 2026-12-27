/**
 * What the report and the flow of a systematic review say (ADR-0019 decision 7), in the languages of the application. A
 * report is a document of the person: it is written in their language, or in that of the manuscript it goes into.
 */
const many =
  (one: string, other: string) =>
  (n: number): string =>
    (n === 1 ? one : other).replaceAll("#", String(n));

const EN = {
  code: "en",
  babel: "english",
  and: "and",
  flow: "Flow of the works",
  flowCaption: (name: string, included: number, found: number) =>
    `Flow of the works of the systematic review “${name}”: ${included} included of ${found} found.`,
  found: many("# found", "# found"),
  different: many("# different work", "# different works"),
  twice: many("# found twice", "# found twice"),
  elsewhere: many("# added from elsewhere", "# added from elsewhere"),
  from: {
    references: many(
      "# from the references of other works",
      "# from the references of other works",
    ),
    person: many("# that somebody suggested", "# that somebody suggested"),
    other: many("# from another place", "# from another place"),
  },
  addedToo: (n: number, parts: string) =>
    `${n === 1 ? "One work" : `${n} works`} that the search did not find ${n === 1 ? "was" : "were"} added: ${parts}.`,
  screened: many("# screened by title and abstract", "# screened by title and abstract"),
  excluded: many("# excluded", "# excluded"),
  unclear: many("# unclear", "# unclear"),
  undecided: many("# not decided yet", "# not decided yet"),
  conflict: many("# disagreement, not settled", "# disagreements, not settled"),
  toRead: many("# full text to read", "# full texts to read"),
  noText: many("# could not be obtained", "# could not be obtained"),
  read: many("# read in full", "# read in full"),
  included: many("# included", "# included"),
  retracted: many("# retracted, or reported as retracted", "# retracted, or reported as retracted"),
  notRead: (provider: string, returned: number, total: number) =>
    `${provider} gave the first ${returned} of ${total} matches; the others were not read.`,
  silent: (provider: string) => `${provider} did not answer.`,
  step: "Step",
  what: "What",
  count: "Works",
  question: "Question",
  methods: "Methods",
  includeWhen: "Works were included when:",
  excludeWhen: "Works were excluded when:",
  searched: (sources: string, date: string | undefined) =>
    `The search was run in ${sources}${date === undefined ? "" : `, last on ${date}`}, with these words:`,
  years: (from: number | undefined, to: number | undefined) =>
    from === undefined
      ? `Only works up to ${to} were asked for.`
      : to === undefined
        ? `Only works from ${from} on were asked for.`
        : `Only works from ${from} to ${to} were asked for.`,
  notSearched: "The search has not been run yet.",
  onePerson: "One person decided on each work.",
  withModel: (models: string) =>
    `One person decided on each work, with a language model${models === "" ? "" : ` (${models})`} as second reader. The model only proposes: no work was included or excluded by it alone.`,
  modelDid: (made: number, changed: number) =>
    `It made ${made} ${made === 1 ? "decision" : "decisions"}, of which the person changed ${changed}. Its accuracy on this question was not measured.`,
  modelValues: (proposed: number, changed: number) =>
    `It proposed ${proposed} of the extracted values, of which the person changed ${changed}.`,
  versions: (n: number, earlier: number) =>
    `The protocol is at version ${n}. ${earlier} ${earlier === 1 ? "decision was" : "decisions were"} made under an earlier version.`,
  results: "Results",
  seeFlow: "shows how many works there were at each step.",
  figure: "Figure",
  table: "Table",
  characteristics: "Included works",
  characteristicsCaption: "What was read in each included work.",
  noneIncluded: "No work is included yet after reading it in full.",
  excludedFull: "Works excluded after reading them in full",
  work: "Work",
  reason: "Reason",
  page: (n: number) => `p. ${n}`,
  notReported: "not reported",
  notReadValue: "not read",
  unconfirmed: "proposed, not confirmed",
  invalid: "its sentence was not found in the text",
  pending: "What is not finished",
  waiting: "Works with no decision yet",
  waitingFirst: "by title and abstract",
  waitingFull: "in full",
  waitingWhy: { todo: "not decided", conflict: "disagreement not settled", unclear: "unclear" },
  andMore: (n: number) => `and ${n} more`,
  notObtained: "Works whose full text could not be obtained",
  valuesLeft: (n: number) =>
    `${n} ${n === 1 ? "value of the table is" : "values of the table are"} not confirmed by a person.`,
  finished: "Every work has a decision, every text was obtained and every value was confirmed.",
  limits:
    "This report is written from the records of the review. It does not assess the risk of bias of the works, nor how certain the evidence is.",
};
export type ReviewWords = typeof EN;

const ES: ReviewWords = {
  code: "es",
  babel: "spanish",
  and: "y",
  flow: "Flujo de los trabajos",
  flowCaption: (name, included, found) =>
    `Flujo de los trabajos de la revisión sistemática «${name}»: ${included} incluidos de ${found} encontrados.`,
  found: many("# encontrado", "# encontrados"),
  different: many("# trabajo distinto", "# trabajos distintos"),
  twice: many("# encontrado dos veces", "# encontrados dos veces"),
  elsewhere: many("# añadido de otro sitio", "# añadidos de otros sitios"),
  from: {
    references: many(
      "# de las referencias de otros trabajos",
      "# de las referencias de otros trabajos",
    ),
    person: many("# que alguien sugirió", "# que alguien sugirió"),
    other: many("# de otro sitio", "# de otro sitio"),
  },
  addedToo: (n, parts) =>
    n === 1
      ? `Se añadió un trabajo que la búsqueda no encontró: ${parts}.`
      : `Se añadieron ${n} trabajos que la búsqueda no encontró: ${parts}.`,
  screened: many("# cribado por título y resumen", "# cribados por título y resumen"),
  excluded: many("# excluido", "# excluidos"),
  unclear: many("# dudoso", "# dudosos"),
  undecided: many("# sin decidir todavía", "# sin decidir todavía"),
  conflict: many("# desacuerdo sin resolver", "# desacuerdos sin resolver"),
  toRead: many("# texto completo por leer", "# textos completos por leer"),
  noText: many("# no se pudo obtener", "# no se pudieron obtener"),
  read: many("# leído completo", "# leídos completos"),
  included: many("# incluido", "# incluidos"),
  retracted: many(
    "# retractado, o señalado como retractado",
    "# retractados, o señalados como retractados",
  ),
  notRead: (provider, returned, total) =>
    `${provider} dio los primeros ${returned} de ${total} resultados; los demás no se leyeron.`,
  silent: (provider) => `${provider} no respondió.`,
  step: "Paso",
  what: "Qué",
  count: "Trabajos",
  question: "Pregunta",
  methods: "Métodos",
  includeWhen: "Se incluyeron los trabajos que cumplen:",
  excludeWhen: "Se excluyeron los trabajos que cumplen:",
  searched: (sources, date) =>
    `La búsqueda se hizo en ${sources}${date === undefined ? "" : `, por última vez el ${date}`}, con estas palabras:`,
  years: (from, to) =>
    from === undefined
      ? `Solo se pidieron trabajos hasta ${to}.`
      : to === undefined
        ? `Solo se pidieron trabajos desde ${from}.`
        : `Solo se pidieron trabajos de ${from} a ${to}.`,
  notSearched: "La búsqueda no se ha hecho todavía.",
  onePerson: "Una persona decidió sobre cada trabajo.",
  withModel: (models) =>
    `Una persona decidió sobre cada trabajo, con un modelo de lenguaje${models === "" ? "" : ` (${models})`} como segundo lector. El modelo solo propone: ningún trabajo se incluyó ni se excluyó solo por él.`,
  modelDid: (made, changed) =>
    `Tomó ${made} ${made === 1 ? "decisión" : "decisiones"}, de las que la persona cambió ${changed}. Su acierto en esta pregunta no se midió.`,
  modelValues: (proposed, changed) =>
    `Propuso ${proposed} de los valores extraídos, de los que la persona cambió ${changed}.`,
  versions: (n, earlier) =>
    `El protocolo va por la versión ${n}. ${earlier} ${earlier === 1 ? "decisión se tomó" : "decisiones se tomaron"} con una versión anterior.`,
  results: "Resultados",
  seeFlow: "muestra cuántos trabajos hubo en cada paso.",
  figure: "Figura",
  table: "Tabla",
  characteristics: "Trabajos incluidos",
  characteristicsCaption: "Lo que se leyó en cada trabajo incluido.",
  noneIncluded: "Todavía no hay ningún trabajo incluido después de leerlo completo.",
  excludedFull: "Trabajos excluidos después de leerlos completos",
  work: "Trabajo",
  reason: "Motivo",
  page: (n) => `p. ${n}`,
  notReported: "no lo dice",
  notReadValue: "sin leer",
  unconfirmed: "propuesto, sin confirmar",
  invalid: "su frase no se encontró en el texto",
  pending: "Lo que no está terminado",
  waiting: "Trabajos sin decisión todavía",
  waitingFirst: "por título y resumen",
  waitingFull: "completos",
  waitingWhy: { todo: "sin decidir", conflict: "desacuerdo sin resolver", unclear: "dudoso" },
  andMore: (n) => `y ${n} más`,
  notObtained: "Trabajos cuyo texto completo no se pudo obtener",
  valuesLeft: (n) =>
    `${n} ${n === 1 ? "valor de la tabla no lo ha confirmado" : "valores de la tabla no los ha confirmado"} una persona.`,
  finished:
    "Todos los trabajos tienen decisión, se obtuvieron todos los textos y se confirmaron todos los valores.",
  limits:
    "Este informe se escribe a partir de los registros de la revisión. No valora el riesgo de sesgo de los trabajos ni la certeza de la evidencia.",
};

/** The words in a language given by its code (`es-MX`); English for one the application does not speak. */
export const reviewWords = (language: string): ReviewWords => (/^es\b/i.test(language) ? ES : EN);

const PROVIDERS: Readonly<Record<string, string>> = {
  crossref: "Crossref",
  openalex: "OpenAlex",
  datacite: "DataCite",
  pubmed: "PubMed",
  europepmc: "Europe PMC",
  arxiv: "arXiv",
  semanticscholar: "Semantic Scholar",
  core: "CORE",
};
/** A source as it calls itself. */
export const sourceName = (id: string): string => PROVIDERS[id.toLowerCase()] ?? id;

/** "a, b and c". */
export const listed = (items: readonly string[], { and }: Pick<ReviewWords, "and">): string =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`;
