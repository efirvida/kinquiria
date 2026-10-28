// The bundled composite reader (ADR-0032 decision 6), prototyped as an adapter that READS the cached results of
// its members and fuses them into one NormalizedResult. It runs no engine. Rules live in ../fusion-rules.json.
//   - the canonical text/blocks come from one member (rules.text); block regions and headings are annotations
//     aligned to those blocks (../align.mjs), never a second text; what cannot be aligned goes to `unaligned[]`;
//   - tables, figures and formulas are standalone elements keyed by page + region: members' elements are
//     deduplicated among themselves (same page and IoU >= align.dedupIou, or the same caption number found next
//     to both) and only link to the text through the nearest caption block (within captionLines text lines);
//     only an element with no region at all falls back to a text match on the page, and if that fails it is unaligned;
//   - an embedded image with no `Fig. N` caption within reach is not a figure: it is kept in `images[]`, low confidence;
//   - per purpose the source of truth is the first member of the ranked list that has it for the paper;
//   - an element reported by 2+ members is 'high' confidence, by 1 'low'; non-agreeing elements of other members
//     are kept in `alternatives[]` (preferred: false);
//   - a missing member skips its contributions and lists the purposes it should have served in `degraded`;
//     a purpose with an empty ranked list is `fusion.notServed` (needs a plugin), not degraded.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { alignOne, alignToBlocks, DEFAULT_ALIGN, findCaptions, linkCaption, iou, tokensOf, jaccard } from "../align.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
export const loadRules = (file = "fusion-rules.json") => JSON.parse(readFileSync(process.env.FUSION_RULES ?? join(root, file), "utf8")); // FUSION_RULES: try a variant without editing the file
const cacheFile = (engine, id) => join(root, "cache", engine, `${id}.json`);

const STANDALONE = ["tables", "figures", "formulas"]; // objects on a page: keyed by page + region, not attached to a text block
const stripNumber = (t) => t.replace(/^\s*\d{1,2}(\.\d{1,2})*\.?\s+/, "");
const textOf = (purpose, el) => (purpose === "tables" ? (el.cellTexts ?? []).join(" ") : purpose === "headings" ? el.text : "");
/** One member's elements of a purpose as alignable contributions. */
const contributions = (purpose, r) => {
  if (purpose === "regions") return r.blocks.map((b, i) => ({ el: b, i, page: b.page, region: b.region, text: b.text }));
  return r[purpose].map((el, i) => ({ el, i, page: el.page ?? null, region: el.region, text: textOf(purpose, el), heading: purpose === "headings" }));
};
const brief = (c) => ({ page: c.page, ...(c.text ? { text: c.text.slice(0, 80) } : {}), ...(c.region ? { region: c.region } : {}) });

/** Headings (attached to blocks): same page, and the text matches without its number ("2.1 Method" = "2. Method"). */
function agreeHeading(a, b, cfg) {
  if (a.page !== b.page || !Number.isInteger(a.page)) return false;
  const key = (x) => tokensOf(stripNumber(x.text));
  return jaccard(key(a), key(b)) >= cfg.textJaccard;
}
/** Standalone elements: same page and IoU >= dedupIou, or the same caption number next to both; no region on a side: text match. */
function agreeStandalone(a, b, cfg) {
  if (a.page !== b.page || !Number.isInteger(a.page)) return false;
  if (a.caption && b.caption && a.caption.kind === b.caption.kind && a.caption.number === b.caption.number) return true;
  if (a.region && b.region) return iou(a.region, b.region) >= (cfg.dedupIou ?? 0.5);
  return jaccard(tokensOf(a.text), tokensOf(b.text)) >= cfg.textJaccard;
}

/**
 * The router baseline (rules.mode === "router"): no alignment, no agreement, no captions. Each purpose is taken as is
 * from the first-ranked present member that has anything of it for the paper; the text and its regions come from
 * rules.text. It tests whether the fusion machinery adds anything beyond "best member per purpose".
 */
export function route(results, rules) {
  const present = rules.members.filter((m) => results[m]);
  const textEngine = [rules.rules.text, ...(rules.rules.textFallback ?? [])].find((m) => results[m]);
  if (!textEngine) throw new Error(`router: no member has a result (${rules.members.join(", ")})`);
  const canon = results[textEngine];
  const degraded = textEngine !== rules.rules.text ? ["text"] : [];
  const served = {};
  const out = { tables: [], figures: [], formulas: [], headings: [] };
  for (const purpose of Object.keys(rules.purposes)) {
    const order = rules.purposes[purpose].filter((m) => present.includes(m));
    if (rules.purposes[purpose].length && !present.includes(rules.purposes[purpose][0])) degraded.push(purpose);
    served[purpose] = purpose === "regions" ? (order.find((m) => results[m].blocks.some((b) => b.region)) ?? null) : (order.find((m) => results[m][purpose]?.length) ?? null);
    if (out[purpose] && served[purpose]) out[purpose] = results[served[purpose]][purpose].map((e) => ({ ...e, source: served[purpose] }));
  }
  const secs = present.map((m) => results[m].seconds);
  const rss = present.map((m) => results[m].maxRssMb).filter((v) => typeof v === "number");
  return {
    engine: rules.id ?? "ensemble-router",
    engineVersion: `router over ${present.map((m) => `${m}@${results[m].engineVersion}`).join(", ")}`,
    sourceId: canon.sourceId, seconds: secs.every((x) => typeof x === "number") ? secs.reduce((a, b) => a + b, 0) : null, pages: canon.pages,
    blocks: canon.blocks.map((b) => ({ ...b, source: textEngine })), ...out,
    unaligned: [], degraded,
    fusion: { members: present, missing: rules.members.filter((m) => !results[m]), textFrom: textEngine, served, notServed: Object.keys(rules.purposes).filter((p) => !rules.purposes[p].length), mode: "router" },
    ...(rss.length ? { maxRssMb: Math.max(...rss) } : {}),
  };
}

export function fuse(results, rules) {
  if (rules.mode === "router") return route(results, rules);
  const cfg = { ...DEFAULT_ALIGN, ...rules.align };
  const present = rules.members.filter((m) => results[m]);
  const missing = rules.members.filter((m) => !results[m]);
  const textEngine = [rules.rules.text, ...(rules.rules.textFallback ?? [])].find((m) => results[m]);
  if (!textEngine) throw new Error(`ensemble: no member has a result (${rules.members.join(", ")})`);
  const canon = results[textEngine];
  const ranking = rules.purposes;
  const degraded = [];
  if (textEngine !== rules.rules.text) degraded.push("text");
  const notServed = Object.keys(ranking).filter((p) => ranking[p].length === 0);
  for (const p of Object.keys(ranking)) if (ranking[p].length && !present.includes(ranking[p][0])) degraded.push(p);

  const blocks = canon.blocks.map((b) => ({ ...b, source: textEngine, annotations: [] }));
  const unaligned = [];
  const served = {};
  const captions = findCaptions(canon.blocks);
  const lineHeight = captions.lineHeight;
  const maxGap = (rules.captionLines ?? rules.captionProximityLines ?? 1.5) * lineHeight;
  const contribs = {}; // purpose -> member -> aligned contributions
  const images = [];
  const rankOrder = (purpose) => [...ranking[purpose].filter((m) => present.includes(m)), ...present.filter((m) => !ranking[purpose].includes(m))];

  for (const purpose of ["regions", "headings"]) {
    contribs[purpose] = {};
    for (const m of present) {
      contribs[purpose][m] = [];
      for (const c of contributions(purpose, results[m])) {
        const hit = alignToBlocks(c, canon.blocks, cfg);
        if (hit) contribs[purpose][m].push({ c, idx: hit.index }); else unaligned.push({ source: m, purpose, ...brief(c) });
      }
    }
  }
  for (const purpose of STANDALONE) {
    contribs[purpose] = {};
    for (const m of present) {
      contribs[purpose][m] = [];
      for (const c of contributions(purpose, results[m])) {
        if (c.region) {
          const caption = linkCaption(c, captions, purpose === "tables" ? "table" : "figure", maxGap);
          if (caption) c.caption = caption;
          if (purpose === "figures" && !caption) { images.push({ m, c }); continue; }
          contribs[purpose][m].push({ c, idx: null });
        } else {
          const hit = alignToBlocks(c, canon.blocks, cfg); // no region at all: text match on the page, or unaligned
          if (hit) contribs[purpose][m].push({ c, idx: hit.index }); else unaligned.push({ source: m, purpose, ...brief(c) });
        }
      }
    }
  }
  for (const purpose of Object.keys(ranking)) {
    const order = ranking[purpose].filter((m) => present.includes(m));
    served[purpose] = purpose === "regions" ? (order.find((m) => contribs.regions[m].length) ?? null) : (order.find((m) => (contribs[purpose]?.[m] ?? []).length) ?? null);
  }
  for (const p of notServed) served[p] = null;

  // regions: every other member's aligned layout block is an annotation on the canonical block
  for (const m of present) {
    if (m === textEngine) continue;
    for (const { c, idx } of contribs.regions[m]) blocks[idx].annotations.push({ purpose: "regions", source: m, kind: c.el.kind, ...(c.region ? { region: c.region } : {}) });
  }
  const rank = ranking.regions;
  for (const b of blocks) {
    b.confidence = b.annotations.length ? "high" : "low";
    const ann = b.annotations.sort((x, y) => (rank.indexOf(x.source) + 1 || 99) - (rank.indexOf(y.source) + 1 || 99))[0];
    if (!b.annotations.length) delete b.annotations;
    else b.layout = { source: ann.source, kind: ann.kind, region: ann.region };
  }

  const out = { tables: [], headings: [], figures: [], formulas: [] };
  const alternatives = [];
  for (const purpose of ["headings", ...STANDALONE]) {
    const src = served[purpose];
    if (!src) continue;
    const same = purpose === "headings" ? agreeHeading : agreeStandalone;
    // dedupe the members' elements among themselves: one cluster per element, served source first
    const clusters = [];
    for (const m of [src, ...rankOrder(purpose).filter((x) => x !== src)]) {
      for (const item of contribs[purpose][m]) {
        const hit = clusters.find((k) => !k.items.some((i) => i.m === m) && same(item.c, k.items[0].c, cfg));
        if (hit) hit.items.push({ m, ...item }); else clusters.push({ items: [{ m, ...item }] });
      }
    }
    for (const k of clusters) {
      const first = k.items[0];
      const sources = k.items.map((i) => i.m);
      const confidence = new Set(sources).size >= 2 ? "high" : "low";
      const extra = {
        confidence, ...(sources.length > 1 ? { agreedBy: sources.filter((x) => x !== first.m) } : {}),
        ...(first.c.caption ? { caption: { kind: first.c.caption.kind, number: first.c.caption.number, block: first.c.caption.block, blockSource: textEngine } } : {}),
        ...(first.idx !== null ? { block: first.idx, blockSource: textEngine } : {}),
      };
      if (first.m === src) {
        out[purpose].push({ ...first.c.el, source: src, preferred: true, ...extra });
        if (purpose === "headings" && blocks[first.idx].kind === "paragraph") blocks[first.idx].kind = "heading";
      } else alternatives.push({ ...first.c.el, purpose, source: first.m, preferred: false, ...extra });
    }
  }
  // images that are not figures: low confidence whatever the agreement, deduplicated by page + IoU
  const kept = [];
  for (const m of rankOrder("figures")) for (const { c } of images.filter((i) => i.m === m)) {
    const twin = kept.find((k) => k.source !== m && k.page === c.page && iou(k.region, c.region) >= (cfg.dedupIou ?? 0.5));
    if (twin) twin.agreedBy.push(m); else kept.push({ page: c.page, region: c.region, source: m, confidence: "low", agreedBy: [] });
  }
  const imageList = kept.map(({ agreedBy, ...k }) => ({ ...k, ...(agreedBy.length ? { agreedBy } : {}) }));

  const secs = present.map((m) => results[m].seconds);
  const rss = present.map((m) => results[m].maxRssMb).filter((v) => typeof v === "number");
  return {
    engine: rules.id ?? "ensemble",
    engineVersion: `fusion-1 over ${present.map((m) => `${m}@${results[m].engineVersion}`).join(", ")}`,
    sourceId: canon.sourceId,
    seconds: secs.every((s) => typeof s === "number") ? secs.reduce((a, b) => a + b, 0) : null,
    pages: canon.pages,
    blocks, tables: out.tables, figures: out.figures, formulas: out.formulas, headings: out.headings, images: imageList,
    unaligned, degraded, alternatives,
    fusion: { members: present, missing, textFrom: textEngine, served, notServed },
    ...(rss.length ? { maxRssMb: Math.max(...rss) } : {}),
  };
}

/** An adapter over one ruleset file: `ensemble` uses fusion-rules.json, `ensemble-pure` fusion-rules.pure.json. */
export function makeEnsemble(id, file) {
  return {
    id,
    version: "fusion-1",
    derived: true, // reads caches only
    has: async (sourceId) => loadRules(file).members.some((m) => existsSync(cacheFile(m, sourceId))),
    async run(_pdfPath, sourceId) {
      const rules = loadRules(file);
      const results = {};
      for (const m of rules.members) if (existsSync(cacheFile(m, sourceId))) results[m] = JSON.parse(readFileSync(cacheFile(m, sourceId), "utf8"));
      return fuse(results, rules);
    },
  };
}

export default makeEnsemble("ensemble", "fusion-rules.json");
