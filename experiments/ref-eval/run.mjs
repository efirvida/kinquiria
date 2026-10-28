// Runs the whole spike and writes report.json. Resume-safe: Crossref answers are cached under cache/crossref.
//   node run.mjs [--offline] [--library /tmp/rag-ws/test] [--cap 25]
// --offline answers only from the cache (entries without a cached answer count as "not looked up").
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareContexts, nodeContexts } from "./contexts.mjs";
import { entryQuery, judge, makeResolver } from "./crossref.mjs";
import {
  citationStyleFromTei, containment, findDois, loadLibrary, matchEntries, normDoi, normText, parseElsevierContexts,
  parseElsevierRefs, parseJatsContexts, parseJatsRefs, parseTeiContexts, parseTeiRefs, readText, words,
} from "./refs.mjs";
import { locateSection, splitEntries } from "./split.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? dflt : process.argv[i + 1];
};
const OFFLINE = process.argv.includes("--offline");
const LIBRARY = arg("library", "/tmp/rag-ws/test");
const CAP = Number(arg("cap", "25"));
const ENGINES = ["pdfjs", "liteparse"];
const PRIMARY = "pdfjs"; // fixed before looking at any number: the engine whose entries go to Crossref
const CACHE = join(here, "..", "pdf-eval", "cache");
const log = (m) => process.stderr.write(`${new Date().toISOString().slice(11, 19)} ${m}\n`);
const secs = (t0) => +((performance.now() - t0) / 1000).toFixed(4);
const pct = (a, b) => (b === 0 ? null : +(a / b).toFixed(4));

const lib = loadLibrary(LIBRARY);
const byDoi = new Map(lib.filter((s) => s.doi).map((s) => [s.doi, s.id]));
const libTitles = lib.map((s) => ({ id: s.id, norm: normText(s.title), words: words(s.title) }));

/** Library source a reference points to, by DOI or by title (equal normal form, or the whole title inside the text). */
function libraryTarget({ doi, title, text }) {
  if (doi && byDoi.has(normDoi(doi))) return { id: byDoi.get(normDoi(doi)), by: "doi" };
  const nt = title ? normText(title) : "";
  const hay = text ? words(text) : [];
  for (const t of libTitles) {
    if (t.words.length < 4) continue;
    if (nt && nt === t.norm) return { id: t.id, by: "title" };
    if (hay.length && containment(t.words, hay) >= 0.95 && normText(text).includes(t.norm)) return { id: t.id, by: "title" };
  }
  return undefined;
}

const STATS_FILE = join(here, "cache", "live-stats.json");
const liveStats = existsSync(STATS_FILE) ? JSON.parse(readFileSync(STATS_FILE, "utf8")) : { requests: null, failures: [], note: "no live run recorded" };
const resolver = OFFLINE ? undefined : makeResolver({ cacheDir: join(here, "cache", "crossref"), log });
const offlineCache = makeResolver({ cacheDir: join(here, "cache", "crossref"), minGapMs: 0, fetchImpl: async () => ({ status: 599 }), retries: 0 });

const papers = [];
const edges = { G: [], G25: [], N: [], Nplus: [], Nlocal: [], X: [] }; // from, to, by
const timing = { crossrefSeconds: 0 };

for (const s of lib) {
  const hasPdf = Boolean(s.pdfBlob);
  if (!hasPdf && !s.xmlBlob) continue;
  const paper = { id: s.id, title: s.title, doi: s.doi ?? null, hasPdf, hasTei: Boolean(s.teiBlob), xml: s.xmlKind ?? null };
  const t0 = performance.now();
  // ----- gold
  let grobid;
  let grobidCtx = [];
  if (s.teiBlob) {
    const tei = readText(s.teiBlob);
    const t = performance.now();
    grobid = parseTeiRefs(tei);
    grobidCtx = parseTeiContexts(tei);
    paper.style = citationStyleFromTei(tei);
    paper.grobid = {
      refs: grobid.length,
      withDoi: grobid.filter((r) => r.doi).length,
      withTitle: grobid.filter((r) => r.title).length,
      contexts: grobidCtx.filter((c) => grobid.some((r) => r.key === c.key)).length,
      refsCited: new Set(grobidCtx.map((c) => c.key)).size,
      parseSeconds: secs(t),
    };
    for (const [i, r] of grobid.entries()) {
      const hit = libraryTarget({ doi: r.doi, title: r.title, text: r.raw });
      if (hit && hit.id !== s.id) {
        edges.G.push({ from: s.id, to: hit.id, by: hit.by, ref: r.key });
        if (i < CAP) edges.G25.push({ from: s.id, to: hit.id, by: hit.by, ref: r.key });
      }
    }
  }
  let xml;
  let xmlCtx = [];
  if (s.xmlBlob) {
    const text = readText(s.xmlBlob);
    const t = performance.now();
    xml = s.xmlKind === "jats" ? parseJatsRefs(text) : parseElsevierRefs(text);
    xmlCtx = s.xmlKind === "jats" ? parseJatsContexts(text) : parseElsevierContexts(text);
    paper.xmlGold = {
      kind: s.xmlKind,
      refs: xml.length,
      withDoi: xml.filter((r) => r.doi).length,
      withTitle: xml.filter((r) => r.title).length,
      contexts: xmlCtx.filter((c) => xml.some((r) => r.key === c.key)).length,
      refsCited: new Set(xmlCtx.map((c) => c.key)).size,
      parseSeconds: secs(t),
    };
    for (const r of xml) {
      const hit = libraryTarget({ doi: r.doi, title: r.title, text: r.raw });
      if (hit && hit.id !== s.id) edges.X.push({ from: s.id, to: hit.id, by: hit.by, ref: r.key });
    }
    if (grobid) {
      const m = matchEntries(xml.map((r) => r.raw), grobid);
      paper.xmlVsGrobid = {
        xmlRefs: xml.length,
        grobidRefs: grobid.length,
        grobidMatchedByXml: m.size,
        doiXml: xml.filter((r) => r.doi).length,
        doiBoth: [...m].filter(([i, v]) => xml[i].doi && grobid.find((g) => g.key === v.key)?.doi).length,
        doiSame: [...m].filter(([i, v]) => xml[i].doi && xml[i].doi === grobid.find((g) => g.key === v.key)?.doi).length,
      };
    }
  }
  paper.goldSeconds = secs(t0);
  if (!hasPdf) {
    papers.push(paper);
    continue;
  }

  // ----- Node path, per engine
  paper.engines = {};
  for (const engine of ENGINES) {
    const j = JSON.parse(readFileSync(join(CACHE, engine, `${s.id}.json`), "utf8"));
    const e = { engineSeconds: +j.seconds.toFixed(3) };
    let t = performance.now();
    const sec = locateSection(j.blocks);
    const split = splitEntries(sec.blocks);
    e.sectionSeconds = secs(t);
    e.section = sec.how;
    e.style = split.style;
    e.entries = split.entries.length;
    const texts = split.entries.map((x) => x.text);
    e.doiInText = texts.filter((x) => findDois(x).length > 0).length;
    // (1) against GROBID
    t = performance.now();
    const mG = grobid ? matchEntries(texts, grobid) : new Map();
    e.matchSeconds = secs(t);
    if (grobid) {
      const strong = [...mG.values()].filter((v) => v.how !== "author-year").length;
      e.vsGrobid = {
        grobidRefs: grobid.length,
        entriesMinusGrobid: split.entries.length - grobid.length,
        matched: mG.size,
        matchedDoiTitle: strong,
        shareDoiTitle: pct(strong, grobid.length),
        shareAny: pct(mG.size, grobid.length),
        doiRefsMatched: [...mG].filter(([, v]) => v.how === "doi").length,
      };
    }
    if (xml) {
      const mX = matchEntries(texts, xml);
      e.vsXml = { xmlRefs: xml.length, matched: mX.size, share: pct(mX.size, xml.length) };
    }
    // (4) contexts
    t = performance.now();
    const nc = nodeContexts(sec.body, split.entries, split.style);
    e.contextSeconds = secs(t);
    e.contexts = {
      markers: nc.markers,
      contexts: nc.contexts.length,
      unlinked: nc.unlinked,
      ambiguous: nc.ambiguous,
      superscriptSuspect: nc.superscriptSuspect,
    };
    if (grobid) e.contexts.vsGrobid = compareContexts(grobid, grobidCtx, split.entries, mG, nc.contexts);
    if (xml) e.contexts.vsXml = compareContexts(xml, xmlCtx, split.entries, matchEntries(texts, xml), nc.contexts);
    // local matching against the library's own titles/DOIs: no network, no parser
    if (engine === PRIMARY) {
      for (const [i, text] of texts.entries()) {
        const hit = libraryTarget({ doi: findDois(text)[0], text });
        if (hit && hit.id !== s.id) edges.Nlocal.push({ from: s.id, to: hit.id, by: hit.by, entry: i });
      }
      paper._entries = split.entries;
      paper._mG = mG;
    }
    paper.engines[engine] = e;
  }

  // ----- (2) Crossref on the first CAP entries of the primary engine
  const entries = paper._entries;
  const mG = paper._mG;
  const lookups = [];
  const tc = performance.now();
  for (const [i, e] of entries.slice(0, CAP).entries()) {
    const q = entryQuery(e.text);
    const got = OFFLINE ? await offlineCache.lookup(q) : await resolver.lookup(q);
    const verdict = got.item ? judge(q, got.item) : { accepted: false, window: false, whole: false, reason: got.failed ?? "no result" };
    const g = mG.get(i);
    const goldRef = g && grobid ? grobid.find((r) => r.key === g.key) : undefined;
    lookups.push({
      i,
      entry: q.slice(0, 160),
      cached: got.cached,
      at: got.at ?? null,
      failed: got.failed ?? null,
      ...verdict,
      textDoi: findDois(q)[0] ?? null,
      goldKey: g?.key ?? null,
      goldDoi: goldRef?.doi ?? null,
    });
    if (verdict.accepted) {
      const hit = libraryTarget({ doi: verdict.doi, title: verdict.title });
      if (hit && hit.id !== s.id) edges.N.push({ from: s.id, to: hit.id, by: hit.by, entry: i });
    }
    const plusDoi = findDois(q)[0] ?? (verdict.accepted ? verdict.doi : undefined);
    if (plusDoi) {
      const hit = libraryTarget({ doi: plusDoi, title: verdict.accepted ? verdict.title : undefined });
      if (hit && hit.id !== s.id) edges.Nplus.push({ from: s.id, to: hit.id, by: hit.by, entry: i });
    }
  }
  // live: wall time of the loop; replayed from the cache: sum of the gaps between the stored timestamps, a gap over
  // 30 s counting as a pause between two runs (the splitter was adjusted once and 30 entries were looked up again)
  const stamps = lookups.map((l) => Date.parse(l.at)).filter(Number.isFinite).sort((a, b) => a - b);
  const replayed = stamps.reduce((t, x, i) => (i === 0 ? 1 : t + Math.min((x - stamps[i - 1]) / 1000, 30)), 0);
  const crossSeconds = lookups.every((l) => l.cached) && stamps.length > 1 ? +replayed.toFixed(1) : secs(tc);
  timing.crossrefSeconds += crossSeconds;
  const acc = lookups.filter((l) => l.accepted);
  // agreement with GROBID's DOI, end to end over GROBID refs at positions < CAP that have a DOI
  const goldDoiRefs = grobid ? grobid.filter((r) => r.doi && r.position < CAP) : [];
  const viaEntry = (r) => {
    const i = [...mG].find(([, v]) => v.key === r.key)?.[0];
    return i === undefined ? undefined : lookups.find((l) => l.i === i);
  };
  const outcome = (r, plus) => {
    const l = viaEntry(r);
    if (!l) return "entry-not-found";
    const doi = l.accepted ? l.doi : plus ? l.textDoi : undefined;
    const textDoi = plus ? l.textDoi : undefined;
    const got = textDoi ?? doi;
    if (!got) return "unresolved";
    return got === r.doi ? "agree" : "differ";
  };
  const tally = (plus, refs = goldDoiRefs) => {
    const o = { agree: 0, differ: 0, unresolved: 0, "entry-not-found": 0 };
    for (const r of refs) o[outcome(r, plus)]++;
    return o;
  };
  // GROBID sometimes attaches the citing paper's own DOI (read from a page footer) to a reference: audit those out
  const auditedRefs = goldDoiRefs.filter((r) => r.doi !== s.doi);
  const classify = (l) =>
    l.goldDoi === s.doi
      ? "GROBID DOI is the citing paper's own DOI"
      : /\/v\d+\/(review|response)\d*$/.test(l.doi)
        ? "Crossref returned a peer-review record"
        : l.textDoi && l.textDoi === l.goldDoi
          ? "DOI printed in the entry equals GROBID's (Crossref hit is another work or version)"
          : l.textDoi && l.textDoi === l.doi
            ? "DOI printed in the entry equals Crossref's (GROBID DOI differs)"
            : "other";
  paper.crossref = {
    cap: CAP,
    looked: lookups.length,
    notLookedUp: lookups.filter((l) => l.failed || l.reason === "no result").length,
    fromCache: lookups.filter((l) => l.cached).length,
    seconds: crossSeconds,
    resolved: acc.length,
    resolvedWhole: lookups.filter((l) => l.whole).length,
    doiInText: lookups.filter((l) => l.textDoi).length,
    textDoiEqualsCrossref: acc.filter((l) => l.textDoi && l.textDoi === l.doi).length,
    textDoiAndAccepted: acc.filter((l) => l.textDoi).length,
    goldDoiRefs: goldDoiRefs.length,
    crossrefOnly: tally(false),
    crossrefPlusText: tally(true),
    goldOwnDoi: goldDoiRefs.length - auditedRefs.length,
    auditedRefs: auditedRefs.length,
    crossrefOnlyAudited: tally(false, auditedRefs),
    crossrefPlusTextAudited: tally(true, auditedRefs),
    differClasses: lookups.filter((l) => l.accepted && l.goldDoi && l.doi !== l.goldDoi).map((l) => classify(l)),
    // conditional on the entry having been matched to a GROBID ref that has a DOI
    pairs: lookups.filter((l) => l.accepted && l.goldDoi).length,
    pairsAgree: lookups.filter((l) => l.accepted && l.goldDoi && l.doi === l.goldDoi).length,
    falseExamples: lookups
      .filter((l) => l.accepted && l.goldDoi && l.doi !== l.goldDoi)
      .slice(0, 5)
      .map((l) => ({ entry: l.entry, crossrefDoi: l.doi, crossrefTitle: l.title, grobidDoi: l.goldDoi, score: l.windowScore })),
    rejectedExamples: lookups
      .filter((l) => !l.accepted && l.title)
      .slice(0, 3)
      .map((l) => ({ entry: l.entry, crossrefTitle: l.title, score: l.windowScore, yearOk: l.yearOk })),
  };
  paper.crossrefLookups = lookups;
  delete paper._entries;
  delete paper._mG;
  paper.totalSeconds = secs(t0);
  papers.push(paper);
  log(`${s.id}: entries ${entries.length}, cap ${lookups.length}, resolved ${acc.length}`);
}

// ----- (3) edges
const idsWithPdfOrXml = papers.map((p) => p.id);
const uniqueEdges = (list) => {
  const seen = new Map();
  for (const e of list) seen.set(`${e.from}>${e.to}`, e);
  return [...seen.values()];
};
const sets = Object.fromEntries(Object.entries(edges).map(([k, v]) => [k, uniqueEdges(v)]));
const key = (e) => `${e.from}>${e.to}`;
const K = Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, new Set(v.map(key))]));
const inter = (a, b) => [...K[a]].filter((x) => K[b].has(x));
const union = (...names) => new Set(names.flatMap((n) => [...K[n]]));
// restrict the comparison of routes to citing papers the routes share
const citingTei = new Set(papers.filter((p) => p.hasTei).map((p) => p.id));
const citingPdf = new Set(papers.filter((p) => p.hasPdf).map((p) => p.id));
const restrict = (name, citing) => [...K[name]].filter((x) => citing.has(x.split(">")[0]));
const cited = (set) => new Set([...set].map((x) => x.split(">")[1]));
const overlap = {
  routes: Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, { edges: v.length, citedSources: cited(K[k]).size, citing: new Set(v.map((e) => e.from)).size }])),
  // like-for-like on the 23 papers that have both a TEI and a PDF: G, G25, N, Nplus, Nlocal
  onPapersWithTeiAndPdf: Object.fromEntries(
    ["G", "G25", "N", "Nplus", "Nlocal"].map((n) => {
      const both = new Set([...citingTei].filter((x) => citingPdf.has(x)));
      const r = restrict(n, both);
      return [n, { edges: r.length, citedSources: cited(r).size }];
    }),
  ),
  GandN: inter("G", "N").length,
  G25andN: inter("G25", "N").length,
  G25andNplus: inter("G25", "Nplus").length,
  GandNlocal: inter("G", "Nlocal").length,
  GorNlocal: union("G", "Nlocal").size,
  GorNlocalOrX: union("G", "Nlocal", "X").size,
  allRoutesUnion: union("G", "N", "Nlocal", "X", "Nplus").size,
  allRoutesUnionCited: cited(union("G", "N", "Nlocal", "X", "Nplus")).size,
  onlyG: [...K.G].filter((x) => !K.Nlocal.has(x) && !K.N.has(x)).length,
  onlyNlocal: [...K.Nlocal].filter((x) => !K.G.has(x)).length,
};
for (const p of papers) {
  const inLib = (name) => sets[name].filter((e) => e.from === p.id).length;
  p.libraryEdges = {
    G: p.hasTei ? inLib("G") : null,
    Nlocal: p.hasPdf ? inLib("Nlocal") : null,
    N: p.hasPdf ? inLib("N") : null,
    X: p.xml ? inLib("X") : null,
  };
  p.outsideLibrary = {
    grobid: p.grobid ? p.grobid.refs - inLib("G") : null,
    xml: p.xmlGold ? p.xmlGold.refs - inLib("X") : null,
    node: p.hasPdf ? p.engines[PRIMARY].entries - inLib("Nlocal") : null,
  };
}

writeFileSync(
  join(here, "report.json"),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      library: LIBRARY,
      sources: lib.length,
      cap: CAP,
      primaryEngine: PRIMARY,
      engines: ENGINES,
      offline: OFFLINE,
      crossref: OFFLINE
        ? { ...liveStats, replayedFromCache: true, cacheHits: offlineCache.stats.cacheHits }
        : { requests: resolver.stats.requests, cacheHits: resolver.stats.cacheHits, failures: resolver.stats.failures, seconds: +timing.crossrefSeconds.toFixed(1) },
      papers,
      edges: sets,
      overlap,
    },
    null,
    2,
  ),
);
if (!OFFLINE) {
  mkdirSync(join(here, "cache"), { recursive: true });
  writeFileSync(STATS_FILE, JSON.stringify({ requests: resolver.stats.requests, cacheHits: resolver.stats.cacheHits, failures: resolver.stats.failures, seconds: +timing.crossrefSeconds.toFixed(1), at: new Date().toISOString() }));
}
log(`wrote report.json (${papers.length} papers)`);
