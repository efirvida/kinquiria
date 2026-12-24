/**
 * The terms of titles and abstracts (ADR-0013 decision 9): what the works talk about when nobody declared a keyword.
 * Deterministic: runs of words between punctuation and function words, one to three words long, in the normal form of
 * keywords. A term is read from the text and is never a keyword, a concept or a record.
 */
import type { CatalogState } from "./catalog.js";
import { isStopword } from "./keyword-candidates.js";
import { normalizeKeyword } from "./keywords.js";
import { detectLanguage } from "./language.js";

/** How many terms a network can hold: the most telling ones; the others count as left out. */
export const TERM_LIMIT = 200;

const words = (text: string) => new Set(normalizeKeyword(text).split(" "));

const SPANISH = words(
  "a al ante aquel aquella aquellas aquellos así aún aunque bajo cada como con contra cual cuales cuando de del desde " +
    "donde dos durante e el ella ellas ellos en entre era eran es esa esas ese eso esos esta estas este esto estos está " +
    "están fue fueron ha han hasta hay la las le les lo los más me mediante mi muy ni no nos o os otra otras otro otros " +
    "para pero poco por porque que quien se sea según ser si sí sido sin sobre son su sus también tan tanto te tiene " +
    "tienen todo todos tras tu u un una unas uno unos y ya",
);

/** Words every abstract has. A term made only of them says nothing about its work. */
const BOILERPLATE = words(
  "paper papers article study studies studied work result results finding findings method methods methodology approach " +
    "approaches model models analysis analyses data problem problems use used using based new novel show shows shown " +
    "present presents presented propose proposes proposed describe describes described investigate investigated " +
    "report reports reported main different various several many also however therefore thus well may one two three " +
    "first second high low good better obtained compared application applications review introduction conclusion " +
    "conclusions case effect effects abstract estudio trabajo resultado resultados método métodos análisis modelo " +
    "modelos datos artículo presenta presentan propone utiliza utilizando nuevo nueva caso casos",
);

/** Verbs that open or close a run without being part of a term. */
const NOT_AT_AN_EDGE = words(
  "study studied use used using based show shows shown present presents presented propose proposes proposed describe " +
    "describes described investigate investigated report reports reported obtained compared also however therefore " +
    "thus may respectively presenta presentan propone utiliza utilizando",
);

const BREAK = /[!?;:,()[\]{}"“”«»]|\.(?=\s|$)/u;

/** The terms of one text, each once. */
export function termsOf(text: string): ReadonlySet<string> {
  const spanish = detectLanguage(text) === "es";
  const terms = new Set<string>();
  for (const segment of text.split(BREAK)) {
    let run: string[] = [];
    for (const token of [...normalizeKeyword(segment).split(" "), ""]) {
      if (token !== "" && !isStopword(token) && !(spanish && SPANISH.has(token))) {
        run.push(token);
        continue;
      }
      for (let start = 0; start < run.length; start++)
        for (let end = start + 1; end <= Math.min(run.length, start + 3); end++) {
          const term = run.slice(start, end);
          if (isTerm(term)) terms.add(term.join(" "));
        }
      run = [];
    }
  }
  return terms;
}

function isTerm(term: readonly string[]): boolean {
  const edges = [term[0] ?? "", term[term.length - 1] ?? ""];
  return (
    edges.every(
      (word) => word.length > 1 && !/^\p{N}+$/u.test(word) && !NOT_AT_AN_EDGE.has(word),
    ) && !term.every((word) => BOILERPLATE.has(word))
  );
}

/** The terms of the title and the abstract of every work. The abstract is the first one a version states. */
export function termsBySource(
  state: Pick<CatalogState, "sources" | "versions">,
): ReadonlyMap<string, ReadonlySet<string>> {
  const abstracts = new Map<string, string>();
  for (const version of state.versions)
    if (version.abstract !== undefined && !abstracts.has(version.sourceId))
      abstracts.set(version.sourceId, version.abstract);
  return new Map(
    state.sources.map((source) => [
      source.id,
      termsOf(`${source.title}. ${abstracts.get(source.id) ?? ""}`),
    ]),
  );
}

/**
 * The terms worth a dot, by the works that use them: in at least `least` works, without the pieces of a longer term that
 * is in all the same works ("element method" beside "finite element method"), the most used first, `TERM_LIMIT` of them.
 */
export function chosenTerms(
  bySource: ReadonlyMap<string, ReadonlySet<string>>,
  least: number,
): { readonly terms: ReadonlySet<string>; readonly seen: number } {
  const works = new Map<string, number>();
  for (const terms of bySource.values())
    for (const term of terms) works.set(term, (works.get(term) ?? 0) + 1);
  const pieces = new Set<string>();
  for (const [term, count] of works) {
    const parts = term.split(" ");
    for (let start = 0; start < parts.length; start++)
      for (let end = start + 1; end <= parts.length; end++) {
        const piece = parts.slice(start, end).join(" ");
        if (piece !== term && works.get(piece) === count) pieces.add(piece);
      }
  }
  const ranked = [...works]
    .filter(([term, count]) => count >= least && !pieces.has(term))
    .sort(
      ([a, m], [b, n]) =>
        n - m || b.split(" ").length - a.split(" ").length || (a < b ? -1 : a > b ? 1 : 0),
    );
  return { terms: new Set(ranked.slice(0, TERM_LIMIT).map(([term]) => term)), seen: works.size };
}
