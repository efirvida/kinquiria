/** What is looked for in the page of a Markdown text: where it is, and the one that is shown. */
import type { Node } from "prosemirror-model";
import { type EditorState, Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { findMatches } from "../../../pdf/anchor.ts";

interface Hit {
  readonly from: number;
  readonly to: number;
}
export interface Found {
  readonly query: string;
  readonly hits: readonly Hit[];
  /** The one that is shown, from 0. */
  readonly at: number;
}
const NOTHING: Found = { query: "", hits: [], at: 0 };
const key = new PluginKey<Found>("find");
export const foundIn = (state: EditorState | undefined): Found =>
  (state && key.getState(state)) ?? NOTHING;

/** The words of each block. What is drawn among them, as a formula, has one place and no words. */
function hitsIn(doc: Node, query: string): Hit[] {
  const hits: Hit[] = [];
  if (query.trim() === "") return hits;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const words = node.textBetween(0, node.content.size, undefined, "\ufffc");
    for (const { start, end } of findMatches(words, query))
      hits.push({ from: pos + 1 + start, to: pos + 1 + end });
    return false;
  });
  return hits;
}

export const findPlugin = (): Plugin<Found> =>
  new Plugin<Found>({
    key,
    state: {
      init: () => NOTHING,
      apply(tr, now) {
        const next: Found = { ...now, ...tr.getMeta(key) };
        if (next.query === now.query && !tr.docChanged) return next;
        const hits = hitsIn(tr.doc, next.query);
        return { ...next, hits, at: Math.max(0, Math.min(next.at, hits.length - 1)) };
      },
    },
    props: {
      decorations: (state) => {
        const { hits, at } = foundIn(state);
        return hits.length === 0
          ? null
          : DecorationSet.create(
              state.doc,
              hits.map(({ from, to }, i) =>
                Decoration.inline(from, to, { class: i === at ? "is-found is-here" : "is-found" }),
              ),
            );
      },
    },
  });

/** Looks for this: the first one from the caret on is shown. */
export function lookFor(state: EditorState, query: string) {
  const { from } = state.selection;
  const hits = hitsIn(state.doc, query);
  const next = hits.findIndex((hit) => hit.to > from);
  return showing(state, { query, hits, at: Math.max(0, next) });
}
/** Goes to another one; after the last comes the first. */
export function lookNext(state: EditorState, by: 1 | -1) {
  const { hits, at } = foundIn(state);
  return hits.length === 0
    ? state.tr
    : showing(state, { hits, at: (at + by + hits.length) % hits.length });
}
/** The caret goes with it: who closes the search writes there. */
function showing(state: EditorState, next: Partial<Found> & Pick<Found, "hits" | "at">) {
  const tr = state.tr.setMeta(key, next);
  const hit = next.hits[next.at];
  return hit === undefined
    ? tr
    : tr.setSelection(TextSelection.create(state.doc, hit.from, hit.to)).scrollIntoView();
}
