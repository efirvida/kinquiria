import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** Reciprocal rank fusion: score(id) = sum over lists of weight / (k + rank), rank from 1. Ties break by id. */
export function rrf(lists, { k = 60, weights } = {}) {
  const score = new Map();
  lists.forEach((list, li) => {
    const w = weights?.[li] ?? 1;
    const seen = new Set();
    let rank = 0;
    for (const id of list) {
      if (seen.has(id)) continue;
      seen.add(id);
      rank++;
      score.set(id, (score.get(id) ?? 0) + w / (k + rank));
    }
  });
  return [...score].map(([id, s]) => ({ id, score: s })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}

// ---- FTS5 arms L1 / L2, built exactly like production retrieve (same tokenizer, stop words, ranked any-term BM25).

const STOP_WORDS = new Set(
  (
    "a an the of to in on for and or is are was were be been by with from as at that this it its how do does did i can what which when where why who so not no only out into over than then them they their there these those have has had more most such we you your one two using used use between about without while " +
    "el la los las un una unos unas de del al y o u en con por para que se su sus es son fue ser como lo le les me mi nos si ya muy mas pero sin sobre entre desde hasta cada otro otra este esta estos estas ese esa eso cual cuales quien donde cuando hay hace puede pueden"
  ).split(" "),
);

export function contentTerms(query) {
  const terms = (query.match(/[\p{L}\p{N}]+/gu) ?? []).map((t) => t.toLowerCase());
  return [...new Set(terms)].filter((t) => !STOP_WORDS.has(t) && (t.length > 1 || /\p{N}/u.test(t)));
}

export function matchedTerms(text, terms) {
  const words = new Set((text.match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => w.toLowerCase()));
  return terms.filter((t) => words.has(t)).length;
}

/** In-memory FTS5 over `texts[i]`; row id is the chunk index. */
export function lexicalIndex(texts) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE VIRTUAL TABLE b USING fts5(text, tokenize = 'unicode61 remove_diacritics 0')");
  const ins = db.prepare("INSERT INTO b (rowid, text) VALUES (?, ?)");
  db.exec("BEGIN");
  texts.forEach((t, i) => ins.run(BigInt(i + 1), t));
  db.exec("COMMIT");
  const sel = db.prepare("SELECT rowid, bm25(b) AS r FROM b WHERE b MATCH ? ORDER BY r, rowid LIMIT ?");
  return {
    texts,
    search(query, limit) {
      const terms = contentTerms(query);
      if (!terms.length) return { terms, hits: [] };
      const rows = sel.all(terms.map((t) => `"${t}"`).join(" OR "), limit);
      return { terms, hits: rows.map((r) => ({ idx: Number(r.rowid) - 1, score: -r.r })) };
    },
  };
}

// ---- the 26 queries
const FILE = new URL("../rag-spike/queries-library.json", import.meta.url);
/** The 26 queries; a follow-up is prefixed with its context query, as run-library.mjs does. */
export function loadQueries() {
  const all = JSON.parse(readFileSync(FILE, "utf8"));
  return all.map((q) => ({
    id: q.id,
    kind: q.kind,
    gold: q.gold,
    expectKind: q.expectKind ?? null,
    text: q.context ? `${all.find((x) => x.id === q.context).query} ${q.query}` : q.query,
  }));
}

/** English translations of the 26 queries (queries-en.json), same shape as loadQueries; a follow-up is prefixed with its English context. */
export function loadQueriesEn() {
  const orig = loadQueries();
  const en = JSON.parse(readFileSync(new URL("./queries-en.json", import.meta.url), "utf8")).queries;
  return orig.map((q) => {
    const e = en.find((x) => x.id === q.id);
    return { ...q, text: e.context ? `${en.find((x) => x.id === e.context).query} ${e.query}` : e.query };
  });
}

/** The 16 agent-written extra queries (queries-extra.json) in one language: "es" or "en". */
export function loadExtra(lang) {
  const { queries } = JSON.parse(readFileSync(new URL("./queries-extra.json", import.meta.url), "utf8"));
  return queries.map((q) => ({ id: q.id, kind: q.kind, gold: q.gold, expectKind: null, chunk: q.chunk ?? null, text: q[lang] }));
}
