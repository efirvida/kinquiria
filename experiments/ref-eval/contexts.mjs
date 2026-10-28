// Node-only citation contexts: in-text markers found in plain block text, linked to reference entries,
// with the containing sentence plus the previous one. Superscript numerals are not recoverable from plain text.
import { clean } from "./split.mjs";
import { jaccard, containment, splitSentences, words, normText } from "./refs.mjs";

const NUM_BRACKET = /\[\s*(\d{1,3}(?:\s*[,;]\s*\d{1,3}|\s*[–—-]\s*\d{1,3})*)\s*\]/g;

/** `[3]`, `[3,5]`, `[3-7]`, `[1, 4-6]` -> numbers (ranges up to 40 wide). */
export function numericMarkers(text) {
  const out = [];
  for (const m of text.matchAll(NUM_BRACKET)) {
    const nums = [];
    for (const part of m[1].split(/[,;]/)) {
      const r = part.trim().match(/^(\d+)\s*[–—-]\s*(\d+)$/);
      if (r) {
        const [a, b] = [Number(r[1]), Number(r[2])];
        if (b >= a && b - a <= 40) for (let n = a; n <= b; n++) nums.push(n);
      } else if (/^\d+$/.test(part.trim())) nums.push(Number(part.trim()));
    }
    out.push({ kind: "num", start: m.index, end: m.index + m[0].length, text: m[0], nums });
  }
  return out;
}

const NAME = String.raw`[\p{Lu}][\p{L}'’\-]+`;
const NAMES = String.raw`${NAME}(?:\s+${NAME}){0,3}`; // "Le Pivert", "The Crown Estate"
const PAREN = new RegExp(String.raw`\(([^()]{3,300}?)\)`, "gu");
const NARRATIVE = new RegExp(
  String.raw`(${NAMES}(?:\s+(?:and|&)\s+${NAME}|\s+et\s+al\.?)?)\s*\(\s*((?:19|20)\d\d[a-z]?(?:\s*[,;]\s*(?:19|20)\d\d[a-z]?)*)\s*\)`,
  "gu",
);
const ONE = new RegExp(String.raw`(${NAMES})(?:\s+(?:and|&)\s+${NAME}|\s+et\s+al\.?|,\s*${NAME}\s*(?:,|and|&)?)*[\s,]*((?:19|20)\d\d[a-z]?)`, "u");

/** `(Smith et al., 2019; Lee and Kim 2020)` and `Smith (2019)` -> {surname, year} pairs. */
export function authorYearMarkers(text) {
  const out = [];
  for (const m of text.matchAll(PAREN)) {
    if (!/(19|20)\d\d/.test(m[1])) continue;
    const cites = [];
    for (const part of m[1].split(";")) {
      const one = ONE.exec(part.trim().replace(/^(?:e\.g\.,?|see|cf\.)\s+/i, ""));
      if (one) cites.push({ surname: one[1], year: one[2] });
    }
    if (cites.length) out.push({ kind: "ay", start: m.index, end: m.index + m[0].length, text: m[0], cites });
  }
  for (const m of text.matchAll(NARRATIVE)) {
    const years = m[2].split(/[,;]/).map((y) => y.trim());
    out.push({
      kind: "ay",
      start: m.index,
      end: m.index + m[0].length,
      text: m[0],
      cites: years.map((year) => ({ surname: m[1].replace(/\s+(?:and|&|et al\.?).*$/, ""), year })),
    });
  }
  return out;
}

/** First author surname and year of an entry, as author-year styles print them. */
export function entryKey(text) {
  const t = clean(text);
  const lead = t.slice(0, 80);
  let surname;
  let m;
  if ((m = /^(?:\p{Lu}\.\s?)+([\p{Lu}][\p{L}'’\-]+)/u.exec(lead))) surname = m[1]; // "J. Smith"
  else if ((m = /^([\p{Lu}][\p{L}'’\-]+)\s+(?:\p{Lu}\.?\s?){1,3}[,.]/u.exec(lead))) surname = m[1]; // "Volk D,"
  else if ((m = /^((?:\p{Lu}[\p{L}'’\-]*\s){0,3}\p{Lu}[\p{L}'’\-]+)\s*,/u.exec(lead))) surname = m[1]; // "Le Pivert,"
  else if ((m = /^([\p{Lu}][\p{L}'’\-]+)/u.exec(lead))) surname = m[1];
  // The year of the entry: a trailing year ("..., 2020."), else a parenthesised one, else the first
  // (page ranges such as 2095 and URLs make "any year" unreliable).
  const ys = [...t.matchAll(/\(?\b((?:19|20)\d\d)([a-z]?)\b\)?/g)].map((y) => ({ year: y[1], suffix: y[2], paren: y[0].startsWith("("), end: y.index + y[0].length }));
  const trailing = /[,\s(]((?:19|20)\d\d)([a-z]?)\)?\.?(?:\s*[\[(][^\])]*[\])])?\s*$/.exec(t);
  const y = trailing ? { year: trailing[1], suffix: trailing[2] } : (ys.find((x) => x.paren) ?? ys[0]);
  return { surname: surname ? normText(surname) : undefined, year: y?.year, suffix: y?.suffix ?? "" };
}

/** Sentences of a block with their offsets. */
export function sentencesWithOffsets(text) {
  const out = [];
  let cursor = 0;
  for (const s of splitSentences(text)) {
    const at = text.indexOf(s, cursor);
    const start = at < 0 ? cursor : at;
    out.push({ text: s, start, end: start + s.length });
    cursor = start + s.length;
  }
  return out;
}

/**
 * Link and extract. `entries` come from splitEntries; `style` is its style.
 * @returns {{contexts: {entry:number, marker:string, sentence:string, previous?:string, block:number}[], markers:number, unlinked:number, ambiguous:number, supersciptSuspect:number}}
 */
export function nodeContexts(body, entries, style) {
  const byLabel = new Map(entries.map((e, i) => [e.label, i]));
  const keys = entries.map((e) => entryKey(e.text));
  const contexts = [];
  let markers = 0;
  let unlinked = 0;
  let ambiguous = 0;
  let superscriptSuspect = 0;
  body.forEach((b, bi) => {
    const text = clean(b.text);
    if (text.length < 30) return;
    const sents = sentencesWithOffsets(text);
    const sentenceAt = (pos) => {
      let k = sents.findIndex((s) => pos >= s.start && pos < s.end);
      if (k < 0) k = sents.length - 1;
      // a marker opening a sentence ("... flow. [3] Next ...") belongs to the previous one
      if (k > 0 && pos - sents[k].start < 2) k--;
      return k;
    };
    const found = style.startsWith("numeric") ? numericMarkers(text) : authorYearMarkers(text);
    if (style.startsWith("numeric")) superscriptSuspect += (text.match(/[a-z)]\d{1,2}(?:,\d{1,2})?(?=[.,;]\s|\s[a-z])/g) ?? []).length;
    for (const mk of found) {
      markers++;
      const k = sentenceAt(mk.start);
      const targets = [];
      if (mk.kind === "num") {
        for (const n of mk.nums) {
          const idx = byLabel.get(n);
          if (idx === undefined) unlinked++;
          else targets.push(idx);
        }
      } else {
        for (const c of mk.cites) {
          const sn = normText(c.surname);
          const yr = c.year.slice(0, 4);
          const suf = c.year.slice(4);
          const sameName = (ep) => ep !== undefined && (ep === sn || sn.endsWith(` ${ep}`) || ep.endsWith(` ${sn}`));
          let cand = keys.map((key, i) => [key, i]).filter(([key]) => sameName(key.surname) && key.year === yr);
          if (cand.length > 1 && suf) cand = cand.filter(([key]) => key.suffix === suf);
          if (cand.length === 1) targets.push(cand[0][1]);
          else if (cand.length > 1) ambiguous++;
          else unlinked++;
        }
      }
      for (const entry of targets)
        contexts.push({
          entry,
          marker: mk.text,
          sentence: sents[k].text,
          ...(k > 0 ? { previous: sents[k - 1].text } : {}),
          block: bi,
        });
    }
  });
  return { contexts, markers, unlinked, ambiguous, superscriptSuspect };
}

/** Same sentence, tolerant of hyphenation, ligatures and stripped markup. */
export function sameSentence(a, b) {
  const [wa, wb] = [words(a), words(b)];
  if (wa.length < 3 || wb.length < 3) return false;
  const short = wa.length <= wb.length ? wa : wb;
  const long = wa.length <= wb.length ? wb : wa;
  return jaccard(wa, wb) >= 0.5 || containment(short, long) >= 0.8;
}

/**
 * Compare Node contexts with gold contexts, given the entry -> gold-ref matching.
 * Gold contexts are per (target, sentence); a Node context is correct when a gold context with the same
 * sentence targets the gold ref the Node entry was matched to.
 */
export function compareContexts(goldRefs, goldCtx, entries, matching, nodeCtx) {
  const goldByEntry = (i) => matching.get(i)?.key;
  const entryOfGold = new Map([...matching].map(([i, v]) => [v.key, i]));
  const goldKeys = new Set(goldRefs.map((g) => g.key));
  const gold = goldCtx.filter((g) => goldKeys.has(g.key));
  // gold side
  let recovered = 0;
  let refUnmatched = 0;
  let refMatchedMissed = 0;
  const missed = [];
  for (const g of gold) {
    const i = entryOfGold.get(g.key);
    if (i === undefined) {
      refUnmatched++;
      continue;
    }
    const hit = nodeCtx.some((n) => n.entry === i && sameSentence(n.sentence, g.sentence));
    if (hit) recovered++;
    else {
      refMatchedMissed++;
      if (missed.length < 3) missed.push({ key: g.key, sentence: g.sentence.slice(0, 160) });
    }
  }
  // node side
  let correct = 0;
  let mislinked = 0;
  let unverified = 0;
  const mislinks = [];
  for (const n of nodeCtx) {
    const gk = goldByEntry(n.entry);
    const same = gold.filter((g) => sameSentence(n.sentence, g.sentence));
    if (same.length === 0 || gk === undefined) {
      unverified++;
    } else if (same.some((g) => g.key === gk)) correct++;
    else {
      mislinked++;
      if (mislinks.length < 3) mislinks.push({ marker: n.marker, sentence: n.sentence.slice(0, 160), nodeEntry: entries[n.entry]?.text.slice(0, 100), goldTargets: same.map((g) => g.key) });
    }
  }
  return {
    gold: gold.length,
    recovered,
    refUnmatched,
    refMatchedMissed,
    node: nodeCtx.length,
    correct,
    mislinked,
    unverified,
    missedExamples: missed,
    mislinkExamples: mislinks,
  };
}
