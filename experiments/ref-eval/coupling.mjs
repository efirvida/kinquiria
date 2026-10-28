// Bibliographic coupling of the papers of a library: two papers are coupled when they cite the same outside works.
// Reads only caches (GROBID TEI / JATS / Elsevier blobs of the library copy, pdf-eval text blocks, cached Crossref
// answers, report.json of the earlier spike). No network call.
//   node coupling.mjs [--library /tmp/rag-ws/test] [--cap 25]   ->  coupling.json, coupling-report.md
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { entryQuery, judge, makeResolver } from "./crossref.mjs";
import {
  findDois, loadLibrary, normDoi, parseElsevierRefs, parseJatsRefs, parseTeiRefs, readText, stripTags, words,
} from "./refs.mjs";
import { locateSection, splitEntries } from "./split.mjs";

// ---------- pure pieces (tested) ----------

// A "title" that is page boilerplate (publisher disclaimer) is not a work; short ones are journal names ("J. Phys. Conf. Ser").
export const JUNK_TITLE = /statements,? opinions and data contained|^\s*(?:references|bibliography)\s*$/i;
export const MIN_TITLE_WORDS = 5;

/** Tokens that identify a cited work. Strong: DOI, title of >= 5 words that is not boilerplate. Weak: first-author surname + year, only when no strong one. */
export function workTokens({ doi, title, surname, year }) {
  const out = [];
  const d = normDoi(doi);
  const peerReview = d && /\/v\d+\/(review|response)\d*$/.test(d); // Crossref peer-review records are not the work
  if (d && !peerReview) out.push(`doi:${d}`);
  const tw = title && !JUNK_TITLE.test(title) ? words(title) : [];
  if (tw.length >= MIN_TITLE_WORDS) out.push(`t:${tw.join(" ")}`);
  if (out.length === 0 && surname && year) out.push(`ay:${words(surname).join(" ")}|${year}`);
  return out;
}

export const isWeak = (tokens) => tokens.length > 0 && tokens.every((t) => t.startsWith("ay:"));

/** Union-find over tokens: tokens of one reference name the same work. */
export function makeClusters() {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(x) !== r) {
      const n = parent.get(x);
      parent.set(x, r);
      x = n;
    }
    return r;
  };
  return {
    add(tokens) {
      for (const t of tokens) find(t);
      for (let i = 1; i < tokens.length; i++) {
        const a = find(tokens[0]);
        const b = find(tokens[i]);
        if (a !== b) parent.set(b, a);
      }
    },
    find,
  };
}

/** paper -> Set(cluster) from per-paper lists of cluster ids, to shared counts per unordered pair. */
export function pairShared(sets) {
  const ids = Object.keys(sets).sort();
  const byWork = new Map();
  for (const p of ids) for (const w of sets[p]) byWork.set(w, [...(byWork.get(w) ?? []), p]);
  const pairs = new Map();
  for (const [w, ps] of byWork)
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        const k = `${ps[i]}|${ps[j]}`;
        if (!pairs.has(k)) pairs.set(k, []);
        pairs.get(k).push(w);
      }
  return pairs; // "A|B" (A<B) -> shared work ids
}

export const cosine = (shared, na, nb) => (na && nb ? shared / Math.sqrt(na * nb) : 0);
export const overMin = (shared, na, nb) => (na && nb ? shared / Math.min(na, nb) : 0);

export function components(nodes, edges) {
  const parent = new Map(nodes.map((n) => [n, n]));
  const find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
  for (const [a, b] of edges) parent.set(find(a), find(b));
  const groups = new Map();
  for (const n of nodes) groups.set(find(n), [...(groups.get(find(n)) ?? []), n]);
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

/** P(score of a positive > score of a negative), ties half. */
export function auc(pos, neg) {
  if (!pos.length || !neg.length) return null;
  let s = 0;
  for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
  return s / (pos.length * neg.length);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One-sided permutation p for AUC(pos labels) under shuffled labels. */
export function aucPermutationP(scores, labels, trials, rand) {
  const obs = auc(scores.filter((_, i) => labels[i]), scores.filter((_, i) => !labels[i]));
  if (obs === null) return { auc: null, p: null };
  const lab = [...labels];
  let ge = 0;
  for (let t = 0; t < trials; t++) {
    for (let i = lab.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [lab[i], lab[j]] = [lab[j], lab[i]];
    }
    const a = auc(scores.filter((_, i) => lab[i]), scores.filter((_, i) => !lab[i]));
    if (a >= obs) ge++;
  }
  return { auc: obs, p: (ge + 1) / (trials + 1) };
}

const STOP = new Set(
  "a an and are as at be by for from has have in into is it its of on or that the their this to was were which with we our using use based can also than these those not but via between within over under".split(" "),
);
export const topicTokens = (text) => words(text).filter((w) => w.length > 2 && !STOP.has(w));

/** TF-IDF cosine similarity between documents (arrays of tokens). Returns a function (i,j) -> similarity. */
export function tfidfSimilarity(docs) {
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const vecs = docs.map((d) => {
    const tf = new Map();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    const v = new Map();
    for (const [t, c] of tf) v.set(t, (1 + Math.log(c)) * Math.log(1 + docs.length / df.get(t)));
    const norm = Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0));
    for (const [t, x] of v) v.set(t, norm ? x / norm : 0);
    return v;
  });
  return (i, j) => {
    let s = 0;
    for (const [t, x] of vecs[i]) s += x * (vecs[j].get(t) ?? 0);
    return s;
  };
}

export const jac = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return A.size + B.size - i === 0 ? 0 : i / (A.size + B.size - i);
};

const ABSTRACT = /<(?:ce:)?abstract\b[\s\S]*?<\/(?:ce:)?abstract>/;
export const abstractOf = (xml) => {
  const m = ABSTRACT.exec(xml);
  return m ? stripTags(m[0]) : "";
};

// ---------- main ----------

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? dflt : process.argv[i + 1];
};
const pct = (a, b) => (b ? +((100 * a) / b).toFixed(1) : null);
const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };

async function collect(LIBRARY, CAP) {
  const PDFJS = join(here, "..", "pdf-eval", "cache", "pdfjs");
  const lib = loadLibrary(LIBRARY);
  const offline = makeResolver({
    cacheDir: join(here, "cache", "crossref"), minGapMs: 0, retries: 0, fetchImpl: async () => ({ status: 599 }),
  });
  const records = []; // { paper, route, tokens, label }
  const stat = () => ({ refs: 0, strong: 0, weak: 0, none: 0, selfDropped: 0, withDoi: 0, reasons: {} });
  const routeStats = { G: stat(), N: stat() };
  routeStats.N.looked = 0;
  routeStats.N.lookedStrong = 0;
  routeStats.N.notInCache = 0;
  const papersWith = { G: new Set(), N: new Set() };
  const text = {}; // paper -> title + abstract

  const isOwn = (s, tokens) => {
    const ownTitle = words(s.title).join(" ");
    return tokens.some((t) => (s.doi && t === `doi:${s.doi}`) || t === `t:${ownTitle}`);
  };
  const take = (st, s, route, tokens, label, why) => {
    if (tokens.length && isOwn(s, tokens)) { st.selfDropped++; return; }
    if (tokens.length === 0) { st.none++; bump(st.reasons, why); return; }
    st[isWeak(tokens) ? "weak" : "strong"]++;
    records.push({ paper: s.id, route, tokens, label });
  };

  for (const s of lib) {
    const gRefs = [];
    let abstract = "";
    if (s.teiBlob) {
      const tei = readText(s.teiBlob);
      gRefs.push(...parseTeiRefs(tei));
      abstract = abstractOf(tei);
    }
    if (s.xmlBlob) {
      const x = readText(s.xmlBlob);
      gRefs.push(...(s.xmlKind === "jats" ? parseJatsRefs(x) : parseElsevierRefs(x)));
      abstract = abstract || abstractOf(x);
    }
    text[s.id] = `${s.title} ${abstract}`;
    for (const r of gRefs) {
      const st = routeStats.G;
      st.refs++;
      papersWith.G.add(s.id);
      if (r.doi) st.withDoi++;
      const tokens = workTokens({ doi: r.doi, title: r.title, surname: r.surnames?.[0], year: r.year });
      take(st, s, "G", tokens, r.title ?? r.raw.slice(0, 100),
        !r.doi && !r.title ? "no DOI and no title" : "no DOI; title absent or under 5 words; no author+year");
    }

    const cache = join(PDFJS, `${s.id}.json`);
    if (!s.pdfBlob || !existsSync(cache)) continue;
    const entries = splitEntries(locateSection(JSON.parse(readFileSync(cache, "utf8")).blocks).blocks).entries;
    for (const [i, e] of entries.entries()) {
      const st = routeStats.N;
      st.refs++;
      papersWith.N.add(s.id);
      const q = entryQuery(e.text);
      const textDoi = findDois(q)[0];
      if (textDoi) st.withDoi++;
      let tokens = [];
      let why = i >= CAP ? `beyond the first ${CAP} entries and no DOI printed in the entry` : "";
      if (textDoi) tokens = workTokens({ doi: textDoi });
      else if (i < CAP) {
        st.looked++;
        const got = await offline.lookup(q);
        if (got.failed) { st.notInCache++; why = "Crossref answer missing from the cache"; }
        else if (!got.item) why = "Crossref returned nothing";
        else {
          const v = judge(q, got.item);
          if (v.accepted) {
            const a = got.item.author?.[0]?.family;
            tokens = workTokens({ doi: v.doi, title: v.title, surname: a, year: v.year });
            st.lookedStrong++;
          } else why = "Crossref hit rejected by the title/year rule (no title in the entry, or another work)";
        }
      }
      take(st, s, "N", tokens, q.slice(0, 100), why);
    }
  }
  return { lib, records, routeStats, papersWith, text };
}

function analyse({ lib, records, text }, extra) {
  const clusters = makeClusters();
  for (const r of records) clusters.add(r.tokens);
  const label = new Map(); // cluster -> best label
  for (const r of records) {
    const c = clusters.find(r.tokens[0]);
    if (!label.has(c) || (r.tokens.some((t) => t.startsWith("t:")) && !label.get(c).title))
      label.set(c, { text: r.label, title: r.tokens.some((t) => t.startsWith("t:")) });
  }
  const weakOnly = (c) => !records.some((r) => clusters.find(r.tokens[0]) === c && !isWeak(r.tokens));
  const build = (filter) => {
    const sets = {};
    for (const s of lib) sets[s.id] = new Set();
    for (const r of records) if (filter(r)) sets[r.paper].add(clusters.find(r.tokens[0]));
    return Object.fromEntries(Object.entries(sets).filter(([, v]) => v.size > 0));
  };
  const strong = (r) => !isWeak(r.tokens);
  const sets = {
    G: build((r) => r.route === "G" && strong(r)),
    N: build((r) => r.route === "N" && strong(r)),
    U: build(strong),
    Uweak: build(() => true),
  };
  const pairs = Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, pairShared(v)]));
  return { clusters, label, weakOnly, sets, pairs };
}

export async function main() {
  const LIBRARY = arg("library", "/tmp/rag-ws/test");
  const CAP = Number(arg("cap", "25"));
  const data = await collect(LIBRARY, CAP);
  const { lib, routeStats, papersWith, text } = data;
  const { label, sets, pairs } = analyse(data);
  const titleOf = Object.fromEntries(lib.map((s) => [s.id, s.title]));
  const refPapers = Object.keys(sets.U).sort(); // papers with at least one usable key
  const listPapers = new Set([...papersWith.G, ...papersWith.N]);
  const P = [...listPapers].sort(); // papers that have any reference list (denominator)
  const size = (route, p) => sets[route][p]?.size ?? 0;

  // ----- pair statistics
  const stats = (route) => {
    const m = pairs[route];
    const counts = [...m.values()].map((v) => v.length);
    const at = (k) => counts.filter((c) => c >= k).length;
    const partners = (k) => new Set([...m].filter(([, v]) => v.length >= k).flatMap(([key]) => key.split("|")));
    const comp = (k) => {
      const edges = [...m].filter(([, v]) => v.length >= k).map(([key]) => key.split("|"));
      const cs = components(P, edges);
      return { k, components: cs.filter((c) => c.length > 1).length, largest: cs[0].length, isolated: cs.filter((c) => c.length === 1).length, sizes: cs.filter((c) => c.length > 1).map((c) => c.length) };
    };
    const dist = {};
    for (const c of counts) bump(dist, Math.min(c, 10));
    return {
      pairsTotal: (P.length * (P.length - 1)) / 2,
      pairs: Object.fromEntries([1, 2, 3, 5].map((k) => [`ge${k}`, at(k)])),
      papersWithPartner: Object.fromEntries([1, 2, 3, 5].map((k) => [`ge${k}`, partners(k).size])),
      distribution: dist,
      components: [1, 2, 3].map(comp),
    };
  };
  const S = { G: stats("G"), N: stats("N"), U: stats("U"), Uweak: stats("Uweak") };

  // ----- strongest pairs
  const describe = (key, route) => {
    const [a, b] = key.split("|");
    const shared = pairs[route].get(key) ?? [];
    return {
      a, b, titleA: titleOf[a], titleB: titleOf[b], shared: shared.length,
      listA: size(route, a), listB: size(route, b),
      cosine: +cosine(shared.length, size(route, a), size(route, b)).toFixed(3),
      overMin: +overMin(shared.length, size(route, a), size(route, b)).toFixed(3),
      sharedWorks: shared.slice(0, 5).map((w) => label.get(w)?.text ?? w),
    };
  };
  const allU = [...pairs.U.keys()];
  const strongest = allU.map((k) => describe(k, "U")).sort((x, y) => y.shared - x.shared || y.cosine - x.cosine).slice(0, 15);
  const strongestCos = allU.map((k) => describe(k, "U")).filter((d) => d.shared >= 2)
    .sort((x, y) => y.cosine - x.cosine || y.shared - x.shared).slice(0, 15);

  // ----- overlap of routes (pairs found, papers that have both routes)
  const both = P.filter((p) => papersWith.G.has(p) && papersWith.N.has(p));
  const bothSet = new Set(both);
  const pairsOn = (route, k) => new Set([...pairs[route]].filter(([key, v]) => v.length >= k && key.split("|").every((p) => bothSet.has(p))).map(([key]) => key));
  const jaccardSets = (A, B) => { let i = 0; for (const x of A) if (B.has(x)) i++; return A.size + B.size - i ? +(i / (A.size + B.size - i)).toFixed(3) : null; };
  const overlap = {
    papersWithBothRoutes: both.length,
    ...Object.fromEntries([1, 2, 3].map((k) => {
      const g = pairsOn("G", k), n = pairsOn("N", k);
      return [`ge${k}`, { G: g.size, N: n.size, both: [...g].filter((x) => n.has(x)).length, jaccard: jaccardSets(g, n) }];
    })),
  };
  // per-pair shared works (G vs N) on pairs found by at least one route
  {
    const keys = new Set([...pairsOn("G", 1), ...pairsOn("N", 1)]);
    let sum = 0, n = 0;
    for (const k of keys) {
      const g = new Set(pairs.G.get(k) ?? []), nn = new Set(pairs.N.get(k) ?? []);
      sum += jaccardSets(g, nn) ?? 0; n++;
    }
    overlap.meanSharedWorksJaccard = n ? +(sum / n).toFixed(3) : null;
    overlap.pairsInEither = n;
  }

  // ----- direct edges (earlier spike) and topical baseline
  const rep = JSON.parse(readFileSync(join(here, "report.json"), "utf8"));
  const direct = new Set();
  for (const list of Object.values(rep.edges)) for (const e of list) direct.add([e.from, e.to].sort().join("|"));
  const coupledGe = (k) => allU.filter((x) => pairs.U.get(x).length >= k);
  const noDirect = Object.fromEntries([1, 2, 3].map((k) => {
    const c = coupledGe(k);
    return [`ge${k}`, { coupled: c.length, withoutDirect: c.filter((x) => !direct.has(x)).length }];
  }));
  const directInfo = {
    pairs: [...direct].sort(),
    coupledAlso: [...direct].filter((x) => pairs.U.has(x)).map((x) => ({ pair: x, shared: pairs.U.get(x).length })),
  };

  const rand = mulberry32(20261028);
  const kw = keywordsByPaper(lib, join(LIBRARY, "library"));
  const idx = new Map(P.map((p, i) => [p, i]));
  const sim = tfidfSimilarity(P.map((p) => topicTokens(text[p] ?? "")));
  const allPairs = [];
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) allPairs.push(`${P[i]}|${P[j]}`);
  const textScore = (k) => { const [a, b] = k.split("|"); return sim(idx.get(a), idx.get(b)); };
  const kwPairs = allPairs.filter((k) => k.split("|").every((p) => (kw[p]?.length ?? 0) > 0));
  const kwScore = (k) => { const [a, b] = k.split("|"); return jac(kw[a], kw[b]); };
  const baseline = {};
  const topN = new Set(strongest.map((d) => `${d.a}|${d.b}`));
  for (const [name, set] of [["ge1", 1], ["ge2", 2], ["ge3", 3], ["top15", null]]) {
    const coupled = set === null ? topN : new Set(coupledGe(set));
    const row = {};
    for (const [bn, universe, score] of [["text", allPairs, textScore], ["keywords", kwPairs, kwScore]]) {
      const scores = universe.map(score);
      const labels = universe.map((k) => coupled.has(k));
      const nPos = labels.filter(Boolean).length;
      const r = aucPermutationP(scores, labels, 2000, rand);
      const medPos = median(universe.filter((k) => coupled.has(k)).map(score));
      const medNeg = median(universe.filter((k) => !coupled.has(k)).map(score));
      row[bn] = { pairs: universe.length, coupledPairs: nPos, auc: r.auc === null ? null : +r.auc.toFixed(3), p: r.p, medianCoupled: +(medPos ?? 0).toFixed(3), medianOthers: +(medNeg ?? 0).toFixed(3) };
    }
    baseline[name] = row;
  }
  const kwCoverage = P.filter((p) => (kw[p]?.length ?? 0) > 0).length;

  // ----- chance reference: the same works keep their number of citing papers and the papers keep their number of
  // multiply-cited works, but who cites what is shuffled (configuration model). Works cited once stay private.
  const freq = new Map();
  for (const set of Object.values(sets.U)) for (const w of set) freq.set(w, (freq.get(w) ?? 0) + 1);
  const multi = [...freq].filter(([, c]) => c >= 2);
  const stubs = [];
  for (const [p, set] of Object.entries(sets.U)) for (const w of set) if (freq.get(w) >= 2) stubs.push(p);
  const TR = 1000;
  const acc = { ge1: 0, ge2: 0, ge3: 0, partner2: 0 };
  for (let t = 0; t < TR; t++) {
    const bag = [...stubs];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    const ns = {};
    let at = 0;
    for (const [w, c] of multi) {
      const got = new Set();
      for (let k = 0; k < c; k++) {
        let q = at + k;
        let guard = 0;
        while (got.has(bag[q]) && guard++ < bag.length) q = at + k + Math.floor(rand() * (bag.length - at - k));
        [bag[at + k], bag[q]] = [bag[q], bag[at + k]];
        got.add(bag[at + k]);
      }
      at += c;
      for (const p of got) (ns[p] ??= new Set()).add(w);
    }
    const m = pairShared(ns);
    const cs = [...m.values()].map((v) => v.length);
    acc.ge1 += cs.filter((c) => c >= 1).length; acc.ge2 += cs.filter((c) => c >= 2).length; acc.ge3 += cs.filter((c) => c >= 3).length;
    acc.partner2 += new Set([...m].filter(([, v]) => v.length >= 2).flatMap(([k]) => k.split("|"))).size;
  }
  const chance = Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, +(v / TR).toFixed(1)]));

  // ----- hubs: works cited by many papers carry most of the coupling
  const HUB = Math.ceil(0.2 * P.length);
  const hubs = [...freq].filter(([, c]) => c >= HUB).sort((a, b) => b[1] - a[1]);
  const noHub = {};
  for (const [p, set] of Object.entries(sets.U)) noHub[p] = new Set([...set].filter((w) => freq.get(w) < HUB));
  const mNoHub = pairShared(noHub);
  const cnt = (k) => [...mNoHub.values()].filter((v) => v.length >= k).length;
  const partnersNoHub = (k) => new Set([...mNoHub].filter(([, v]) => v.length >= k).flatMap(([key]) => key.split("|"))).size;
  const hubInfo = {
    threshold: HUB,
    hubs: hubs.map(([w, c]) => ({ citedBy: c, work: label.get(w)?.text ?? w })),
    topCited: [...freq].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([w, c]) => ({ citedBy: c, work: label.get(w)?.text ?? w })),
    withoutHubs: { pairsGe1: cnt(1), pairsGe2: cnt(2), pairsGe3: cnt(3), papersWithPartnerGe1: partnersNoHub(1), papersWithPartnerGe2: partnersNoHub(2) },
  };

  // ----- printed rules
  const nP = P.length;
  const p2 = S.U.papersWithPartner.ge2;
  const big2 = S.U.components[1].largest;
  const rules = [
    rule("R1 papers with a partner at >=2 shared works", pct(p2, nP), 50, 25, "%", `${p2}/${nP}`),
    rule("R2 largest component at >=2 shared works covers", pct(big2, nP), 50, 25, "% of papers", `${big2}/${nP}`),
    rule("R3 coupled pairs (>=2) with no direct citation", pct(noDirect.ge2.withoutDirect, noDirect.ge2.coupled), 80, 50, "%", `${noDirect.ge2.withoutDirect}/${noDirect.ge2.coupled}`),
    rule("R4 observed pairs (>=2) over chance-null mean", chance.ge2 ? +(S.U.pairs.ge2 / chance.ge2).toFixed(2) : null, 2, 1.2, "x", `${S.U.pairs.ge2} vs ${chance.ge2}`),
    rule("R6 papers with a partner at >=2 once the works cited by >=" + HUB + " papers are removed", pct(hubInfo.withoutHubs.papersWithPartnerGe2, nP), 50, 25, "%", `${hubInfo.withoutHubs.papersWithPartnerGe2}/${nP}`),
    rule("R5 AUC of pairs (>=2) against the text baseline", baseline.ge2.text.auc, 0.65, 0.55, "", `p=${+baseline.ge2.text.p.toFixed(3)}`),
  ];

  const out = {
    generatedAt: new Date().toISOString(), library: LIBRARY, cap: CAP,
    papersWithReferenceList: nP, papersWithUsableKey: refPapers.length,
    routes: { G: { ...routeStats.G, reasons: routeStats.G.reasons, papers: papersWith.G.size }, N: { ...routeStats.N, papers: papersWith.N.size } },
    clusters: { distinctWorksG: new Set(Object.values(sets.G).flatMap((s) => [...s])).size, distinctWorksN: new Set(Object.values(sets.N).flatMap((s) => [...s])).size, distinctWorksUnion: new Set(Object.values(sets.U).flatMap((s) => [...s])).size, citedByTwoOrMorePapers: multi.length },
    pairStats: S, hubInfo, overlap, strongest, strongestByCosine: strongestCos, noDirect, direct: directInfo,
    baseline: { keywordCoverage: `${kwCoverage}/${nP}`, ...baseline }, chance: { trials: TR, mean: chance }, rules,
    pairsGe1: allU.map((k) => ({ pair: k, shared: pairs.U.get(k).length, G: (pairs.G.get(k) ?? []).length, N: (pairs.N.get(k) ?? []).length, works: pairs.U.get(k).map((w) => label.get(w)?.text ?? w) })),
    perPaper: P.map((p) => ({ id: p, title: titleOf[p], G: size("G", p), N: size("N", p), union: size("U", p) })),
  };
  writeFileSync(join(here, "coupling.json"), JSON.stringify(out, null, 2));
  writeFileSync(join(here, "coupling-report.md"), renderReport(out, titleOf));
  process.stderr.write(`wrote coupling.json and coupling-report.md (${nP} papers, ${S.U.pairs.ge1} coupled pairs)\n`);
}

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function rule(name, value, usable, partial, unit, detail) {
  const verdict = value === null ? "n/a" : value >= usable ? "USABLE" : value >= partial ? "PARTIAL" : "NOT SUPPORTED";
  return { name, value, unit, detail, usableAt: usable, partialAt: partial, verdict };
}

function keywordsByPaper(lib, root) {
  const dir = join(root, "keywords");
  if (!existsSync(dir)) return {};
  const lab = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
    const k = JSON.parse(readFileSync(join(dir, f), "utf8"));
    return [k.id, words(k.label).join(" ")];
  }));
  const out = {};
  for (const s of lib) {
    const src = JSON.parse(readFileSync(join(root, "sources", `${s.id}.json`), "utf8"));
    out[s.id] = (src.keywordLabels ?? []).map((id) => lab[id]).filter(Boolean);
  }
  return out;
}

const f = (n) => (n === null || n === undefined ? "n/a" : String(n));
const short = (t, n = 70) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function renderReport(o, titleOf) {
  const { pairStats: S, routes: R, overlap: V, baseline: B } = o;
  const L = [];
  const row = (...c) => L.push(`| ${c.join(" | ")} |`);
  L.push("# Bibliographic coupling of the test library — measurement spike", "");
  L.push(`Generated ${o.generatedAt} from \`${o.library}\`. Disposable; nothing here is product code. No network call was made: GROBID/JATS/Elsevier references, the pdf-eval text blocks, the cached Crossref answers and \`report.json\` only.`, "");
  L.push("## LIMITS (read first)", "");
  L.push(
    `- **One library, one narrow topic.** ${o.papersWithReferenceList} papers about IEA-15MW / offshore wind. Shared citations are high by construction (everybody cites the same reference turbine report, the same wind-load standards). The chance-null below only controls for how often a work is cited, not for topic.`,
    `- **Small denominators.** ${o.papersWithReferenceList} papers = ${((o.papersWithReferenceList * (o.papersWithReferenceList - 1)) / 2)} possible pairs. One paper with a long list moves every percentage (S-0035 has 246 references).`,
    `- **Uneven reference lists.** GROBID lists (23 TEI + 3 XML-only sources) are the main route; the Node route covers 24 PDFs, but only the first ${o.cap} entries of each list were sent to Crossref. Entries after the cap have a key only when a DOI is printed in the entry.`,
    `- **DOI coverage is low** (G: ${pct(R.G.withDoi, R.G.refs)}% of references carry a DOI; N: ${pct(R.N.withDoi, R.N.refs)}% have a DOI printed). The rest is keyed by title of >=5 words (GROBID) or by an accepted Crossref hit (Node). References with neither are invisible to coupling, so every coupling count here is a **lower bound**.`,
    "- **Title keys are exact after normalisation** (lower-case, accents and punctuation removed). Two spellings of one title (subtitle, translation, preprint vs journal title) are not merged unless a DOI links them. Author+year keys (surname + year, only for references with no DOI and no usable title) are weak: they are excluded from every main number and appear only in the sensitivity row \"with weak\".",
    "- **Wrong DOIs make false couplings.** GROBID attaches the citing paper's own DOI to some references (see report.md 2.1). A reference whose DOI (or title) equals the citing paper's own is dropped before counting (counts below). Other wrong DOIs cannot be told apart, and Crossref hits accepted by the title rule can still be another work or version.",
    "- **Merging is global and transitive** (union-find over DOI and title keys): a wrong DOI can chain two unrelated works. A work cited twice in one paper counts once.",
    "- **Topical baseline is thin.** There are no abstracts in the library records; the text baseline is title + abstract taken from the TEI/JATS/Elsevier file (title only when none), TF-IDF cosine. Keyword records exist for only " + B.keywordCoverage + " papers. The comparison is a plausibility check, not a validation: both measures describe the same narrow topic.",
    "- **Direct edges** come from the earlier spike (`report.json`, all routes, taken as undirected pairs); they are as incomplete as that spike was.", "",
  );

  L.push("## 1. Citing a work: how many references got a usable key", "");
  row("route", "references", "strong key (DOI or title)", "weak only (author+year)", "no key", "own DOI/title dropped", "papers");
  row("---", "---", "---", "---", "---", "---", "---");
  for (const [n, name] of [["G", "G: GROBID TEI + XML sources"], ["N", "N: Node entries (+ Crossref, first " + o.cap + ")"]]) {
    const r = R[n];
    row(name, r.refs, `${r.strong} (${pct(r.strong, r.refs)}%)`, `${r.weak} (${pct(r.weak, r.refs)}%)`, `${r.none} (${pct(r.none, r.refs)}%)`, r.selfDropped, r.papers);
  }
  L.push("", "Why the rest got no strong key:", "");
  for (const n of ["G", "N"]) for (const [why, c] of Object.entries(R[n].reasons).sort((a, b) => b[1] - a[1])) L.push(`- ${n}: ${c} — ${why}`);
  L.push("", `Route N detail: ${R.N.looked} entries were looked up in Crossref (cache), ${R.N.lookedStrong} accepted, ${R.N.notInCache} had no cached answer.`, "");
  L.push(`Distinct cited works with a strong key: G ${o.clusters.distinctWorksG}, N ${o.clusters.distinctWorksN}, union (merged) ${o.clusters.distinctWorksUnion}. Works cited by two or more library papers: ${o.clusters.citedByTwoOrMorePapers}.`, "");

  L.push("## 2. Coupling between papers", "");
  row("measure", "G", "N", "union (main)", "union + weak");
  row("---", "---", "---", "---", "---");
  for (const k of [1, 2, 3, 5]) row(`coupled pairs, >=${k} shared`, S.G.pairs[`ge${k}`], S.N.pairs[`ge${k}`], S.U.pairs[`ge${k}`], S.Uweak.pairs[`ge${k}`]);
  for (const k of [1, 2, 3, 5]) row(`papers with a partner at >=${k}`, S.G.papersWithPartner[`ge${k}`], S.N.papersWithPartner[`ge${k}`], `${S.U.papersWithPartner[`ge${k}`]}/${o.papersWithReferenceList}`, S.Uweak.papersWithPartner[`ge${k}`]);
  L.push("", `Possible pairs: ${S.U.pairsTotal}.`, "", "Distribution of shared works per coupled pair (union; 10 means 10 or more):", "");
  L.push("| shared | " + Object.keys(S.U.distribution).sort((a, b) => a - b).join(" | ") + " |", "|" + Object.keys(S.U.distribution).map(() => "---").concat("---").join("|") + "|");
  L.push("| pairs | " + Object.keys(S.U.distribution).sort((a, b) => a - b).map((k) => S.U.distribution[k]).join(" | ") + " |", "");
  L.push("Connected components of the coupling graph (union), over the " + o.papersWithReferenceList + " papers:", "");
  row("threshold", "components (size>1)", "largest", "isolated papers", "sizes");
  row("---", "---", "---", "---", "---");
  for (const c of S.U.components) row(`>=${c.k}`, c.components, c.largest, c.isolated, c.sizes.join(", ") || "-");
  L.push("", "### Strongest 15 pairs by shared works (union)", "");
  row("shared", "lists", "cosine", "A", "B");
  row("---", "---", "---", "---", "---");
  for (const d of o.strongest) row(d.shared, `${d.listA}/${d.listB}`, d.cosine, `${d.a} ${short(d.titleA)}`, `${d.b} ${short(d.titleB)}`);
  L.push("", "### Strongest 15 pairs after normalisation (cosine = shared / sqrt(nA·nB), pairs with >=2 shared only)", "");
  row("cosine", "shared/min", "shared", "lists", "A", "B");
  row("---", "---", "---", "---", "---", "---");
  for (const d of o.strongestByCosine) row(d.cosine, d.overMin, d.shared, `${d.listA}/${d.listB}`, `${d.a} ${short(d.titleA)}`, `${d.b} ${short(d.titleB)}`);
  L.push("", "Examples of works shared by the 5 strongest pairs:", "");
  for (const d of o.strongest.slice(0, 5)) L.push(`- ${d.a}–${d.b} (${d.shared}): ${d.sharedWorks.map((w) => short(w, 60)).join("; ")}`);

  L.push("", "### Overlap of the two routes", "", `Only papers that have both routes count (${V.papersWithBothRoutes}); pairs among them.`, "");
  row("threshold", "pairs by G", "pairs by N", "by both", "Jaccard of the pair sets");
  row("---", "---", "---", "---", "---");
  for (const k of [1, 2, 3]) row(`>=${k}`, V[`ge${k}`].G, V[`ge${k}`].N, V[`ge${k}`].both, f(V[`ge${k}`].jaccard));
  L.push("", `Mean Jaccard of the *shared work sets* G vs N on the ${V.pairsInEither} pairs either route finds: ${f(V.meanSharedWorksJaccard)}. The routes disagree strongly: where G has no DOI and a differently worded title, only N's Crossref DOI joins the same work (e.g. the IEA 15 MW reference report in S-0001's pairs), and G alone reaches the entries beyond the Crossref cap.`, "");

  L.push("## 3. Does coupling mean anything here?", "");
  L.push("**Plausibility check, not validation.** For each set of coupled pairs, the AUC is the chance that a coupled pair has a higher topical similarity than a pair that is not coupled (0.5 = no signal); p is a one-sided label-permutation test (2000 shuffles, fixed seed).", "");
  row("coupled set", "baseline", "universe pairs", "coupled", "AUC", "p", "median similarity coupled / others");
  row("---", "---", "---", "---", "---", "---", "---");
  for (const k of ["ge1", "ge2", "ge3", "top15"]) for (const b of ["text", "keywords"]) {
    const r = B[k][b];
    row(k === "top15" ? "15 strongest" : `>=${k.slice(2)} shared`, b === "text" ? "title+abstract TF-IDF" : "keyword Jaccard", r.pairs, r.coupledPairs, f(r.auc), f(r.p === null ? null : +r.p.toFixed(3)), `${r.medianCoupled} / ${r.medianOthers}`);
  }
  L.push("", `Keyword records exist for ${B.keywordCoverage} papers; the keyword rows cover only pairs where both papers have some.`, "");
  L.push("**Chance reference** (who cites each multiply-cited work shuffled at random, keeping how many papers cite each work and how many such works each paper cites; " + o.chance.trials + " trials; it does not control for topic), mean counts vs observed:", "");
  row("pairs with", "observed", "chance mean");
  row("---", "---", "---");
  for (const k of [1, 2, 3]) row(`>=${k} shared`, S.U.pairs[`ge${k}`], o.chance.mean[`ge${k}`]);
  row("papers with partner at >=2", S.U.papersWithPartner.ge2, o.chance.mean.partner2);
  L.push("", "**Hub works.** Coupling can be carried by a few works that nearly every paper cites. Most cited works in the library:", "");
  for (const h of o.hubInfo.topCited) L.push(`- cited by ${h.citedBy}: ${short(h.work, 110)}`);
  const w = o.hubInfo.withoutHubs;
  L.push("", `Removing the ${o.hubInfo.hubs.length} work(s) cited by >=${o.hubInfo.threshold} papers (20% of the library): pairs with >=1 / >=2 / >=3 shared = ${w.pairsGe1} / ${w.pairsGe2} / ${w.pairsGe3}; papers with a partner at >=1 / >=2 = ${w.papersWithPartnerGe1} / ${w.papersWithPartnerGe2} of ${o.papersWithReferenceList}.`, "");
  L.push("**Direct citation vs coupling.**", "");
  L.push(`Direct 'A cites B' pairs inside the library (earlier spike, all routes, undirected): ${o.direct.pairs.length}: ${o.direct.pairs.join(", ") || "none"}. Of these, ${o.direct.coupledAlso.length} are also coupled${o.direct.coupledAlso.length ? ` (${o.direct.coupledAlso.map((d) => `${d.pair}: ${d.shared}`).join(", ")})` : ""}.`, "");
  row("coupled at", "pairs", "without a direct citation");
  row("---", "---", "---");
  for (const k of [1, 2, 3]) row(`>=${k}`, o.noDirect[`ge${k}`].coupled, `${o.noDirect[`ge${k}`].withoutDirect} (${pct(o.noDirect[`ge${k}`].withoutDirect, o.noDirect[`ge${k}`].coupled)}%)`);

  L.push("", "## 4. What this means for linking articles (printed rules)", "");
  L.push("USABLE at or above the first threshold, PARTIAL at or above the second, otherwise NOT SUPPORTED. R1–R3 and R5 thresholds were set before the numbers; R4 (chance shuffle) and R6 (hubs removed) were added after a first look at the pair counts, to check whether R1 was an artefact, and their thresholds were chosen then.", "");
  row("rule", "value", "usable at", "partial at", "detail", "verdict");
  row("---", "---", "---", "---", "---", "---");
  for (const r of o.rules) row(r.name, `${f(r.value)}${r.unit ? ` ${r.unit}` : ""}`, r.usableAt, r.partialAt, r.detail, `**${r.verdict}**`);
  const R1 = o.rules[0];
  const R6 = o.rules.find((r) => r.name.startsWith("R6"));
  const v = Object.fromEntries(o.rules.map((r) => [r.name.slice(0, 2), r.verdict]));
  L.push("", `Reading: R1 says coupling is ${R1.verdict === "USABLE" ? "a usable" : R1.verdict === "PARTIAL" ? "a partial" : "not a supported"} link signal in this library. Verdicts of the other rules: R2 ${v.R2}, R3 ${v.R3}, R4 ${v.R4} (R4 compares the observed pair count with a random shuffle of who cites the multiply-cited works), R5 ${v.R5} (topical plausibility), R6 ${R6.verdict} (R1 again, with the hub works removed: how much of the signal is the few works everybody cites).`, "");
  L.push(`The limits above (narrow topic, ${pct(R.G.withDoi, R.G.refs)}% DOI coverage in G, lower-bound counts, ${o.papersWithReferenceList} papers) apply to every verdict; a different library may land elsewhere.`, "");
  return `${L.join("\n")}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
