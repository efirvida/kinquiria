import { Trans, useLingui } from "@lingui/react/macro";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { captionOnce, headingRows } from "./figures";
import { objectGroups } from "./passages";
import type { OpenedPdf } from "./pdf";
import type { DetectedObject, Found } from "./types";
import { useObjectName } from "./useFigureName";

interface ContentsRow {
  readonly id: string;
  readonly title: string;
  readonly level: number;
  readonly page: number | undefined;
  /** Its height on the page, in points from the top, when that is known without asking the file. */
  readonly y?: number;
  /** Where its bookmark points, to ask the file when a person goes there. */
  readonly dest?: unknown;
  readonly object?: DetectedObject;
  readonly parent: boolean;
  readonly icon: IconName;
  /** At the end of the row: the page it is on, or how many it holds. */
  readonly trail: number | undefined;
}

type Raw = { title: string; dest: unknown; items: Raw[] };

const targetOf = async (doc: PDFDocumentProxy, dest: unknown): Promise<unknown[] | undefined> => {
  const resolved = typeof dest === "string" ? await doc.getDestination(dest) : dest;
  return Array.isArray(resolved) ? resolved : undefined;
};

/** The height a bookmark points at, in points from the top of its page; nothing when it is the whole page. */
async function heightOf(doc: PDFDocumentProxy, row: ContentsRow): Promise<number | undefined> {
  if (row.page === undefined || row.dest === undefined) return row.y;
  try {
    const [, kind, first, second] = (await targetOf(doc, row.dest)) ?? [];
    const name = (kind as { name?: string } | undefined)?.name;
    const top = name === "XYZ" ? second : name === "FitH" || name === "FitBH" ? first : undefined;
    if (typeof top !== "number") return undefined;
    const page = await doc.getPage(row.page);
    const y = page.getViewport({ scale: 1 }).convertToViewportPoint(0, top)[1];
    return typeof y === "number" && y > 0 ? y : undefined;
  } catch {
    return undefined;
  }
}

async function pageOf(doc: PDFDocumentProxy, dest: unknown): Promise<number | undefined> {
  try {
    const ref = (await targetOf(doc, dest))?.[0];
    if (typeof ref === "number") return ref + 1;
    if (typeof ref === "object" && ref !== null) return (await doc.getPageIndex(ref as never)) + 1;
  } catch {
    // A destination that does not resolve is an entry without a page.
  }
  return undefined;
}

const iconOf = (title: string, level: number): IconName =>
  level === 0 && /abstract|resumen/i.test(title) ? "file-text" : "hash";

/** The PDF's own bookmarks, in reading order, with the page each one points at. */
async function readBookmarks(doc: PDFDocumentProxy): Promise<ContentsRow[]> {
  const raw = (await doc.getOutline()) as Raw[] | null;
  const out: ContentsRow[] = [];
  const walk = async (items: Raw[], level: number, prefix: string) => {
    for (const [index, item] of items.entries()) {
      if (out.length >= 400) return;
      const id = `${prefix}${index}`;
      const page = await pageOf(doc, item.dest);
      out.push({
        id,
        title: item.title.trim(),
        level,
        page,
        dest: item.dest,
        parent: item.items.length > 0,
        icon: iconOf(item.title, level),
        trail: page,
      });
      await walk(item.items, level + 1, `${id}.`);
    }
  };
  await walk(raw ?? [], 0, "");
  return out;
}

/**
 * The contents of the PDF, at the left of its pages (reader.html, `rd-toc`): its own bookmarks or, when it has none, the
 * headings read from its text; then the figures and the tables that were found in it.
 */
export function ReaderContents({
  pdf,
  label,
  page,
  found,
  onGo,
  onFigure,
}: {
  pdf: OpenedPdf | undefined;
  /** The short name of the PDF ("Okonkwo 2019"). */
  label: string;
  page: number;
  /** What was found in the text of the PDF; nothing while it is looked through. */
  found: Found | undefined;
  onGo(page: number, y: number | undefined): void;
  onFigure(item: DetectedObject): void;
}) {
  const { t } = useLingui();
  const [bookmarks, setBookmarks] = useState<readonly ContentsRow[]>();
  // What a person closed: every group starts open.
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  /** The row the person went to: it is where they are while its page is. */
  const [went, setWent] = useState<{ id: string; page: number }>();
  const nameOf = useObjectName();
  const doc = pdf?.doc;
  useEffect(() => {
    setBookmarks(undefined);
    setTurned(new Set());
    setWent(undefined);
    if (doc === undefined) return;
    let live = true;
    readBookmarks(doc).then(
      (nodes) => live && setBookmarks(nodes),
      () => live && setBookmarks([]),
    );
    return () => {
      live = false;
    };
  }, [doc]);

  const bare = bookmarks !== undefined && bookmarks.length === 0;
  const headings = useMemo<readonly ContentsRow[]>(
    () =>
      headingRows(found?.headings ?? []).map(({ text, level, page, y, parent }, at) => ({
        id: `h${at}`,
        title: text,
        level,
        page,
        y,
        parent,
        icon: iconOf(text, level),
        trail: page,
      })),
    [found],
  );
  const sections = bare ? headings : bookmarks;
  const nodes = useMemo<readonly ContentsRow[]>(() => {
    const { figures, tables } = objectGroups([
      // What has no caption is most often a logo or a part of a figure: it is on its page, and not in the contents.
      (found?.objects ?? []).filter(({ caption }) => caption !== undefined),
    ]);
    const group = (
      id: string,
      title: string,
      icon: IconName,
      items: readonly DetectedObject[],
    ): ContentsRow[] =>
      items.length === 0
        ? []
        : [
            { id, title, level: 0, page: undefined, parent: true, icon, trail: items.length },
            ...items.map((item, at) => ({
              id: `${id}.${at}`,
              title: item.caption === undefined ? nameOf(item) : captionOnce(item.caption),
              level: 1,
              page: item.page,
              object: item,
              parent: false,
              icon,
              trail: item.page,
            })),
          ];
    return [
      ...(sections ?? []),
      ...group("figures", t`Figures`, "image", figures),
      ...group("tables", t`Tables`, "table", tables),
    ];
  }, [sections, found, nameOf, t]);

  const isOpen = (id: string) => !turned.has(id);
  const shown = nodes.filter((node, index) => {
    let level = node.level;
    for (let i = index - 1; i >= 0 && level > 0; i--) {
      const above = nodes[i];
      if (above === undefined || above.level >= level) continue;
      if (!isOpen(above.id)) return false;
      level = above.level;
    }
    return true;
  });
  /** Where the person is: the row they went to, or the last section that starts at or before the page. */
  const here =
    (went?.page === page ? nodes.find(({ id }) => id === went.id) : undefined) ??
    (sections ?? []).filter((node) => (node.page ?? page + 1) <= page).at(-1);
  const focusable = shown.some(({ id }) => id === here?.id) ? here?.id : shown[0]?.id;

  const turn = (id: string) =>
    setTurned((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const go = (node: ContentsRow) => {
    const { page: to, object } = node;
    if (to === undefined) return turn(node.id);
    setWent({ id: node.id, page: to });
    if (object !== undefined) return onFigure(object);
    if (doc !== undefined) void heightOf(doc, node).then((y) => onGo(to, y));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, node: ContentsRow) => {
    const row = event.currentTarget;
    const to =
      event.key === "ArrowDown"
        ? row.nextElementSibling
        : event.key === "ArrowUp"
          ? row.previousElementSibling
          : undefined;
    if (to !== undefined) (to as HTMLElement | null)?.focus();
    else if (event.key === "Enter" || event.key === " ") go(node);
    else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      if (node.parent && isOpen(node.id) === (event.key === "ArrowLeft")) turn(node.id);
    } else return;
    event.preventDefault();
  };

  return (
    <nav className="rd-toc" id="rd-toc" aria-label={t`Contents`}>
      {bare && (
        <p className="note-caption" role="status">
          {found === undefined ? (
            <Trans>This PDF has no bookmarks. Looking for its headings…</Trans>
          ) : headings.length > 0 ? (
            <Trans>This PDF has no bookmarks: these headings were read from its text.</Trans>
          ) : (
            <Trans>This PDF has no bookmarks, and no headings were found in its text.</Trans>
          )}
        </p>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the contents are a tree, as docs/design/mockups/reader.html draws it */}
      <ul className="tree" role="tree" aria-label={t`Contents of ${label}`}>
        {shown.map((node) => (
          <li
            key={node.id}
            className="tree-row"
            role="treeitem"
            tabIndex={node.id === focusable ? 0 : -1}
            aria-level={node.level + 1}
            aria-selected={node.id === here?.id ? true : undefined}
            aria-current={node.id === here?.id ? "location" : undefined}
            aria-expanded={node.parent ? isOpen(node.id) : undefined}
            style={{ "--lvl": node.level } as never}
            onClick={() => go(node)}
            onKeyDown={(event) => onKeyDown(event, node)}
          >
            {node.parent ? (
              // The arrow opens and closes; the row goes to the page.
              // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the keyboard uses the arrow keys of the tree
              <span
                className="twisty"
                onClick={(event) => {
                  event.stopPropagation();
                  turn(node.id);
                }}
              >
                <Icon name={isOpen(node.id) ? "chevron-down" : "chevron-right"} />
              </span>
            ) : (
              <span className="twisty-gap" />
            )}
            <Icon name={node.icon} />
            <span className="label" title={node.title}>
              {node.title === "" ? t`(untitled)` : node.title}
            </span>
            {node.trail !== undefined && (
              <span className="trail">
                <span className="badge-count">{node.trail}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
