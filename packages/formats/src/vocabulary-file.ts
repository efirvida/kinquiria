/**
 * A controlled vocabulary in a file the person chose (ADR-0011 decision 1): its subjects, each with every name the
 * vocabulary gives it. Two forms are read: SKOS (RDF/XML, Turtle or N-Triples), and a table with a column for the name.
 * Only what the vocabulary declares as names of one subject is taken as such: a column of related words is not. Pure.
 */
import { parseCsv } from "./csv.js";
import { sniffDelimiter } from "./csv-document.js";

export interface VocabularySubject {
  /** Its code in the vocabulary ("74R20"), when it has one. */
  readonly code?: string;
  /** The name the vocabulary prefers. */
  readonly label: string;
  /** Its other names, in any language. */
  readonly others: readonly string[];
}

export interface VocabularyFile {
  /** What the vocabulary calls itself, when the file says it. */
  readonly title?: string;
  readonly subjects: readonly VocabularySubject[];
}

/** The file is none of the forms read here, or holds no subject. */
export class VocabularyFileError extends Error {}

const SKOS = "http://www.w3.org/2004/02/skos/core#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const TITLES = [
  "http://purl.org/dc/terms/title",
  "http://purl.org/dc/elements/1.1/title",
  "http://www.w3.org/2000/01/rdf-schema#label",
  `${SKOS}prefLabel`,
];

type Value = { readonly text: string; readonly lang?: string } | { readonly iri: string };
type Emit = (subject: string, predicate: string, value: Value) => void;

/** One line, without the notes to the reader that MSC writes after a name: "Fatigue [See also 74R20]". */
const clean = (text: string): string =>
  text
    .replace(/\s*[[{][^\]}]*[\]}]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

function subjectOf(
  code: string | undefined,
  names: readonly string[],
): VocabularySubject | undefined {
  const [label, ...others] = [...new Set(names.map(clean).filter((name) => name !== ""))];
  if (label === undefined) return undefined;
  const written = code?.trim();
  return { ...(written ? { code: written } : {}), label, others };
}

// ---- SKOS: the statements of the file, then the concepts among them

function collect(read: (emit: Emit) => void): VocabularyFile {
  const about = new Map<string, Map<string, Value[]>>();
  read((subject, predicate, value) => {
    const held = about.get(subject) ?? new Map<string, Value[]>();
    about.set(subject, held);
    held.set(predicate, [...(held.get(predicate) ?? []), value]);
  });
  /** English first, then what names no language, then the others: the interface and the libraries are in English. */
  const texts = (held: ReadonlyMap<string, readonly Value[]>, predicate: string): string[] => {
    const rank = (lang: string | undefined) => (/^en\b/i.test(lang ?? "") ? 0 : lang ? 2 : 1);
    return (held.get(predicate) ?? [])
      .flatMap((value) => ("text" in value ? [value] : []))
      .sort((a, b) => rank(a.lang) - rank(b.lang))
      .map((value) => value.text);
  };
  const isA = (held: ReadonlyMap<string, readonly Value[]>, kind: string) =>
    held.get(`${RDF}type`)?.some((value) => "iri" in value && value.iri === `${SKOS}${kind}`) ===
    true;
  const subjects: VocabularySubject[] = [];
  let title: string | undefined;
  for (const held of about.values()) {
    if (isA(held, "ConceptScheme")) {
      title ??= TITLES.flatMap((predicate) => texts(held, predicate))[0];
      continue;
    }
    const names = ["prefLabel", "altLabel", "hiddenLabel"].flatMap((name) =>
      texts(held, `${SKOS}${name}`),
    );
    const subject = subjectOf(texts(held, `${SKOS}notation`)[0], names);
    if (subject !== undefined) subjects.push(subject);
  }
  return { ...(title === undefined ? {} : { title: clean(title) }), subjects };
}

const ENTITY: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const character = (code: number): string =>
  code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
const unescapeXml = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) =>
    hex !== undefined
      ? character(Number.parseInt(hex, 16))
      : dec !== undefined
        ? character(Number(dec))
        : (ENTITY[name] ?? whole),
  );

/** The statements of RDF/XML as vocabularies are published: a node element for each subject, a property element in it. */
function readXml(text: string, emit: Emit): void {
  interface Open {
    readonly name: string;
    readonly names: ReadonlyMap<string, string>;
    readonly lang: string | undefined;
    /** The subject of a node element; of a property element, the one it says something about. */
    readonly subject: string;
    readonly node: boolean;
    text: string;
    /** The property has another subject inside, or names it. */
    linked: boolean;
  }
  const open: Open[] = [];
  let blank = 0;
  const tag =
    /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const match of text.matchAll(tag)) {
    const [, cdata, closing, name = "", written = "", empty, chars] = match;
    const at = open.at(-1);
    if (cdata !== undefined || chars !== undefined) {
      if (at !== undefined) at.text += cdata ?? unescapeXml(chars ?? "");
      continue;
    }
    if (name === "") continue;
    const close = () => {
      const done = open.pop();
      if (done !== undefined && !done.node && !done.linked && done.text.trim() !== "")
        emit(done.subject, done.name, {
          text: done.text,
          ...(done.lang === undefined ? {} : { lang: done.lang }),
        });
    };
    if (closing === "/") {
      close();
      continue;
    }
    const attributes = new Map(
      [...written.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(
        ([, key = "", double, single]) => [key, unescapeXml(double ?? single ?? "")] as const,
      ),
    );
    const names = new Map(at?.names);
    for (const [key, value] of attributes)
      if (key === "xmlns") names.set("", value);
      else if (key.startsWith("xmlns:")) names.set(key.slice(6), value);
    const whole = (qualified: string): string => {
      const colon = qualified.indexOf(":");
      const prefix = colon < 0 ? "" : qualified.slice(0, colon);
      return `${names.get(prefix) ?? ""}${qualified.slice(colon + 1)}`;
    };
    const attribute = (local: string): string | undefined =>
      [...attributes].find(([key]) => key.includes(":") && whole(key) === `${RDF}${local}`)?.[1];
    const lang = attributes.get("xml:lang") ?? at?.lang;
    const full = whole(name);
    const root = full === `${RDF}RDF`;
    // Node and property elements alternate from the root down.
    const node = !root && (at === undefined || at.name === `${RDF}RDF` || !at.node);
    const id = attribute("ID");
    const subject = root
      ? ""
      : node
        ? (attribute("about") ?? (id === undefined ? `_:x${++blank}` : `#${id}`))
        : (at?.subject ?? "");
    if (node) {
      if (at !== undefined && !at.node && at.name !== `${RDF}RDF`) {
        at.linked = true;
        emit(at.subject, at.name, { iri: subject });
      }
      if (full !== `${RDF}Description`) emit(subject, `${RDF}type`, { iri: full });
      // A name can also be written as an attribute of the node.
      for (const [key, value] of attributes)
        if (key.includes(":") && whole(key).startsWith(SKOS))
          emit(subject, whole(key), { text: value });
    }
    const resource = node || root ? undefined : attribute("resource");
    if (resource !== undefined) emit(subject, full, { iri: resource });
    open.push({ name: full, names, lang, subject, node, text: "", linked: resource !== undefined });
    if (empty === "/") close();
  }
}

const TURTLE =
  /#[^\n]*|<([^<>\s]*)>|"""((?:[^"\\]|\\[\s\S]|"(?!""))*)"""|'''((?:[^'\\]|\\[\s\S]|'(?!''))*)'''|"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|@([A-Za-z]+(?:-[A-Za-z0-9]+)*)|\^\^|([;,.[\]()])(?!\d)|([^\s;,<>"'[\]()]+)/g;
const ESCAPE: Readonly<Record<string, string>> = { t: "\t", n: "\n", r: "\r", b: "\b", f: "\f" };
const unescapeTurtle = (text: string): string =>
  text.replace(/\\(?:u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|(.))/g, (_, short, long, one) =>
    one === undefined ? character(Number.parseInt(short ?? long, 16)) : (ESCAPE[one] ?? one),
  );

/** The statements of Turtle and of N-Triples. What is inside [ ] or ( ) is passed over: no name of a subject is there. */
function readTurtle(text: string, emit: Emit): void {
  const prefixes = new Map<string, string>();
  let base = "";
  let terms: Value[] = [];
  let depth = 0;
  /** The word that starts a directive, and the prefix it names. */
  let directive: string | undefined;
  let naming = "";
  let typed = false;
  const say = () => {
    const [subject, predicate, value] = terms;
    if (subject && predicate && value && "iri" in subject && "iri" in predicate)
      emit(subject.iri, predicate.iri, value);
  };
  for (const match of text.matchAll(TURTLE)) {
    const [whole, iri, long, longer, double, single, at, mark, word] = match;
    if (whole.startsWith("#")) continue;
    if (mark === "[" || mark === "(") {
      if (depth++ === 0) terms.push({ iri: `_:t${match.index}` });
      continue;
    }
    if (mark === "]" || mark === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth > 0) continue;
    if (whole === "^^") {
      typed = true;
      continue;
    }
    if (typed) {
      typed = false;
      continue;
    }
    if (directive !== undefined) {
      if (iri !== undefined) {
        if (directive === "prefix") prefixes.set(naming, iri);
        else base = iri;
        directive = undefined;
      } else if (word !== undefined) naming = word.replace(/:$/, "");
      continue;
    }
    if (
      at === "prefix" ||
      at === "base" ||
      (terms.length === 0 && /^(prefix|base)$/i.test(word ?? ""))
    ) {
      directive = (at ?? word ?? "").toLowerCase();
      naming = "";
      continue;
    }
    if (mark !== undefined) {
      say();
      terms = mark === "." ? [] : terms.slice(0, mark === ";" ? 1 : 2);
      continue;
    }
    const quoted = long ?? longer ?? double ?? single;
    if (quoted !== undefined) terms.push({ text: unescapeTurtle(quoted) });
    else if (at !== undefined) {
      const last = terms.pop();
      if (last !== undefined) terms.push("text" in last ? { text: last.text, lang: at } : last);
    } else if (iri !== undefined)
      terms.push({ iri: /^[a-z][\w+.-]*:/i.test(iri) ? iri : `${base}${iri}` });
    else if (word === "a" && terms.length === 1) terms.push({ iri: `${RDF}type` });
    else if (word !== undefined) {
      const colon = word.indexOf(":");
      const known = colon < 0 ? undefined : prefixes.get(word.slice(0, colon));
      terms.push(
        known === undefined
          ? colon < 0
            ? { text: word }
            : { iri: word }
          : { iri: `${known}${word.slice(colon + 1)}` },
      );
    }
  }
  say();
}

// ---- A table

const HEADERS = {
  code: /^(code|id|notation|identifier|uri|\w+[ _]?id|código)$/i,
  label:
    /^(label|name|term|text|title|subject|preferred[ _]?(label|name|term)|pref[ _]?label|display[ _]?name|topic([ _]?name)?|heading|nombre|término)$/i,
  others:
    /^(alt(ernative)?[ _]?(labels?|names?|terms?)|synonyms?|variants?|aliases|other[ _]?names?|hidden[ _]?labels?|display[ _]?name[ _]?alternatives|sinónimos?|variantes?)$/i,
} as const;

function readTable(text: string, fallback: string): VocabularyFile {
  const [header = [], ...rows] = parseCsv(text, sniffDelimiter(text, fallback));
  const column = (names: RegExp) => header.findIndex((cell) => names.test(cell.trim()));
  const label = column(HEADERS.label);
  if (label < 0)
    throw new VocabularyFileError("the table has no column for the name of each subject");
  const code = column(HEADERS.code);
  const others = header.flatMap((cell, at) => (HEADERS.others.test(cell.trim()) ? [at] : []));
  return {
    subjects: rows.flatMap((row) => {
      const more = others.flatMap((at) => (row[at] ?? "").split(/[|;]/));
      // A row with no name of its own is not a subject, whatever else it says.
      if ((row[label] ?? "").trim() === "") return [];
      return subjectOf(code < 0 ? undefined : row[code], [row[label] ?? "", ...more]) ?? [];
    }),
  };
}

/** The vocabulary in a file, by its name and its text. Throws `VocabularyFileError` when it holds none. */
export function parseVocabularyFile(name: string, text: string): VocabularyFile {
  const start = text.replace(/^\uFEFF/, "").trimStart();
  const extension = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  const found = /^<(\?xml|rdf:|!--|!DOCTYPE|[\w-]+:RDF)/i.test(start)
    ? collect((emit) => readXml(start, emit))
    : /^(ttl|n3|nt|turtle)$/.test(extension) ||
        /^(@prefix|@base|prefix |base |<https?:)/i.test(start)
      ? collect((emit) => readTurtle(start, emit))
      : readTable(start, extension === "tsv" ? "\t" : ",");
  if (found.subjects.length === 0) throw new VocabularyFileError("the file has no subject in it");
  return found;
}
