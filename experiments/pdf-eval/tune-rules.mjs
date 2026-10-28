// node tune-rules.mjs — derives the per-purpose ranking of the fusion rules from MEASURED results, writes
// fusion-rules.tuned.json and fusion-rules.router.json, and prints the rule it applied.
//
// To avoid fitting the answer on the data it is judged on, the 24 papers (sorted source ids, alternating) are split into
// halves A and B; the ranking derived on one half is what the report applies to the other half. A ranking is also
// derived on all papers (in-sample: for the ensemble-tuned / ensemble-router adapters, NOT evidence).
//
// The metrics are the report's own, recomputed here from the caches (report.mjs checks that they agree).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const EPS = 1e-6;
export const MIN_NUMBERED_HEADINGS = 3;

/** The stated rule per purpose: primary metric, then secondary; members tied on both are listed as ties. */
export const RULES = {
  text: { primary: "coverage of the baseline words without the reference list (mean over papers)", secondary: "coverage of all baseline words" },
  regions: { primary: "share of blocks with an inside-page region", secondary: "share of blocks with any region" },
  headings: { primary: `numbered headings in strictly increasing order, summed over the papers where the member has at least ${MIN_NUMBERED_HEADINGS} numbered headings`, secondary: "share of those numbered headings in increasing order" },
  tables: { primary: "table caption-proximity recall (members with table regions only)", secondary: "table count recall = min(detected, expected) / expected" },
  figures: { primary: "figure caption-proximity recall (members with figure regions only)", secondary: "figure count recall = min(detected, expected) / expected" },
};
export const PURPOSES = Object.keys(RULES);

/** A paper counts for the headings metric only when the member has at least `min` numbered headings in it. */
export const countsForHeadings = (numbered, min = MIN_NUMBERED_HEADINGS) => numbered >= min;

/** Alternate by sorted source id: A = 1st, 3rd, ...; B = 2nd, 4th, ... */
export function splitHalves(ids) {
  const sorted = [...ids].sort();
  return { A: sorted.filter((_, i) => i % 2 === 0), B: sorted.filter((_, i) => i % 2 === 1) };
}

/**
 * Rank members by a primary then a secondary metric (higher is better). entries: [{member, primary, secondary}].
 * A null primary means the member does not have the purpose: it is left out (`excluded`). Members equal on the primary
 * (within eps) are ordered by the secondary (null last); members still equal are a tie: kept in input order and listed.
 * Returns { ranking: [member], ties: [[member, ...]], excluded: [member] }.
 */
export function rankMembers(entries, eps = EPS) {
  const excluded = entries.filter((e) => e.primary === null || e.primary === undefined).map((e) => e.member);
  const live = entries.filter((e) => !excluded.includes(e.member));
  const sec = (e) => (e.secondary === null || e.secondary === undefined ? -Infinity : e.secondary);
  const bySecondary = (a, b) => (sec(a) === sec(b) ? 0 : !Number.isFinite(sec(a)) || !Number.isFinite(sec(b)) ? (sec(a) === -Infinity ? 1 : -1) : Math.abs(sec(a) - sec(b)) > eps ? sec(b) - sec(a) : 0);
  const sorted = [...live].sort((a, b) => (Math.abs(a.primary - b.primary) > eps ? b.primary - a.primary : bySecondary(a, b)));
  const ties = [];
  let group = [];
  const same = (a, b) => Math.abs(a.primary - b.primary) <= eps && (sec(a) === sec(b) || Math.abs(sec(a) - sec(b)) <= eps);
  for (const e of sorted) {
    if (group.length && same(group[0], e)) group.push(e);
    else { if (group.length > 1) ties.push(group.map((g) => g.member)); group = [e]; }
  }
  if (group.length > 1) ties.push(group.map((g) => g.member));
  return { ranking: sorted.map((e) => e.member), ties, excluded };
}

// ---------- measuring (same definitions as report.mjs) ----------
const norm = (s) => s.normalize("NFKC").toLowerCase().replace(/­/g, "");
const tokens = (s) => norm(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const words = (s) => tokens(s).filter((w) => w.length >= 4);
const dehyphen = (s) => s.replace(/(\p{L})-[ \t]*\n[ \t]*(\p{Ll})/gu, "$1$2");
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const ratio = (a, b) => (b ? a / b : null);
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function bodyOnly(text) {
  const hits = [...text.matchAll(/^\s*(references|bibliography|literature cited)\s*$/gim)];
  const at = hits.at(-1)?.index;
  return at !== undefined && at > 0.3 * text.length ? text.slice(0, at) : text;
}
const distinct = (text, re) => new Set([...text.matchAll(re)].map((m) => m[1].toUpperCase()));
const TABLE_RE = /^\s*table\s+((?:[A-Z]\.)?\d+)/gim;
const FIGURE_RE = /^\s*fig(?:ure)?s?\.?\s*((?:[A-Z]\.)?\d+)/gim;
const headingNumber = (t) => { const m = /^(\d{1,2}(?:\.\d{1,2})*)\.?\s+\S/.exec(t); return m ? m[1].split(".").map(Number) : null; };
const lexGreater = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] > b[i]; return a.length > b.length; };
function sequence(headings) {
  let prev = null, numbered = 0, valid = 0;
  for (const h of headings) {
    const n = headingNumber(h.text);
    if (!n) continue;
    numbered += 1;
    if (prev === null ? n.length === 1 : lexGreater(n, prev)) { valid += 1; prev = n; }
  }
  return { numbered, valid };
}
const inside = (g, size) => !!size && g.x >= -2 && g.y >= -2 && g.x + g.width <= size.width + 2 && g.y + g.height <= size.height + 2;
const gapY = (a, b) => Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height));
const overlapX = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0;

export function loadCaches(dir = join(here, "cache")) {
  const data = {};
  for (const e of existsSync(dir) ? readdirSync(dir) : []) {
    const files = readdirSync(join(dir, e)).filter((f) => f.endsWith(".json"));
    if (files.length) data[e] = Object.fromEntries(files.map((f) => [f.slice(0, -5), JSON.parse(readFileSync(join(dir, e, f), "utf8"))]));
  }
  return data;
}

function captionNear(data, id, r, kind, lines) {
  const pj = data.pdfjs?.[id];
  const ref = data.poppler?.[id]?.referenceText;
  if (!pj || ref === undefined) return { located: 0, near: 0 };
  const expected = distinct(dehyphen(ref), kind === "table" ? TABLE_RE : FIGURE_RE);
  const lh = median(pj.blocks.filter((b) => b.region && b.region.height < 20).map((b) => b.region.height)) ?? 10;
  const regions = (kind === "table" ? r.tables : r.figures).filter((x) => x.region).map((x) => x.region);
  let located = 0, near = 0;
  for (const n of expected) {
    const re = new RegExp(`^\\s*${kind === "table" ? "table" : "fig(?:ure)?s?\\.?"}\\s*${n.replace(".", "\\.")}\\b`, "i");
    const hits = pj.blocks.filter((b) => b.region && re.test(b.text));
    if (!hits.length) continue;
    located += 1;
    if (hits.some((c) => regions.some((t) => t.page === c.region.page && overlapX(c.region, t) && gapY(c.region, t) <= lines * lh))) near += 1;
  }
  return { located, near };
}

/** All metrics the rules use, for one engine over a list of papers (any engine key of `data`, members or composites). */
export function measure(data, engine, papers, lines = 1.5) {
  const rs = papers.map((id) => [id, data[engine][id]]).filter(([, r]) => r);
  const cover = [], coverAll = [];
  let blocks = 0, insideN = 0, withRegion = 0, hValid = 0, hNumbered = 0, hPapers = 0;
  const tab = { located: 0, near: 0, regions: 0, det: 0, min: 0, exp: 0 }, fig = { located: 0, near: 0, regions: 0, det: 0, min: 0, exp: 0 };
  for (const [id, r] of rs) {
    const ref = data.poppler?.[id]?.referenceText;
    if (ref !== undefined) {
      const full = dehyphen(ref);
      const eng = new Set(words(r.blocks.map((b) => b.text).join("\n")));
      const cov = (set) => ratio([...set].filter((w) => eng.has(w)).length, set.size);
      cover.push(cov(new Set(words(bodyOnly(full))))); coverAll.push(cov(new Set(words(full))));
      tab.exp += distinct(full, TABLE_RE).size; fig.exp += distinct(full, FIGURE_RE).size;
      tab.min += Math.min(r.tables.length, distinct(full, TABLE_RE).size); fig.min += Math.min(r.figures.length, distinct(full, FIGURE_RE).size);
    }
    const sizes = r.pageSizes ?? [];
    for (const b of r.blocks) { blocks += 1; if (b.region) { withRegion += 1; if (inside(b.region, sizes[b.region.page - 1])) insideN += 1; } }
    const seq = sequence(r.headings);
    if (countsForHeadings(seq.numbered)) { hValid += seq.valid; hNumbered += seq.numbered; hPapers += 1; }
    for (const [kind, acc, list] of [["table", tab, r.tables], ["figure", fig, r.figures]]) {
      const c = captionNear(data, id, r, kind, lines);
      acc.located += c.located; acc.near += c.near; acc.regions += list.filter((x) => x.region).length; acc.det += list.length;
    }
  }
  const mean = (xs) => (xs.length ? sum(xs) / xs.length : null);
  return {
    papers: rs.length,
    text: { primary: mean(cover), secondary: mean(coverAll) },
    regions: { primary: ratio(insideN, blocks), secondary: ratio(withRegion, blocks) },
    headings: { primary: hPapers ? hValid : 0, secondary: ratio(hValid, hNumbered), countingPapers: hPapers },
    tables: { primary: tab.regions > 0 ? ratio(tab.near, tab.located) : null, secondary: ratio(tab.min, tab.exp), located: tab.located, near: tab.near },
    figures: { primary: fig.regions > 0 ? ratio(fig.near, fig.located) : null, secondary: ratio(fig.min, fig.exp), located: fig.located, near: fig.near },
  };
}

/** Derive the ranking of every purpose from the measured members over `papers`. */
export function derive(data, members, papers) {
  const m = Object.fromEntries(members.map((e) => [e, measure(data, e, papers)]));
  const out = {};
  for (const p of PURPOSES) out[p] = { ...rankMembers(members.map((e) => ({ member: e, primary: m[e][p].primary, secondary: m[e][p].secondary }))), values: Object.fromEntries(members.map((e) => [e, { primary: m[e][p].primary, secondary: m[e][p].secondary }])) };
  return out;
}

/** The rules-file fields (`rules`, `purposes`) a derivation gives. */
export function toPurposes(derived) {
  const text = derived.text.ranking;
  return { rules: { text: text[0], textFallback: text.slice(1) }, purposes: { regions: derived.regions.ranking, tables: derived.tables.ranking, headings: derived.headings.ranking, figures: derived.figures.ranking, formulas: [], references: [] } };
}

const fmt = (v) => (v === null || v === undefined ? "n/a" : Number.isInteger(v) ? String(v) : v.toFixed(3));
export function describe(label, derived) {
  const lines = [`${label}:`];
  for (const p of PURPOSES) {
    const d = derived[p];
    lines.push(`  ${p.padEnd(9)} ${d.ranking.join(" > ") || "(no member)"}   [${d.ranking.map((e) => `${e} ${fmt(d.values[e].primary)}/${fmt(d.values[e].secondary)}`).join(", ")}]${d.ties.length ? `   TIES: ${d.ties.map((t) => t.join(" = ")).join("; ")}` : ""}${d.excluded.length ? `   no capability: ${d.excluded.join(", ")}` : ""}`);
  }
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = JSON.parse(readFileSync(join(here, "fusion-rules.json"), "utf8"));
  const data = loadCaches();
  const members = base.members.filter((m) => data[m]);
  const ids = Object.keys(data.pdfjs ?? {}).filter((id) => members.every((m) => data[m][id]) && data.poppler?.[id]);
  const halves = splitHalves(ids);
  const onAll = derive(data, members, ids.sort());
  const onHalf = { A: derive(data, members, halves.A), B: derive(data, members, halves.B) };
  const agree = Object.fromEntries(["text", ...PURPOSES.filter((p) => p !== "text")].map((p) => [p, onHalf.A[p].ranking.join(">") === onHalf.B[p].ranking.join(">")]));
  console.log("Rule (ranking = descending primary metric, then secondary; members tied on both are listed as TIES):");
  for (const p of PURPOSES) console.log(`  ${p}: primary = ${RULES[p].primary}; secondary = ${RULES[p].secondary}`);
  console.log(`Papers: ${ids.length}; half A (${halves.A.length}): ${halves.A.join(" ")}; half B (${halves.B.length}): ${halves.B.join(" ")}`);
  console.log(describe("Derived on half A (applied to half B)", onHalf.A));
  console.log(describe("Derived on half B (applied to half A)", onHalf.B));
  console.log(describe("Derived on all papers (in-sample; used by the ensemble-tuned / ensemble-router adapters, not evidence)", onAll));
  console.log(`Halves agree: ${Object.entries(agree).map(([p, a]) => `${p} ${a ? "yes" : "NO"}`).join(", ")}`);
  const slim = (d) => Object.fromEntries(PURPOSES.map((p) => [p, { ranking: d[p].ranking, ties: d[p].ties, excluded: d[p].excluded, values: d[p].values }]));
  const tuning = {
    rule: "rank members by the primary metric (descending), then the secondary; members tied on both are listed in `ties`; a member without the capability (null primary) is left out of that purpose",
    metrics: RULES, minNumberedHeadings: MIN_NUMBERED_HEADINGS,
    split: "sorted source ids, alternating: A = 1st, 3rd, ...; B = 2nd, 4th, ...",
    halves: { A: { papers: halves.A, ...toPurposes(onHalf.A), derived: slim(onHalf.A) }, B: { papers: halves.B, ...toPurposes(onHalf.B), derived: slim(onHalf.B) } },
    halvesAgree: agree,
    inSample: { papers: ids, derived: slim(onAll) },
  };
  for (const [id, file, mode, about] of [
    ["ensemble-tuned", "fusion-rules.tuned.json", undefined, "Fusion rules whose ranking was DERIVED from measured results by tune-rules.mjs (top-level purposes: derived on all papers = in-sample, not evidence; the held-out evidence is `tuning.halves`, derived on one half and judged on the other)."],
    ["ensemble-router", "fusion-rules.router.json", "router", "The same derived ranking as fusion-rules.tuned.json but with NO alignment, agreement or captions: each purpose is taken as is from the first-ranked member that has it. Baseline to test whether the fusion machinery adds anything."],
  ]) {
    const file_ = { _about: about, id, ...(mode ? { mode } : {}), members, referenceEngines: base.referenceEngines, ...toPurposes(onAll), align: base.align, captionProximityLines: base.captionProximityLines, tuning };
    writeFileSync(join(here, file), `${JSON.stringify(file_, null, 2)}\n`);
    console.log("wrote", file);
  }
}
