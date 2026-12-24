import { normalizeKeyword } from "@kinquiria/library/keywords";

/**
 * The rules of a note's tags (ADR-0030 decisions 2 to 5), shared by every note editor. A tag is the person's own text;
 * one that is exactly a keyword, a term or a theme of the project is a vocabulary tag, anything else is a free tag. Free
 * tags are compared by normal form, so "S–N curve" and "s-n curve" are one tag.
 */
export interface TagSuggestions {
  /** Tags already used on notes, most used first. */
  readonly used: readonly { label: string; count: number }[];
  /** A preferred term (`exact`) is itself only as it is written; a keyword is its normal form, however it is written. */
  readonly keywords: readonly { label: string; count: number; exact?: boolean }[];
  readonly themes: readonly { label: string; includes?: readonly string[] }[];
  /** The tags the notes hold by an id of the vocabulary, and what became of each. */
  readonly bound?: readonly {
    label: string;
    state: "kept" | "renamed" | "gone";
    now?: string;
  }[];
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

const sameText = (a: string, b: string): boolean =>
  a.normalize("NFC").replace(/\s+/g, " ").trim() === b.normalize("NFC").replace(/\s+/g, " ").trim();

/** What the vocabulary says of a tag: it is one of its words, its word changed (`now`), it left, or it never was. */
export type Standing =
  | { readonly kind: "vocabulary"; readonly now?: string }
  | { readonly kind: "gone" }
  /** `near`: the word of the vocabulary that differs from it only in case, dashes or accents. */
  | { readonly kind: "free"; readonly near?: string };

export function standingOf(label: string, suggestions: TagSuggestions): Standing {
  const bound = suggestions.bound?.find((tag) => sameText(tag.label, label));
  if (bound !== undefined && bound.state !== "gone")
    return { kind: "vocabulary", ...(bound.now === undefined ? {} : { now: bound.now }) };
  const words = [
    ...suggestions.keywords,
    ...suggestions.themes.map((t) => ({ ...t, exact: true })),
  ];
  if (
    words.some((item) =>
      item.exact === true
        ? sameText(item.label, label)
        : normalizeKeyword(item.label) === normalizeKeyword(label),
    )
  )
    return { kind: "vocabulary" };
  if (bound !== undefined) return { kind: "gone" };
  const near = words.find((item) => normalForm(item.label) === normalForm(label))?.label;
  return { kind: "free", ...(near === undefined ? {} : { near }) };
}

/** The first tag of a note that is only the person's, to offer to the vocabulary; one the vocabulary almost has is not offered. */
export const ownTag = (tags: readonly string[], suggestions: TagSuggestions): string | undefined =>
  tags.find((tag) => {
    const standing = standingOf(tag, suggestions);
    return standing.kind === "gone" || (standing.kind === "free" && standing.near === undefined);
  });

/** The kind a typed or stored tag has. */
export const kindOf = (label: string, suggestions: TagSuggestions): TagKind =>
  standingOf(label, suggestions).kind === "vocabulary" ? "vocabulary" : "free";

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
