/**
 * Keyword normal forms — ADR-0011 decisions 1 to 3.
 *
 * The deterministic layer only: case, Unicode compatibility form, punctuation
 * and spacing, and conservative singular/plural. It never joins an acronym with
 * its expansion; that is a synonym and needs a recorded, attributed concept
 * binding. A normal form is a derived grouping key, never stored in place of
 * the label a source declared.
 */

import { LIBRARY_RECORD_VERSION } from "./record-version.js";
import type { ConceptRecord, KeywordLabelRecord, SourceRecord } from "./records.js";

/** Plurals that must not be touched, and endings that are not plurals. */
const KEEP_WHOLE = new Set(["series", "species", "news"]);
const NOT_PLURAL_ENDING = /(ss|us|is|os|ics|ies)$/;

function singular(word: string): string {
  if (word.length <= 3 || KEEP_WHOLE.has(word)) return word;
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (NOT_PLURAL_ENDING.test(word) || !word.endsWith("s")) return word;
  return word.slice(0, -1);
}

/**
 * The normal form of a keyword label. Empty when nothing meaningful is left.
 * Characters that carry meaning in technical labels (`+`, `#`) survive; accents
 * are kept, because dropping them can join different words.
 */
export function normalizeKeyword(label: string): string {
  const spaced = label
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{Pd}_/\\]/gu, " ")
    .replace(/[^\p{L}\p{N}+#\s]/gu, " ");
  return spaced
    .split(/\s+/)
    .filter((word) => word !== "")
    .map(singular)
    .join(" ");
}

export interface LabelLike {
  readonly id: string;
  readonly label: string;
}

export interface KeywordGroup {
  readonly normalForm: string;
  readonly labelIds: readonly string[];
  /** Every spelling in the group, as declared, without duplicates. */
  readonly variants: readonly string[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Group labels by normal form. Deterministic whatever the input order; empty forms are dropped. */
export function groupKeywordLabels(labels: readonly LabelLike[]): KeywordGroup[] {
  const groups = new Map<string, LabelLike[]>();
  for (const label of labels) {
    const form = normalizeKeyword(label.label);
    if (form === "") continue;
    groups.set(form, [...(groups.get(form) ?? []), label]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => byText(a, b))
    .map(([normalForm, members]) => {
      const sorted = [...members].sort((a, b) => byText(a.label, b.label) || byText(a.id, b.id));
      return {
        normalForm,
        labelIds: sorted.map((m) => m.id),
        variants: [...new Set(sorted.map((m) => m.label))],
      };
    });
}

/**
 * The name to show for each normal form, which is a key and not a word ("meshe" for "meshes"): the spelling that most of the
 * sources print, and the first in the alphabet when two are printed as often.
 */
export function printedKeywords(
  labels: readonly LabelLike[],
  sources: readonly { readonly keywordLabels: readonly string[] }[],
): Map<string, string> {
  const printed = new Map<string, number>();
  for (const source of sources)
    for (const id of source.keywordLabels) printed.set(id, (printed.get(id) ?? 0) + 1);
  const spelling = new Map(labels.map((label) => [label.id, label.label] as const));
  return new Map(
    groupKeywordLabels(labels).map(({ normalForm, labelIds, variants }) => {
      const times = (variant: string) =>
        labelIds.reduce(
          (sum, id) => (spelling.get(id) === variant ? sum + (printed.get(id) ?? 0) : sum),
          0,
        );
      const [first = normalForm] = [...variants].sort((a, b) => times(b) - times(a));
      return [normalForm, first] as const;
    }),
  );
}

export type KeywordExpansion = "none" | "normal-form" | "concepts";

export interface KeywordMatch {
  readonly labelIds: readonly string[];
  /** The expansion that produced this answer, so a caller never reads it as the plain one. */
  readonly expansion: KeywordExpansion;
}

/**
 * Find labels for a query. `none`: the same text ignoring case. `normal-form`:
 * the same normal form. `concepts`: normal form plus every label bound to the
 * same approved concept as any label found.
 */
export function findKeywordLabels(
  labels: readonly LabelLike[],
  query: string,
  options: { readonly expansion: KeywordExpansion; readonly concepts?: readonly ConceptRecord[] },
): KeywordMatch {
  const { expansion } = options;
  if (expansion === "concepts" && options.concepts === undefined) {
    throw new Error("concepts are required for concept expansion");
  }
  const wanted = normalizeKeyword(query);
  const found = new Set<string>();
  for (const label of labels) {
    const hit =
      expansion === "none"
        ? label.label.trim().toLowerCase() === query.trim().toLowerCase()
        : wanted !== "" && normalizeKeyword(label.label) === wanted;
    if (hit) found.add(label.id);
  }
  if (expansion === "concepts") {
    for (const concept of options.concepts ?? []) {
      const bound = concept.equivalences.map((equivalence) => equivalence.labelId);
      if (bound.some((id) => found.has(id))) for (const id of bound) found.add(id);
    }
  }
  const known = new Set(labels.map((label) => label.id));
  return { labelIds: [...found].filter((id) => known.has(id)).sort(byText), expansion };
}

/** A keyword a person wrote or attached, named by the ids of the sources of one library (ADR-0057). */
export interface ManualKeyword {
  readonly label: string;
  readonly sourceIds: readonly string[];
}

/**
 * The keywords of a reference are its declared labels plus the manual keywords that name it, whether the
 * keyword is new or one the library already holds. Each manual keyword becomes one label record, so every
 * reader that groups labels by normal form counts a source once per normal form. Pure: the input is not
 * changed, and sources the state does not hold are skipped. Returns the same state when there is nothing to add.
 */
export function withManualKeywords<
  T extends {
    readonly sources: readonly SourceRecord[];
    readonly keywordLabels: readonly KeywordLabelRecord[];
  },
>(state: T, manual: readonly ManualKeyword[]): T {
  const held = new Set(state.sources.map((source) => source.id));
  const added = new Map<string, string[]>();
  const labels: KeywordLabelRecord[] = [];
  for (const [index, keyword] of manual.entries()) {
    const ids = [...new Set(keyword.sourceIds)].filter((id) => held.has(id));
    if (ids.length === 0 || normalizeKeyword(keyword.label) === "") continue;
    const id = `manual-keyword-${index + 1}`;
    labels.push({
      recordVersion: LIBRARY_RECORD_VERSION,
      id,
      label: keyword.label,
      vocabulary: "manual",
      provenance: { importId: "manual-keywords", origin: "manual" },
    });
    for (const sourceId of ids) added.set(sourceId, [...(added.get(sourceId) ?? []), id]);
  }
  if (labels.length === 0) return state;
  return {
    ...state,
    keywordLabels: [...state.keywordLabels, ...labels],
    sources: state.sources.map((source) =>
      added.has(source.id)
        ? { ...source, keywordLabels: [...source.keywordLabels, ...(added.get(source.id) ?? [])] }
        : source,
    ),
  };
}
