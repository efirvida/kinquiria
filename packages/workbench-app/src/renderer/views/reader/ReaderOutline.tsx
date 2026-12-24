import { Trans, useLingui } from "@lingui/react/macro";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";
import { objectGroups } from "./passages";
import type { OpenedPdf } from "./pdf";
import type { DetectedObject } from "./types";

interface OutlineNode {
  readonly id: string;
  readonly title: string;
  readonly level: number;
  readonly page: number | undefined;
  readonly parent: boolean;
  readonly icon: IconName;
  /** At the end of the row: the page it is on, or how many it holds. */
  readonly trail: number | undefined;
}

type Raw = { title: string; dest: unknown; items: Raw[] };

async function pageOf(doc: PDFDocumentProxy, dest: unknown): Promise<number | undefined> {
  try {
    const resolved = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(resolved)) return undefined;
    const ref = resolved[0];
    if (typeof ref === "number") return ref + 1;
    if (typeof ref === "object" && ref !== null) return (await doc.getPageIndex(ref as never)) + 1;
  } catch {
    // A destination that does not resolve is an entry without a page.
  }
  return undefined;
}

/** The PDF's own bookmarks, in reading order, with the page each one points at. */
async function readOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
  const raw = (await doc.getOutline()) as Raw[] | null;
  const out: OutlineNode[] = [];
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
        parent: item.items.length > 0,
        icon: level === 0 && /abstract/i.test(item.title) ? "file-text" : "hash",
        trail: page,
      });
      await walk(item.items, level + 1, `${id}.`);
    }
  };
  await walk(raw ?? [], 0, "");
  return out;
}

/** The outline of the PDF, folded: its own bookmarks, then the figures and the tables that were found in it. */
export function ReaderOutline({
  pdf,
  label,
  page,
  objects,
  onGo,
}: {
  pdf: OpenedPdf | undefined;
  /** The short name of the PDF ("Okonkwo 2019"). */
  label: string;
  page: number;
  objects: ReadonlyMap<number, readonly DetectedObject[]>;
  onGo(page: number): void;
}) {
  const { t } = useLingui();
  const [bookmarks, setBookmarks] = useState<readonly OutlineNode[]>();
  // What a person opened or closed; a section starts open, and the figures and tables closed.
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const doc = pdf?.doc;
  useEffect(() => {
    setBookmarks(undefined);
    setTurned(new Set());
    if (doc === undefined) return;
    let live = true;
    readOutline(doc).then(
      (nodes) => live && setBookmarks(nodes),
      () => live && setBookmarks([]),
    );
    return () => {
      live = false;
    };
  }, [doc]);

  const nodes = useMemo<readonly OutlineNode[]>(() => {
    const { figures, tables } = objectGroups(objects.values());
    const group = (
      id: string,
      title: string,
      icon: IconName,
      items: readonly DetectedObject[],
      one: (item: DetectedObject) => string,
    ): OutlineNode[] =>
      items.length === 0
        ? []
        : [
            { id, title, level: 0, page: undefined, parent: true, icon, trail: items.length },
            ...items.map((item, at) => ({
              id: `${id}.${at}`,
              title: item.caption ?? one(item),
              level: 1,
              page: item.page,
              parent: false,
              icon,
              trail: item.page,
            })),
          ];
    return [
      ...(bookmarks ?? []),
      ...group("figures", t`Figures`, "image", figures, () => t`Figure`),
      ...group("tables", t`Tables`, "table", tables, () => t`Table`),
    ];
  }, [bookmarks, objects, t]);

  const isOpen = (id: string) => turned.has(id) === (id === "figures" || id === "tables");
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
  /** The section the page is in: the last bookmark at or before it. */
  const here = (bookmarks ?? []).filter((node) => (node.page ?? page + 1) <= page).at(-1);
  const focusable = shown.some(({ id }) => id === here?.id) ? here?.id : shown[0]?.id;

  const turn = (id: string) =>
    setTurned((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const go = (node: OutlineNode) => (node.page === undefined ? turn(node.id) : onGo(node.page));
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, node: OutlineNode) => {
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
    <Fold
      className="ref-fold rd-outline"
      label={t`Outline`}
      end={
        <span className="meta trunc" id="outline-here">
          {here?.title}
        </span>
      }
    >
      {bookmarks !== undefined && nodes.length === 0 && (
        <p className="note-caption">
          <Trans>This PDF has no outline.</Trans>
        </p>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the outline is a tree, as docs/design/mockups/reader.html draws it */}
      <ul className="tree" role="tree" aria-label={t`Outline of ${label}`}>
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
            <span className="label">{node.title === "" ? t`(untitled)` : node.title}</span>
            {node.trail !== undefined && (
              <span className="trail">
                <span className="badge-count">{node.trail}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </Fold>
  );
}
