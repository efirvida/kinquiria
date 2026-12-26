/**
 * The references of a manuscript, looked at before it is sent (ADR-0023 decision 4): whether the library has each, whether
 * somebody says it was retracted and when that was last asked, and whether a bibliography the person keeps says the same as
 * the library. A work that no source knows was not found: that is not the same as wrong.
 */
import {
  ingestBibtex,
  LibraryCatalog,
  retractionStandings,
  sourceFieldsInForce,
} from "@kinquiria/library";
import { type Citable, GENERATED_MARK } from "./bibliography.js";
import { resolveKey } from "./citation-keys.js";
import type { Collected } from "./citations-scan.js";
import type { Finding } from "./submission-store.js";

type Passage = Finding["passages"][number];
interface Held {
  readonly key: string;
  readonly at: Passage;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: string;
  readonly doi: boolean;
  readonly unknown: boolean;
  readonly retraction: ReturnType<ReturnType<typeof retractionStandings>["get"]>;
}

const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const family = (name: string): string =>
  plain(
    name.includes(",") ? (name.split(",")[0] as string) : (name.trim().split(/\s+/).at(-1) ?? ""),
  );

const one = (
  kind: Finding["kind"],
  state: Finding["state"],
  values: Record<string, string>,
  passages: readonly Passage[] = [],
  more: { key?: string; sum?: string } = {},
): Finding => ({
  id: more.key === undefined ? kind : `${kind}:${more.key}`,
  kind,
  state,
  values,
  passages,
  ...(more.sum === undefined ? {} : { sum: more.sum }),
});

/** `lineOf`: the words of a line of a file, to show where a key is. `bib`: the bibliographies the manuscript names. */
export function checkReferences(
  found: Pick<Collected, "places" | "nociteAll">,
  citable: Citable,
  lineOf: (path: string, line: number) => string,
  bibliographies: readonly string[],
): Finding[] {
  const out: Finding[] = [];
  const held: Held[] = [];
  const states = new Map<string, ReturnType<typeof LibraryCatalog.open>["state"]>();
  const standings = new Map<string, ReturnType<typeof retractionStandings>>();
  const unknowns = new Map<string, Set<string>>();
  for (const { key, file, line } of found.places) {
    const at: Passage = { quote: lineOf(file, line), path: file, line };
    const ref = resolveKey(citable.keys, key);
    const place = ref === undefined ? undefined : citable.where.get(ref);
    if (place === undefined) {
      out.push(one("key_unknown", "look", { key }, [at], { key }));
      continue;
    }
    const { libraryRoot: root, sourceId } = place;
    if (!states.has(root)) {
      const { state } = LibraryCatalog.open(root);
      states.set(root, state);
      standings.set(root, retractionStandings(state));
      // What the last question about each said: a source that knows it now takes it out.
      const unknown = new Set<string>();
      for (const check of state.retractionChecks) {
        for (const { sourceId: id } of check.answers) unknown.delete(id);
        for (const id of check.unknown ?? []) unknown.add(id);
      }
      unknowns.set(root, unknown);
    }
    const state = states.get(root) as NonNullable<ReturnType<typeof states.get>>;
    const fields = sourceFieldsInForce(state, sourceId);
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    held.push({
      key,
      at,
      title: text(fields.title),
      authors: Array.isArray(fields.authors) ? fields.authors : [],
      year: text(fields.year),
      doi: text(fields.doi) !== "",
      unknown: unknowns.get(root)?.has(sourceId) === true,
      retraction: standings.get(root)?.get(sourceId),
    });
  }

  for (const { key, at, title, retraction } of held)
    if (retraction?.reported === true || retraction?.decision?.decision === "accepted")
      out.push(
        one(
          "retracted",
          "look",
          {
            key,
            title,
            by: retraction.by.join(", "),
            asked: retraction.asOf,
            on: retraction.on ?? "",
            notice: retraction.notice ?? "",
            decision: retraction.decision?.decision ?? "",
          },
          [at],
          { key },
        ),
      );
  // A result that rests on a number that was corrected, or that is in doubt, has to be read again.
  for (const { key, at, title, retraction } of held)
    for (const { kind, on = "", doi = "" } of retraction?.notices ?? [])
      out.push(one("noticed", "look", { key, title, kind, on, doi }, [at], { key }));
  for (const { key, at, title } of held.filter((it) => it.unknown && it.retraction === undefined))
    out.push(one("source_not_found", "look", { key, title }, [at], { key }));

  // Asked about, and nobody reports it. The date is the oldest of them: none was asked longer ago.
  const clean = held.filter((it) => it.retraction?.reported === false);
  if (clean.length > 0)
    out.push(
      one("retractions_none", "there", {
        n: `${clean.length}`,
        since: clean.map((it) => it.retraction?.asOf ?? "").sort()[0] ?? "",
      }),
    );
  const unasked = held.filter((it) => it.retraction === undefined && !it.unknown);
  if (unasked.length > 0)
    out.push(
      one(
        "retractions_unasked",
        "unchecked",
        {
          n: `${unasked.length}`,
          noDoi: `${unasked.filter((it) => !it.doi).length}`,
        },
        unasked.slice(0, 5).map((it) => it.at),
      ),
    );
  out.push(...compareBibliographies(held, bibliographies));
  return out;
}

function compareBibliographies(held: readonly Held[], texts: readonly string[]): Finding[] {
  if (held.length === 0) return [];
  if (texts.length === 0) return [one("bib_absent", "unchecked", {})];
  if (texts.every((text) => text.startsWith(GENERATED_MARK))) return [one("bib_made", "there", {})];
  const entries = new Map(
    texts.flatMap((text) =>
      ingestBibtex(text).entries.flatMap((entry) =>
        entry.key === undefined ? [] : [[entry.key, entry.fields] as const],
      ),
    ),
  );
  const out: Finding[] = [];
  let agrees = 0;
  for (const { key, at, title, authors, year } of held) {
    const fields = entries.get(key);
    // LaTeX says so when it builds: a key that its bibliography has not.
    if (fields === undefined) continue;
    const theirs = {
      title: typeof fields.title === "string" ? fields.title : "",
      year: typeof fields.year === "string" ? fields.year : "",
      authors: (Array.isArray(fields.authors) ? fields.authors : []) as readonly string[],
    };
    const names = (list: readonly string[]) => list.map(family).join(" ");
    const different: [string, string, string][] = [];
    if (theirs.title !== "" && title !== "" && plain(theirs.title) !== plain(title))
      different.push(["title", theirs.title, title]);
    if (theirs.year !== "" && year !== "" && theirs.year !== year)
      different.push(["year", theirs.year, year]);
    if (theirs.authors.length > 0 && authors.length > 0 && names(theirs.authors) !== names(authors))
      different.push(["authors", theirs.authors.join("; "), authors.join("; ")]);
    if (different.length === 0) agrees++;
    for (const [field, text, library] of different)
      out.push(
        one("bib_differs", "look", { key, field, text, library }, [at], { key: `${key}/${field}` }),
      );
  }
  if (agrees > 0) out.push(one("bib_agrees", "there", { n: `${agrees}` }));
  return out;
}
