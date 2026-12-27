/**
 * What the works of the library cite about a question (ADR-0018, decision 19). The lists of references answer nothing, so a
 * search leaves them out; but when the library has no answer they say which work may have it, and that is where to look first.
 */

import type { PersistedRetrievalIndex } from "./retrieval-index.js";
import { contentTerms, toMatch } from "./retrieve.js";

export interface CitedWork {
  /** The reference as the list has it. */
  readonly text: string;
  /** The sources of the library whose lists have it. */
  readonly citedBy: readonly string[];
  /** The source of the library that is this work, when it is there. */
  readonly held?: string;
}

/** Longer than this it is not one reference: the reader could not tell where one ends. */
const LONGEST = 500;
/** `[12] `, `12. A. Name`, `[Name et al.2016] `: where a reference begins in a list that was read as one paragraph. */
const BEGINS = /\s+(?=\[\d{1,3}\]\s|\d{1,3}\.\s+\p{Lu}[\p{L}.]|\[\p{Lu}[^\]]{2,40}\d{4}[a-z]?\])/u;

const plain = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
/** Words as a title and a question share them: "reducing" and "reduction" begin alike. */
const root = (word: string): string =>
  word.length > 6 ? word.slice(0, 5) : word.replace(/s$/, "");

/** The references that have the words of the question, those with the most of them first. */
export function citedAbout(
  index: PersistedRetrievalIndex,
  queries: readonly string[],
  limit = 5,
): CitedWork[] {
  const asked = queries
    .map((query) => new Set(contentTerms(plain(query)).map(root)))
    .filter(({ size }) => size > 0);
  const terms = [...new Set(queries.flatMap((query) => contentTerms(query)))];
  if (asked.length === 0) return [];
  const rows = index.database
    .prepare(
      `SELECT c.source_id AS source_id, t.text AS text
       FROM chunk_text t JOIN chunks c ON c.id = t.rowid
       WHERE chunk_text MATCH ? AND c.kind = 'reference' ORDER BY bm25(chunk_text) LIMIT 200`,
    )
    .all(`{text} : (${toMatch(terms, "any")})`) as { source_id: string; text: string }[];
  const titles = (
    index.database.prepare("SELECT source_id, title FROM sources WHERE title != ''").all() as {
      source_id: string;
      title: string;
    }[]
  )
    .map(({ source_id, title }) => ({ id: source_id, title: plain(title) }))
    .filter(({ title }) => title.split(" ").length >= 3);
  const found = new Map<string, { text: string; by: Set<string>; share: number; words: number }>();
  for (const { source_id, text } of rows)
    for (const entry of text.split(/\n\n+/).flatMap((part) => part.split(BEGINS))) {
      if (entry.length > LONGEST || !/\b(1[89]|20)\d{2}[a-z]?\b/.test(entry)) continue;
      const words = new Set(plain(entry).split(" ").map(root));
      let share = 0;
      let most = 0;
      for (const question of asked) {
        const shared = [...question].filter((word) => words.has(word)).length;
        // One word in common is the field, not the question.
        if (shared < Math.min(2, question.size)) continue;
        if (shared / question.size > share) {
          share = shared / question.size;
          most = shared;
        }
      }
      if (share === 0) continue;
      // The same work is written in another way in each list: its longest words, in order, are the same.
      const key = [...plain(entry).matchAll(/\p{L}{6,}/gu)].map(([word]) => word).slice(-40);
      const id = [...new Set(key)].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
      const same = id.slice(0, 4).join(" ");
      const known = found.get(same);
      if (known === undefined)
        found.set(same, { text: entry.trim(), by: new Set([source_id]), share, words: most });
      else known.by.add(source_id);
    }
  return [...found.values()]
    .sort((a, b) => b.share - a.share || b.words - a.words || b.by.size - a.by.size)
    .slice(0, limit)
    .map(({ text, by }) => {
      const written = ` ${plain(text)} `;
      const held = titles.find(({ title }) => written.includes(` ${title} `))?.id;
      return {
        text: text.replace(/\s+/g, " "),
        citedBy: [...by].sort(),
        ...(held === undefined ? {} : { held }),
      };
    });
}
