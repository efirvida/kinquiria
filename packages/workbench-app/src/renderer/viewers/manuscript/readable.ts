/**
 * A manuscript as it is read, not as it is typed (manuscript-history.html): its headings and paragraphs, with what another version
 * had marked where it was. A change that no paragraph shows (the preamble, the code of a table) is shown as it is written.
 */
import {
  changesBetween,
  type Look,
  type Names,
  NO_NAMES,
  type Part,
  partsOf,
  piecesOf,
  type TextEdit,
} from "@kinquiria/formats";

export interface Seg {
  readonly text: string;
  readonly look?: Look;
  /** What the other version had here and this text has not, or the other way round; `n` counts the changes from 0. */
  readonly mark?: { readonly n: number; readonly kind: "ins" | "del" };
}
export interface Block {
  readonly kind: Part["kind"];
  readonly from: number;
  readonly segs: readonly Seg[];
}
const readableText = (text: string, names: Names): string =>
  piecesOf(text, 0, text.length, names)
    .map(({ show }) => show)
    .join("");

/** `text` as it is read, with the `edits` that would make it the other version again. */
export function readable(
  text: string,
  edits: readonly TextEdit[] = [],
  names: Names = NO_NAMES,
): Block[] {
  const placed = new Set<number>();
  const parts = partsOf(text, names);
  // Inside a command that is not seen: its paragraph would show half of the change.
  const unseen = new Set(
    edits.flatMap((edit, n) =>
      parts.some(({ pieces }) =>
        pieces.some(
          ({ from, to, show }) =>
            show === "" &&
            ((edit.from > from && edit.from < to) || (edit.to > from && edit.to < to)),
        ),
      )
        ? [n]
        : [],
    ),
  );
  const blocks: Block[] = parts.map(({ kind, from, to, pieces }) => {
    const segs: Seg[] = [];
    const removed = (upTo: number) => {
      edits.forEach((edit, n) => {
        if (placed.has(n) || unseen.has(n) || edit.from < from || edit.from > upTo) return;
        const shown = readableText(edit.text, names);
        const added = readableText(text.slice(edit.from, edit.to), names);
        // Only markup changed: the words are the same, and what is different is shown as written.
        if (shown.trim() === added.trim()) return;
        placed.add(n);
        if (shown.trim() !== "") segs.push({ text: shown, mark: { n, kind: "del" } });
      });
    };
    for (const { from: start, to: end, show, look } of pieces) {
      // A word is cut where a change begins or ends; what is shown in another way than it is written is one piece.
      const cuts = new Set([start, end]);
      if (show.length === end - start)
        for (const edit of edits)
          for (const cut of [edit.from, edit.to]) if (cut > start && cut < end) cuts.add(cut);
      const edges = [...cuts].sort((a, b) => a - b);
      edges.slice(0, -1).forEach((a, i) => {
        const b = edges[i + 1] as number;
        removed(a);
        const n = edits.findIndex((edit) => edit.from < b && edit.to > a);
        const part = edges.length === 2 ? show : show.slice(a - start, b - start);
        if (part === "") return;
        segs.push({
          text: part,
          ...(look === undefined ? {} : { look }),
          ...(n >= 0 && placed.has(n) ? { mark: { n, kind: "ins" as const } } : {}),
        });
      });
    }
    removed(to);
    return { kind, from, segs };
  });
  for (const [n, edit] of edits.entries()) {
    if (placed.has(n)) continue;
    const added = text.slice(edit.from, edit.to);
    if (edit.text.trim() === "" && added.trim() === "") continue;
    const after = blocks.findIndex(({ from }) => from > edit.from);
    const put = (kind: Block["kind"], segs: readonly Seg[]) =>
      blocks.splice(after < 0 ? blocks.length : after, 0, { kind, from: edit.from, segs });
    const prose = readableText(edit.text, names).trim();
    // A paragraph that is not there any more is read like the others.
    if (added.trim() === "" && prose !== "" && edit.from > text.indexOf("\\begin{document}")) {
      put("text", [{ text: prose, mark: { n, kind: "del" } }]);
      continue;
    }
    const segs: Seg[] = [];
    if (edit.text !== "") segs.push({ text: edit.text, look: "code", mark: { n, kind: "del" } });
    if (added !== "") segs.push({ text: added, look: "code", mark: { n, kind: "ins" } });
    put("code", segs);
  }
  return blocks;
}

/** What `then` had and `now` has not, as the edits of `now` that bring it back; spaces and empty lines alone are none. */
export const changesSince = (then: string, now: string): TextEdit[] =>
  changesBetween(now, then).filter(
    ({ from, to, text }) => `${now.slice(from, to)}${text}`.trim() !== "",
  );
