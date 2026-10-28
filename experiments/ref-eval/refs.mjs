// Shared pieces: text normalisation, DOI handling, the library reader, and the "gold-ish" reference
// lists and citation contexts (GROBID TEI, JATS, Elsevier). Plain regex XML reading: this is a spike.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// ---------- normal forms ----------

export function normText(s) {
  return String(s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export const words = (s) => normText(s).split(" ").filter(Boolean);

export function jaccard(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 && B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Share of `needle` words present in `hay`. */
export function containment(needle, hay) {
  const H = new Set(hay);
  const N = [...new Set(needle)];
  return N.length === 0 ? 0 : N.filter((w) => H.has(w)).length / N.length;
}

/** Best Jaccard of `title` words against any contiguous window of the entry words (sizes L-1..L+2). */
export function windowJaccard(titleWords, entryWords) {
  const L = titleWords.length;
  let best = 0;
  for (let size = Math.max(1, L - 1); size <= L + 2; size++) {
    for (let i = 0; i + size <= entryWords.length; i++) {
      const j = jaccard(titleWords, entryWords.slice(i, i + size));
      if (j > best) best = j;
    }
  }
  return best;
}

export function normDoi(s) {
  if (!s) return undefined;
  const m = String(s).match(/10\.\d{4,9}\/[^\s"<>]+/);
  if (!m) return undefined;
  return m[0].replace(/[.,;:)\]}>]+$/, "").toLowerCase();
}

export function findDois(text) {
  return [...String(text).matchAll(/10\.\d{4,9}\/[^\s"<>]+/g)]
    .map((m) => normDoi(m[0]))
    .filter(Boolean);
}

export const years = (text) => [...String(text).matchAll(/\b(19|20)\d\d\b/g)].map((m) => Number(m[0]));

// ---------- XML helpers ----------

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENT[e] ?? m;
  });
}
export const stripTags = (s) => decodeXml(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

// ---------- the library ----------

function readJsonDir(dir) {
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")))
    : [];
}

/** Every source with its identifiers and the blobs of its PDF, TEI and publisher XML. */
export function loadLibrary(root) {
  const lib = join(root, "library");
  const versions = Object.fromEntries(readJsonDir(join(lib, "versions")).map((v) => [v.id, v]));
  const assets = readJsonDir(join(lib, "assets"));
  const blob = (a) => {
    const h = a.byteHash.replace(/^sha256:/, "");
    return join(lib, "blobs", h.slice(0, 2), h);
  };
  const sources = readJsonDir(join(lib, "sources")).map((s) => {
    const own = assets.filter((a) => versions[a.sourceVersionId]?.sourceId === s.id);
    const pick = (pred) => own.find(pred);
    const doi = normDoi(s.externalIds?.find((e) => e.scheme === "doi")?.value);
    const xml = pick((a) => a.mediaType === "application/xml");
    const els = pick((a) => a.mediaType === "application/x-elsevier-fulltext+xml");
    const tei = pick((a) => a.mediaType === "application/tei+xml");
    const pdf = pick((a) => a.mediaType === "application/pdf");
    return {
      id: s.id,
      title: s.title,
      doi,
      pdfBlob: pdf && blob(pdf),
      teiBlob: tei && blob(tei),
      xmlBlob: (xml ?? els) && blob(xml ?? els),
      xmlKind: xml ? "jats" : els ? "elsevier" : undefined,
    };
  });
  return sources.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------- gold: GROBID TEI ----------

/**
 * @typedef {{key:string, position:number, title?:string, surnames:string[], year?:number, doi?:string, raw:string}} GoldRef
 * @typedef {{key:string, sentence:string, previous?:string, marker:string}} GoldContext
 */

/** The reference list of a GROBID TEI (the `<listBibl>` of `<back>`; the header's biblStruct has no xml:id). */
export function parseTeiRefs(tei) {
  const refs = [];
  const re = /<biblStruct\b([^>]*)>([\s\S]*?)<\/biblStruct>/g;
  let m;
  while ((m = re.exec(tei))) {
    const id = /xml:id="([^"]+)"/.exec(m[1])?.[1];
    if (!id) continue;
    const body = m[2];
    const analytic = /<analytic>([\s\S]*?)<\/analytic>/.exec(body)?.[1];
    const monogr = /<monogr>([\s\S]*?)<\/monogr>/.exec(body)?.[1];
    const titleOf = (s) => (s ? /<title\b[^>]*>([\s\S]*?)<\/title>/.exec(s)?.[1] : undefined);
    const title = stripTags(titleOf(analytic) ?? titleOf(monogr) ?? "") || undefined;
    const surnames = [...body.matchAll(/<surname>([\s\S]*?)<\/surname>/g)].map((x) => stripTags(x[1]));
    const when = /<date\b[^>]*\bwhen="(\d{4})/.exec(body)?.[1];
    const doi = normDoi(/<idno type="DOI">([\s\S]*?)<\/idno>/.exec(body)?.[1]);
    const raw = stripTags(/<note type="raw_reference">([\s\S]*?)<\/note>/.exec(body)?.[1] ?? "");
    refs.push({
      key: id,
      position: refs.length,
      ...(title ? { title } : {}),
      surnames,
      ...(when ? { year: Number(when) } : {}),
      ...(doi ? { doi } : {}),
      raw,
    });
  }
  return refs;
}

const SENT = /(?<=[.!?])\s+(?=[A-Z0-9(\[])/;
const ABBREV = /(?:et al|e\.g|i\.e|fig|figs|eq|eqs|ref|refs|vs|cf|no|sec|tab)\.$/i;

/** Sentence splitter that does not break after common abbreviations. */
export function splitSentences(text) {
  const out = [];
  let cur = "";
  for (const piece of text.split(SENT)) {
    cur = cur ? `${cur} ${piece}` : piece;
    if (ABBREV.test(cur.trim())) continue;
    out.push(cur.trim());
    cur = "";
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Citation contexts of a GROBID TEI body: each bibr `<ref>` with its sentence and the one before. */
export function parseTeiContexts(tei) {
  const body = /<body>([\s\S]*?)<\/body>/.exec(tei)?.[1] ?? "";
  const out = [];
  for (const p of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)) {
    const inner = p[1];
    let sents = [...inner.matchAll(/<s\b[^>]*>([\s\S]*?)<\/s>/g)].map((x) => x[1]);
    if (sents.length === 0) {
      // No sentence segmentation: split the stripped paragraph, keeping ref targets by order.
      sents = [inner];
    }
    sents.forEach((raw, i) => {
      for (const r of raw.matchAll(/<ref\b[^>]*type="bibr"[^>]*target="#([^"]+)"[^>]*>([\s\S]*?)<\/ref>/g)) {
        out.push({
          key: r[1],
          marker: stripTags(r[2]),
          sentence: stripTags(raw),
          ...(i > 0 ? { previous: stripTags(sents[i - 1]) } : {}),
        });
      }
    });
  }
  return out;
}

/** How a paper cites, from the text of its bibr `<ref>` elements in the TEI. */
export function citationStyleFromTei(tei) {
  const marks = [...tei.matchAll(/<ref\b[^>]*type="bibr"[^>]*>([\s\S]*?)<\/ref>/g)].map((x) => stripTags(x[1]));
  const n = marks.length;
  if (n === 0) return { style: "none", n };
  const bracket = marks.filter((t) => /^[\[(]\s*\d/.test(t) || /^\d+\s*[\])]/.test(t)).length;
  const bare = marks.filter((t) => /^\d+(?:\s*[,–-]\s*\d+)*$/.test(t)).length;
  const ay = marks.filter((t) => /[\p{L}]{2,}.*\d{4}/u.test(t) || /^\d{4}[a-z]?\)?$/.test(t)).length;
  const best = Math.max(bracket, bare, ay);
  const style = best === bracket ? "numeric-bracket" : best === ay ? "author-year" : "numeric-bare(superscript?)";
  return { style, n, shares: { bracket: bracket / n, bare: bare / n, authorYear: ay / n } };
}

// ---------- gold: JATS ----------

export function parseJatsRefs(xml) {
  const list = /<ref-list\b[\s\S]*?<\/ref-list>/.exec(xml)?.[0] ?? "";
  const refs = [];
  for (const m of list.matchAll(/<ref\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/ref>/g)) {
    const raw = stripTags(m[2].replace(/<label>[\s\S]*?<\/label>/, ""));
    const title = stripTags(/<article-title>([\s\S]*?)<\/article-title>/.exec(m[2])?.[1] ?? "") || undefined;
    const doi =
      normDoi(/<pub-id pub-id-type="doi">([\s\S]*?)<\/pub-id>/.exec(m[2])?.[1]) ??
      normDoi(/xlink:href="https?:\/\/doi\.org\/([^"]+)"/.exec(m[2])?.[1]) ??
      findDois(raw)[0];
    const surnames = [...m[2].matchAll(/<surname>([\s\S]*?)<\/surname>/g)].map((x) => stripTags(x[1]));
    const label = stripTags(/<label>([\s\S]*?)<\/label>/.exec(m[2])?.[1] ?? "");
    const year = Number(/\b(19|20)\d\d\b/.exec(label)?.[0] ?? years(raw).at(-1));
    refs.push({
      key: m[1],
      position: refs.length,
      ...(title ? { title } : {}),
      surnames: surnames.length ? surnames : [raw.split(/[,:]/)[0]],
      ...(Number.isFinite(year) && year ? { year } : {}),
      ...(doi ? { doi } : {}),
      raw,
    });
  }
  return refs;
}

/** JATS: bibr xrefs (possibly self-closing, several rids) with the containing sentence. */
export function parseJatsContexts(xml) {
  const body = /<body>([\s\S]*?)<\/body>/.exec(xml)?.[1] ?? "";
  const out = [];
  for (const p of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)) {
    // Replace each bibr xref by a unique sentinel so sentence splitting can find it afterwards.
    const targets = [];
    const marked = p[1].replace(/<xref\b[^>]*ref-type="bibr"[^>]*rid="([^"]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/xref>)/g, (_, rid, txt) => {
      targets.push(rid.split(/\s+/));
      return `\u0001${targets.length - 1}\u0002${txt ? stripTags(txt) : ""}`;
    });
    if (targets.length === 0) continue;
    const sentences = splitSentences(stripTags(marked.replace(/<mml:math[\s\S]*?<\/mml:math>/g, " ")));
    sentences.forEach((s, i) => {
      for (const t of s.matchAll(/\u0001(\d+)\u0002/g))
        for (const key of targets[Number(t[1])])
          out.push({
            key,
            marker: "",
            sentence: s.replace(/\u0001\d+\u0002/g, ""),
            ...(i > 0 ? { previous: sentences[i - 1].replace(/\u0001\d+\u0002/g, "") } : {}),
          });
    });
  }
  return out;
}

// ---------- gold: Elsevier full text ----------

export function parseElsevierRefs(xml) {
  const refs = [];
  for (const m of xml.matchAll(/<ce:bib-reference\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/ce:bib-reference>/g)) {
    const b = m[2];
    const title = stripTags(/<sb:maintitle>([\s\S]*?)<\/sb:maintitle>/.exec(b)?.[1] ?? "") || undefined;
    const surnames = [...b.matchAll(/<ce:surname>([\s\S]*?)<\/ce:surname>/g)].map((x) => stripTags(x[1]));
    const raw = stripTags(/<ce:source-text\b[^>]*>([\s\S]*?)<\/ce:source-text>/.exec(b)?.[1] ?? "") || stripTags(b);
    const date = /<sb:date>(\d{4})/.exec(b)?.[1];
    const doi = findDois(stripTags(b))[0] ?? findDois(b)[0];
    refs.push({
      key: m[1],
      position: refs.length,
      ...(title ? { title } : {}),
      surnames,
      ...(date ? { year: Number(date) } : {}),
      ...(doi ? { doi } : {}),
      raw,
    });
  }
  return refs;
}

export function parseElsevierContexts(xml) {
  const out = [];
  const known = new Set([...xml.matchAll(/<ce:bib-reference\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const p of xml.matchAll(/<ce:(?:simple-)?para\b[^>]*>([\s\S]*?)<\/ce:(?:simple-)?para>/g)) {
    const targets = [];
    const marked = p[1].replace(/<ce:cross-refs?\b[^>]*refid="([^"]+)"[^>]*>([\s\S]*?)<\/ce:cross-refs?>/g, (_, rid, txt) => {
      const ids = rid.split(/\s+/).filter((id) => known.has(id));
      if (ids.length === 0) return stripTags(txt);
      targets.push(ids);
      return `\u0001${targets.length - 1}\u0002${stripTags(txt)}`;
    });
    if (targets.length === 0) continue;
    const sentences = splitSentences(stripTags(marked.replace(/<mml:math[\s\S]*?<\/mml:math>/g, " ")));
    sentences.forEach((s, i) => {
      for (const t of s.matchAll(/\u0001(\d+)\u0002/g))
        for (const key of targets[Number(t[1])])
          out.push({
            key,
            marker: "",
            sentence: s.replace(/\u0001\d+\u0002/g, ""),
            ...(i > 0 ? { previous: sentences[i - 1].replace(/\u0001\d+\u0002/g, "") } : {}),
          });
    });
  }
  return out;
}

export function readText(path) {
  return readFileSync(path, "utf8");
}

// ---------- matching a Node-extracted entry to a gold reference ----------

/**
 * Greedy one-to-one matching of entry strings to gold references.
 * Evidence, strongest first: DOI literally in the entry (3), gold title words contained in the entry (2 + share,
 * needs >= 4 title words and >= 0.8 contained), first author surname + year both in the entry (1).
 * @returns {Map<number, {key:string, how:"doi"|"title"|"author-year"}>} entry index -> gold ref
 */
export function matchEntries(entryTexts, goldRefs) {
  const pairs = [];
  const ew = entryTexts.map(words);
  const ed = entryTexts.map(findDois);
  const ey = entryTexts.map(years);
  entryTexts.forEach((_, i) => {
    goldRefs.forEach((g) => {
      let score = 0;
      let how;
      if (g.doi && ed[i].includes(g.doi)) [score, how] = [3, "doi"];
      else {
        const tw = g.title ? words(g.title) : [];
        const c = tw.length >= 4 ? containment(tw, ew[i]) : 0;
        if (c >= 0.8) [score, how] = [2 + c, "title"];
        else if (
          g.surnames[0] &&
          g.year &&
          words(g.surnames[0]).every((w) => ew[i].includes(w)) &&
          ey[i].includes(g.year) &&
          tw.length < 4
        )
          [score, how] = [1, "author-year"];
      }
      if (score > 0) pairs.push({ i, g, score, how, gap: Math.abs(i - g.position) });
    });
  });
  pairs.sort((a, b) => b.score - a.score || a.gap - b.gap);
  const usedE = new Set();
  const usedG = new Set();
  const out = new Map();
  for (const p of pairs) {
    if (usedE.has(p.i) || usedG.has(p.g.key)) continue;
    usedE.add(p.i);
    usedG.add(p.g.key);
    out.set(p.i, { key: p.g.key, how: p.how });
  }
  return out;
}
