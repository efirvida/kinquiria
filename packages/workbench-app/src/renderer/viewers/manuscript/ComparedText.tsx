import type { TextEdit } from "@kinquiria/formats";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { type Block, type Names, readable, type Seg } from "./readable";

/** Two paragraphs without changes are read; more of them are one line that opens them. */
const FEW = 2;

type Group = { readonly from: number; readonly blocks: readonly Block[]; readonly same: boolean };

const isChanged = (block: Block) => block.segs.some(({ mark }) => mark !== undefined);
const isParagraph = ({ kind }: Block) => kind === "text" || kind === "item" || kind === "code";

/** The paragraphs in a row without a change, together; headings, and what is beside a change, are always read. */
function groupsOf(blocks: readonly Block[]): Group[] {
  const groups: { from: number; blocks: Block[]; same: boolean }[] = [];
  for (const block of blocks) {
    const same = isParagraph(block) && !isChanged(block);
    const last = groups.at(-1);
    if (last?.same === same) last.blocks.push(block);
    else groups.push({ from: block.from, blocks: [block], same });
  }
  return groups.map((group) =>
    group.same && group.blocks.length <= FEW ? { ...group, same: false } : group,
  );
}

/** One change is one piece, whatever is inside it: its removed and added words, and its button. */
function runsOf(segs: readonly Seg[]): { n: number | undefined; segs: Seg[] }[] {
  const runs: { n: number | undefined; segs: Seg[] }[] = [];
  for (const seg of segs) {
    const n = seg.mark?.n;
    const last = runs.at(-1);
    if (last && last.n === n) last.segs.push(seg);
    else runs.push({ n, segs: [seg] });
  }
  return runs;
}

function Words({ seg: { text, look, mark } }: { seg: Seg }) {
  const inside = look === "code" ? <code>{text}</code> : text;
  if (mark?.kind === "ins") return <ins className="tc by-3">{inside}</ins>;
  if (mark?.kind === "del") return <del className="tc by-3">{inside}</del>;
  return inside;
}

/** The manuscript as it is read, with what changed since a version (manuscript-history.html `.hs-bar`, `.hs-page`). */
export function ComparedText({
  title,
  text,
  edits,
  names,
  numbers,
  onBringBack,
  onGoBack,
  onDone,
}: {
  title: string;
  text: string;
  edits: readonly TextEdit[];
  names: Names;
  /** The number of each section, in order; nothing for one that has none. */
  numbers: readonly (string | undefined)[];
  onBringBack(edit: TextEdit): void;
  onGoBack(): void;
  onDone(): void;
}) {
  const { t } = useLingui();
  const [at, setAt] = useState(0);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const page = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupsOf(readable(text, edits, names)), [text, edits, names]);
  const sections = groups.flatMap(({ blocks }) =>
    blocks.filter(({ kind }) => kind === "heading").map(({ from }) => from),
  );
  const count = edits.length;
  const now = Math.min(at, Math.max(0, count - 1));
  const go = (n: number) => setAt((n + count) % count);
  useEffect(() => {
    page.current?.querySelector(`[data-n="${now}"]`)?.scrollIntoView({ block: "center" });
  }, [now]);

  const drawn = new Set<number>();
  const wordsOf = (block: Block): ReactNode =>
    runsOf(block.segs).map(({ n, segs }, i) => {
      const key = `${block.from} ${i}`;
      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of a text have only their order.
      const words = segs.map((seg, j) => <Words key={`${key} ${j}`} seg={seg} />);
      if (n === undefined) return words;
      // A change over several paragraphs has its button once.
      const first = !drawn.has(n);
      drawn.add(n);
      const edit = edits[n];
      return (
        <span key={key} className={`hs-change${n === now ? " is-now" : ""}`} data-n={n}>
          {words}
          {n === now && first && edit && (
            <button className="btn btn-sm hs-back" type="button" onClick={() => onBringBack(edit)}>
              <Trans>Bring back</Trans>
            </button>
          )}
        </span>
      );
    });
  const draw = (block: Block) => {
    const { kind, from } = block;
    const words = wordsOf(block);
    if (kind === "title") return <h2 key={from}>{words}</h2>;
    if (kind === "abstract") return <h3 key={from}>{words}</h3>;
    if (kind === "heading") {
      const number = numbers[sections.indexOf(from)];
      return (
        <h3 key={from}>
          {number !== undefined && `${number}\u2002`}
          {words}
        </h3>
      );
    }
    if (kind === "authors")
      return (
        <p className="meta" key={from}>
          {words}
        </p>
      );
    return (
      <p key={from} className={kind === "text" ? undefined : `is-${kind}`}>
        {words}
      </p>
    );
  };
  return (
    <>
      <div className="hs-bar">
        <span className="grow trunc">
          <Trans>
            What changed since <b>{title}</b>
          </Trans>
        </span>
        <span className="meta" role="status">
          {count === 0 ? t`Nothing changed` : t`Change ${now + 1} of ${count}`}
        </span>
        <button
          className="btn btn-sm btn-ghost btn-icon"
          type="button"
          aria-label={t`Previous change`}
          title={t`Previous change`}
          disabled={count < 2}
          onClick={() => go(now - 1)}
        >
          <Icon name="arrow-up" />
        </button>
        <button
          className="btn btn-sm btn-ghost btn-icon"
          type="button"
          aria-label={t`Next change`}
          title={t`Next change`}
          disabled={count < 2}
          onClick={() => go(now + 1)}
        >
          <Icon name="arrow-down" />
        </button>
        <button className="btn btn-sm" type="button" onClick={onGoBack}>
          <Trans>Go back to this version…</Trans>
        </button>
        <button className="btn btn-sm btn-primary" type="button" onClick={onDone}>
          <Trans>Done</Trans>
        </button>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a long text is scrolled with the keyboard. */}
      <section className="hs-page" aria-label={t`Text of the manuscript`} tabIndex={0} ref={page}>
        <article className="hs-text selectable">
          {groups.map(({ from, blocks, same }) =>
            same && !opened.has(from) ? (
              <button
                key={from}
                className="hs-same"
                type="button"
                onClick={() => setOpened(new Set([...opened, from]))}
              >
                <Plural
                  value={blocks.length}
                  one="# paragraph without changes"
                  other="# paragraphs without changes"
                />
              </button>
            ) : (
              blocks.map(draw)
            ),
          )}
        </article>
      </section>
    </>
  );
}
