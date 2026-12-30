import { useLingui } from "@lingui/react/macro";
import type { Node } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import type { Mapping } from "prosemirror-transform";
import type { EditorView } from "prosemirror-view";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { Field } from "../../../ui/Field";
import { useDismiss } from "../../../ui/useDismiss";
import { addBlock, setLink } from "./commands";
import { drawnBlock, drawnInset, formulaOf } from "./drawn";
import type { Opened } from "./PageEditor";
import { docOfPage, readPage } from "./page-text";
import type { Names } from "./read";
import { pageSchema } from "./schema";

const { nodes } = pageSchema;

/** Where a piece is after the page changed under what was opened over it; nothing when it is no longer there. */
function placeOf(doc: Node, { pos, source }: { pos: number; source: string }, moved: Mapping) {
  const is = (node: Node | null) => node?.attrs.source === source;
  const { pos: now, deleted } = moved.mapResult(pos);
  if (!deleted && is(doc.nodeAt(now))) return now;
  const same: number[] = [];
  doc.descendants((node, at) => {
    if (is(node)) same.push(at);
  });
  return same.length === 1 ? same[0] : undefined;
}

/** Puts other text in the place of a piece; none takes it out. */
const changePiece =
  (
    opened: { pos: number; source: string; alone: boolean },
    source: string,
    { moved, names }: { moved: Mapping; names: Names },
  ): Command =>
  (state, dispatch) => {
    const { alone } = opened;
    const pos = placeOf(state.doc, opened, moved);
    const tr = state.tr;
    // It may be read as something the page does write now: then it is that.
    const blocks = () => docOfPage(readPage(source, { outer: names })).children;
    if (pos === undefined) {
      // Another program took it out: what was written goes where it was, and over nothing else.
      if (source === "") return false;
      const near = state.doc.resolve(Math.min(moved.map(opened.pos), state.doc.content.size));
      if (alone || !near.parent.isTextblock)
        tr.insert(
          near.depth === 0 ? near.pos : near.after(1),
          alone
            ? blocks()
            : nodes.paragraph.create(null, nodes.inset.create({ source, as: "text" })),
        );
      else tr.insert(near.pos, nodes.inset.create({ source, as: "text" }));
      dispatch?.(tr);
      return true;
    }
    const to = pos + (state.doc.nodeAt(pos)?.nodeSize ?? 0);
    if (source === "") tr.delete(pos, to);
    else if (alone) tr.replaceWith(pos, to, blocks());
    else tr.setNodeAttribute(pos, "source", source);
    dispatch?.(tr);
    return true;
  };

/** The address of a link, or the text of what is written in its own way, under it. */
export function OpenPiece({
  opened,
  view,
  follow,
  moved,
  names,
  onClose,
}: {
  opened: Opened;
  view: EditorView;
  follow(address: string): void;
  /** How the page changed since this was opened. */
  moved: RefObject<Mapping>;
  names(): Names;
  onClose(command?: Command): void;
}) {
  const { t } = useLingui();
  const drawn =
    opened.kind !== "piece"
      ? undefined
      : opened.alone
        ? drawnBlock(opened.source)
        : drawnInset(opened.source);
  const formula = opened.kind === "formula" || drawn?.kind === "math";
  const [value, setValue] = useState(
    opened.kind === "link"
      ? opened.href
      : opened.kind === "formula"
        ? ""
        : drawn?.kind === "math"
          ? drawn.latex
          : opened.source,
  );
  const box = useRef<HTMLFormElement>(null);
  const over = useRef<HTMLElement>(null);
  const [at, setAt] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const place = opened.kind === "link" ? opened.from : opened.pos;
    const node = opened.kind === "piece" ? view.nodeDOM(place) : null;
    const own = node instanceof HTMLElement ? node : null;
    over.current = own;
    const mark = own?.firstElementChild ?? own;
    mark?.classList.add("is-open");
    const { left, top, bottom } = own?.getBoundingClientRect() ?? view.coordsAtPos(place);
    const { offsetWidth, offsetHeight } = box.current ?? { offsetWidth: 0, offsetHeight: 0 };
    const under = bottom + 6 + offsetHeight <= window.innerHeight;
    setAt({
      left: Math.max(8, Math.min(left, window.innerWidth - offsetWidth - 8)),
      top: under ? bottom + 6 : Math.max(8, top - offsetHeight - 6),
    });
    box.current?.querySelector<HTMLElement>("input, textarea")?.focus();
    return () => mark?.classList.remove("is-open");
  }, [opened, view]);
  const leave = useRef(onClose);
  leave.current = onClose;
  const [dismiss] = useState(() => () => leave.current());
  useDismiss(true, over, dismiss, box);

  const words = value.trim();
  const change = (source: string) => {
    if (opened.kind === "piece")
      onClose(changePiece(opened, source, { moved: moved.current, names: names() }));
  };
  const address = (href: string) => {
    if (opened.kind !== "link") return;
    const [from, to] = [moved.current.map(opened.from, 1), moved.current.map(opened.to, -1)];
    // The words it was of are no longer there.
    if (from > to || (from === to && opened.from < opened.to)) return onClose();
    onClose(setLink(from, to, href));
  };
  const apply = () => {
    if (opened.kind === "link") return address(words);
    if (opened.kind === "piece")
      return change(
        words !== "" && formula ? formulaOf(words, opened.source, opened.alone) : words,
      );
    if (words === "") return onClose();
    onClose((state, dispatch, own) => {
      const { parent } = state.selection.$from;
      // Among words it goes with them; where there are none it is a formula of its own.
      if (parent.type === nodes.paragraph && parent.content.size === 0)
        return addBlock(nodes.piece.create({ source: formulaOf(words, undefined, true) }))(
          state,
          dispatch,
          own,
        );
      const source = formulaOf(words, undefined, false);
      dispatch?.(
        state.tr.replaceSelectionWith(nodes.inset.create({ source, as: "math" })).scrollIntoView(),
      );
      return true;
    });
  };
  const name = opened.kind === "link" ? t`Link` : formula ? t`Formula` : t`As it is written`;
  return (
    <form
      ref={box}
      className="menu md-pop"
      role="dialog"
      aria-label={name}
      style={at}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      {opened.kind === "link" ? (
        <Field label={t`Address`} help={t`A page of the web, or a file of the project.`}>
          {(id) => (
            <input
              className="input"
              id={id}
              value={value}
              spellCheck={false}
              onChange={(event) => setValue(event.target.value)}
            />
          )}
        </Field>
      ) : (
        <Field label={formula ? t`Formula in LaTeX` : t`As it is written in the file`}>
          {(id) => (
            <textarea
              className="textarea"
              id={id}
              rows={Math.min(12, Math.max(2, value.split("\n").length))}
              value={value}
              spellCheck={false}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
                event.preventDefault();
                apply();
              }}
            />
          )}
        </Field>
      )}
      <div className="card-actions">
        <button className="btn btn-sm btn-primary" type="submit">
          {t`Apply`}
        </button>
        {opened.kind === "link" && opened.href !== "" && (
          <>
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => {
                onClose();
                follow(opened.href);
              }}
            >
              {t`Open`}
            </button>
            {opened.bare !== true && (
              <button className="btn btn-sm btn-ghost" type="button" onClick={() => address("")}>
                {t`Remove link`}
              </button>
            )}
          </>
        )}
        {opened.kind === "piece" && (
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => change("")}>
            {t`Remove`}
          </button>
        )}
      </div>
    </form>
  );
}
