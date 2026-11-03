import type { Placement } from "@kinquiria/library/annotations";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { excerpt, pageLabel } from "./anchor";
import { ColourDot, colourOf } from "./HighlightColours";
import type { OpenedPdf } from "./pdf";
import type { Annotation } from "./types";

interface OutlineNode {
  readonly id: string;
  readonly title: string;
  readonly level: number;
  readonly page: number | undefined;
  readonly parent: boolean;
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
      out.push({
        id,
        title: item.title.trim() || "(untitled)",
        level,
        page: await pageOf(doc, item.dest),
        parent: item.items.length > 0,
      });
      await walk(item.items, level + 1, `${id}.`);
    }
  };
  await walk(raw ?? [], 0, "");
  return out;
}

const onActivate = (action: () => void) => (event: KeyboardEvent) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action();
  }
};

/**
 * The Annotations tab of the reader's dock (reader.html, `#panel-annotations`): the PDF's outline, with the count of notes under
 * each entry, and the notes made on it. They are apart from the Reference tab, which holds the reference's own summary.
 */
export function ReaderAnnotations({
  pdf,
  label,
  page,
  annotations,
  placements,
  editingId,
  openId,
  onGo,
  onOpen,
  onMenu,
  onDelete,
}: {
  pdf: OpenedPdf | undefined;
  /** The short name of the PDF ("Okonkwo 2019"). */
  label: string;
  page: number;
  annotations: readonly Annotation[];
  placements: ReadonlyMap<string, Placement>;
  editingId: string | undefined;
  /** The note whose read-only card is open. */
  openId: string | undefined;
  onGo(page: number): void;
  onOpen(annotation: Annotation): void;
  onMenu(annotation: Annotation, x: number, y: number): void;
  onDelete(annotation: Annotation): void;
}) {
  const [outline, setOutline] = useState<readonly OutlineNode[]>();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const doc = pdf?.doc;
  useEffect(() => {
    setOutline(undefined);
    if (doc === undefined) return;
    let live = true;
    readOutline(doc).then(
      (nodes) => live && setOutline(nodes),
      () => live && setOutline([]),
    );
    return () => {
      live = false;
    };
  }, [doc]);

  const rows = useMemo(() => {
    const nodes = outline ?? [];
    const lastPage = pdf?.pages ?? 1;
    return nodes.map((node, index) => {
      const start = node.page ?? 0;
      const next = nodes
        .slice(index + 1)
        .find((later) => later.level <= node.level && later.page !== undefined);
      const end = next?.page ?? lastPage + 1;
      const count =
        node.page === undefined
          ? 0
          : annotations.filter(
              (a) => a.anchor.page >= start && a.anchor.page < Math.max(end, start + 1),
            ).length;
      return { node, count, end };
    });
  }, [outline, annotations, pdf?.pages]);
  const hidden = (index: number): boolean => {
    const here = outline?.[index];
    if (here === undefined) return false;
    let level = here.level;
    for (let i = index - 1; i >= 0 && level > 0; i--) {
      const above = outline?.[i];
      if (above !== undefined && above.level < level) {
        if (collapsed.has(above.id)) return true;
        level = above.level;
      }
    }
    return false;
  };
  const current = useMemo(() => {
    let found: string | undefined;
    for (const { node, end } of rows)
      if (node.page !== undefined && node.page <= page && page < Math.max(end, node.page + 1))
        found = node.id;
    return found;
  }, [rows, page]);

  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
    <div className="dock-scroll ref-scroll" id="annotations-view" tabIndex={0}>
      <section className="ref-sec" aria-labelledby="outline-label">
        <h3 className="ref-label" id="outline-label">
          Outline
        </h3>
        {outline !== undefined && outline.length === 0 && (
          <p className="empty">This PDF has no outline.</p>
        )}
        {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the outline is a tree, as docs/design/mockups/reader.html draws it */}
        <ul className="tree" role="tree" aria-label={`Outline of ${label}`}>
          {rows.map(({ node, count }, index) => {
            if (hidden(index)) return null;
            const open = !collapsed.has(node.id);
            const go = () => node.page !== undefined && onGo(node.page);
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the row handles Enter and Space itself
              <li
                key={node.id}
                className="tree-row"
                role="treeitem"
                tabIndex={0}
                aria-level={node.level + 1}
                aria-selected={current === node.id ? true : undefined}
                aria-current={current === node.id ? "location" : undefined}
                aria-expanded={node.parent ? open : undefined}
                style={{ "--lvl": node.level } as never}
                onClick={go}
                onKeyDown={onActivate(go)}
              >
                {node.parent ? (
                  <Icon name={open ? "chevron-down" : "chevron-right"} className="twisty" />
                ) : (
                  <span className="twisty-gap" />
                )}
                <Icon
                  name={
                    (node.level === 0 && /abstract/i.test(node.title)
                      ? "file-text"
                      : "hash") as IconName
                  }
                />
                <span className="label">{node.title}</span>
                <span className="trail">
                  <span className="badge-count">{count}</span>
                </span>
              </li>
            );
          })}
          {(["Figures", "Tables"] as const).map((name) => (
            // biome-ignore lint/a11y/useFocusableInteractive: these rows are drawn unavailable and take no focus
            <li
              key={name}
              className="tree-row"
              role="treeitem"
              aria-level={1}
              aria-expanded={false}
              {...unavailable(name)}
              style={{ "--lvl": 0 } as never}
            >
              <Icon name="chevron-right" className="twisty" />
              <Icon name={name === "Figures" ? "image" : "table"} />
              <span className="label">{name}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="ref-sec" aria-labelledby="source-notes-label">
        <h3 className="ref-label" id="source-notes-label">
          Notes on this source <span className="count">{annotations.length}</span>
        </h3>
        {annotations.length === 0 && (
          <p className="empty">No notes on this source yet. Select a passage to make one.</p>
        )}
        <ul className="rd-hls" aria-label="Notes on this source">
          {annotations.map((item) => {
            const placed = placements.get(item.id);
            const open = () => onOpen(item);
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the row handles Enter, Space and Delete itself
              <li
                key={item.id}
                className={`rd-hl item-bar${item.id === editingId || item.id === openId ? " is-linking" : ""}`}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: the row is the tree item the keyboard moves through
                tabIndex={0}
                data-annotation={item.id}
                onClick={open}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onMenu(item, event.clientX, event.clientY);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Delete") {
                    event.preventDefault();
                    onDelete(item);
                  } else onActivate(open)(event);
                }}
              >
                <div className="rd-hl-top">
                  <span className="mono">{pageLabel(item.anchor.page)}</span>
                  {item.id === editingId ? (
                    <span className="chip chip-selected">Editing</span>
                  ) : item.id === openId ? (
                    <span className="chip chip-selected">Open</span>
                  ) : placed?.state === "moved" ? (
                    <span className="chip">
                      {placed.samePage
                        ? "Moved on this page"
                        : `Moved to ${pageLabel(placed.page)}`}
                    </span>
                  ) : placed?.state === "unresolved" ? (
                    <span className="chip chip-inconclusive">
                      <Icon name="link-off" />
                      Unresolved
                    </span>
                  ) : (
                    <span className="chip">{item.kind === "note" ? "Note" : "Highlight"}</span>
                  )}
                  <span className="rd-ico">
                    {item.author === "agent" ? null : <ColourDot color={colourOf(item.color)} />}
                  </span>
                </div>
                {item.text === "" ? (
                  <p className="rd-hl-q is-bare">highlight only</p>
                ) : (
                  <p className="rd-hl-q">{excerpt(item.text, 200)}</p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
