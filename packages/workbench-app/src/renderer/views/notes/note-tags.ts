/**
 * The rules of a note's tags (ADR-0030 decisions 2 to 5), shared by every note editor. A tag is the person's own text;
 * one chosen from the project's keywords or themes is a vocabulary tag, anything else is a free tag. Free tags are
 * compared by normal form, so "S–N curve" and "s-n curve" are one tag.
 */
export interface TagSuggestions {
  /** Tags already used on notes, most used first. */
  readonly used: readonly { label: string; count: number }[];
  readonly keywords: readonly { label: string; count: number }[];
  readonly themes: readonly { label: string; includes?: readonly string[] }[];
}

export type TagKind = "vocabulary" | "free";
export interface NoteTag {
  readonly label: string;
  readonly kind: TagKind;
}

export type SuggestionGroup = "used" | "keywords" | "themes";
export interface Suggestion {
  readonly label: string;
  readonly group: SuggestionGroup;
  readonly count?: number;
}

export const NO_SUGGESTIONS: TagSuggestions = { used: [], keywords: [], themes: [] };
export const SUGGESTION_CAP = 6;
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 60;

/** Case, Unicode form, accents, hyphens and dashes, spaces: the deterministic layer of ADR-0011. */
export function normalForm(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
    .replace(/[-‐-―]/g, " ")
    .replace(/\s+/g, " ");
}

/** The kind a typed or stored tag has: vocabulary when a keyword or a theme of the project spells it the same. */
export function kindOf(label: string, suggestions: TagSuggestions): TagKind {
  const key = normalForm(label);
  const inVocabulary = [...suggestions.keywords, ...suggestions.themes].some(
    (item) => normalForm(item.label) === key,
  );
  return inVocabulary ? "vocabulary" : "free";
}

/** The tags of a stored list of labels, each with its kind. */
export function tagsOf(labels: readonly string[], suggestions: TagSuggestions): NoteTag[] {
  return labels.map((label) => ({ label, kind: kindOf(label, suggestions) }));
}

/** Adds each term (split on commas and semicolons) that is not already held, in the order typed. */
export function addTerms(
  held: readonly NoteTag[],
  text: string,
  suggestions: TagSuggestions,
): NoteTag[] {
  const next = [...held];
  for (const part of text.split(/[,;]/)) {
    const label = part.trim().slice(0, MAX_TAG_LENGTH);
    if (label === "" || next.length >= MAX_TAGS) continue;
    if (next.some((tag) => normalForm(tag.label) === normalForm(label))) continue;
    next.push({ label, kind: kindOf(label, suggestions) });
  }
  return next;
}

/** The suggestions for what is being typed: not held yet, those that start with it first, then those that hold it. */
export function suggest(
  suggestions: TagSuggestions,
  held: readonly NoteTag[],
  typed: string,
): { shown: Suggestion[]; more: number } {
  const query = normalForm(typed);
  const taken = new Set(held.map((tag) => normalForm(tag.label)));
  const seen = new Set<string>();
  const found: Suggestion[] = [];
  const groups: readonly [SuggestionGroup, readonly { label: string; count?: number }[]][] = [
    ["used", suggestions.used],
    ["keywords", suggestions.keywords],
    ["themes", suggestions.themes],
  ];
  for (const [group, items] of groups) {
    const hits = items
      .filter((item) => {
        const key = normalForm(item.label);
        return !taken.has(key) && !seen.has(key) && (query === "" || key.includes(query));
      })
      .sort(
        (a, b) =>
          Number(!normalForm(a.label).startsWith(query)) -
            Number(!normalForm(b.label).startsWith(query)) || (b.count ?? 0) - (a.count ?? 0),
      );
    for (const item of hits) {
      seen.add(normalForm(item.label));
      found.push({
        label: item.label,
        group,
        ...(item.count === undefined ? {} : { count: item.count }),
      });
    }
  }
  return {
    shown: found.slice(0, SUGGESTION_CAP),
    more: Math.max(0, found.length - SUGGESTION_CAP),
  };
}
