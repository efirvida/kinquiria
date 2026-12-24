/**
 * Suggesting instead of editing (ADR-0034, amendment of 2026-12-24): the person's text is the file with their suggestions in it, and
 * what it changes of the file, by words, is what they suggest. No I/O.
 */
import {
  changesBetween,
  placeOfReplacement,
  replacementOf,
  type TextAnchor,
  type TextEdit,
  type TextReplacement,
  withEdits,
} from "@kinquiria/formats";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { isWaiting } from "./suggestion.ts";
import type { Proposal } from "./types";

export interface OwnSuggestion {
  readonly id?: string;
  readonly change: TextReplacement;
  readonly anchor: TextAnchor;
}

interface Placed extends TextEdit {
  readonly proposal: Proposal;
}
/** The person's own suggestions that wait and are in their place. */
export function ownIn(base: string, proposals: readonly Proposal[]): readonly Placed[] {
  return proposals.flatMap((proposal) => {
    const { change, anchor, by } = proposal;
    if (by.byYou !== true || !isWaiting(proposal) || change.type !== "replace") return [];
    const place = placeOfReplacement(base, change, anchor);
    return place === undefined ? [] : [{ ...place, text: change.replacement, proposal }];
  });
}

/** What has to be kept for `text` to be the file with the person's suggestions in it, given those kept already. */
export function toKeep(
  base: string,
  text: string,
  proposals: readonly Proposal[],
): { readonly suggestions: readonly OwnSuggestion[]; readonly withdrawn: readonly string[] } {
  const kept = [...ownIn(base, proposals)];
  const suggestions: OwnSuggestion[] = [];
  for (const edit of changesBetween(base, text)) {
    const next = replacementOf(base, edit);
    if (next === undefined) continue;
    const { start } = next.anchor;
    const end = start + next.change.quote.length;
    const at = kept.findIndex((one) => one.from < end && start < one.to);
    const [same] = at < 0 ? [] : kept.splice(at, 1);
    if (same === undefined) suggestions.push(next);
    else if (withEdits(base, [same]) !== withEdits(base, [edit]))
      suggestions.push({ id: same.proposal.id, ...next });
  }
  return { suggestions, withdrawn: kept.map(({ proposal }) => proposal.id) };
}

/** Of the suggestions that lost their words, the ones that are not kept yet as they are. */
export function lostToKeep(
  lost: readonly OwnSuggestion[],
  proposals: readonly Proposal[],
): readonly OwnSuggestion[] {
  return lost.flatMap((one) => {
    const same = proposals.find(
      ({ change, by, ...rest }) =>
        by.byYou === true &&
        isWaiting(rest) &&
        change.type === "replace" &&
        change.quote === one.change.quote &&
        rest.anchor?.start === one.anchor.start,
    );
    if (same === undefined) return [one];
    return same.change.type === "replace" && same.change.replacement === one.change.replacement
      ? []
      : [{ id: same.id, ...one }];
  });
}

/**
 * The file changed under a text with suggestions in it: the same suggestions in the new file. `lost` are the ones whose words are
 * not there any more; one that the new file already has is not lost.
 */
export function rebase(
  base: string,
  text: string,
  now: string,
): { readonly text: string; readonly lost: readonly OwnSuggestion[] } {
  const lost: OwnSuggestion[] = [];
  const edits = changesBetween(base, text).flatMap((edit): TextEdit[] => {
    const next = replacementOf(base, edit);
    if (next === undefined) return [];
    const { change, anchor } = next;
    const place = placeOfReplacement(now, change, anchor);
    if (place !== undefined) return [{ ...place, text: change.replacement }];
    const done = { ...change, quote: change.replacement, replacement: change.quote };
    if (placeOfReplacement(now, done, { ...anchor, exact: change.replacement }) === undefined)
      lost.push(next);
    return [];
  });
  return { text: withEdits(now, edits), lost };
}
