import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { HREF, mapHref, noteHref } from "../../route";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { Menu, MenuButton, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { Tree } from "../../ui/Tree";
import { KIND } from "./note-kind";
import { kindOfNote, NO_FILTER, type NoteEntry, shownNotes } from "./note-list";
import { mapName } from "./note-text";

/** What a dragged row of a note carries: its path, for the map that takes it. */
export const DRAGGED_NOTE = "application/x-kinquiria-note";

type MapFile = Methods["map.list"]["result"]["maps"][number];

/**
 * The side panel of Notes, the same on the list, on a note and on a map (notes-sidepanel.js): every note, the maps, and the
 * notes one by one. On a map a note is looked for on it; elsewhere it opens.
 */
export function NotesSide({
  notes,
  maps,
  failure,
  page,
  map,
  note,
  making,
  rowsOf,
}: {
  notes: readonly NoteEntry[];
  maps: readonly MapFile[];
  failure: string | undefined;
  page: "list" | "note" | "map";
  /** The map on screen. */
  map?: string | undefined;
  /** The note shown: the page's, or the one selected on the map. */
  note?: string | undefined;
  making: readonly MenuRow[];
  rowsOf(note: NoteEntry): readonly MenuRow[];
}) {
  const { t, i18n } = useLingui();
  const latest = shownNotes(notes, NO_FILTER, "when");
  const [menu, setMenu] = useState<{
    rows: readonly MenuRow[];
    at: MenuPoint;
    from: HTMLElement;
  }>();
  const newMap = making.flatMap((row) =>
    typeof row === "object" && "run" in row && row.icon === "network" ? [row] : [],
  )[0];
  const count = <span className="badge-count">{notes.length}</span>;
  return (
    <aside className="sidepanel" aria-label={t`Notes side panel`}>
      <div className="panel-head">
        <h2 className="panel-title">
          <Trans>Notes</Trans>
        </h2>
        <MenuButton
          commands={t`Notes`}
          className="btn btn-ghost btn-icon btn-sm"
          id="notes-add"
          label={t`New note or map`}
          name={t`New note or map`}
          title={t`New note or map`}
          rows={() => making}
        >
          <Icon name="plus" />
        </MenuButton>
      </div>
      <div className="panel-body">
        {failure !== undefined && <Failure>{failure}</Failure>}
        <Tree label={t`All project notes`}>
          <li role="none">
            <a
              className="tree-row"
              role="treeitem"
              aria-level={1}
              aria-selected={page === "list"}
              href={HREF.notes}
            >
              <Icon name="file-text" />
              <span className="label">
                <Trans>All notes</Trans>
              </span>
              <span className="trail">{count}</span>
            </a>
          </li>
        </Tree>
        <div className="panel-section">
          <div className="section-label">
            <Trans>Maps</Trans>
          </div>
          <Tree label={t`Maps`}>
            {maps.map(({ path, problem }) => (
              <li role="none" key={path}>
                <a
                  className="tree-row"
                  role="treeitem"
                  aria-level={1}
                  aria-selected={page === "map" && path === map}
                  href={mapHref(path)}
                  title={problem}
                >
                  <Icon name="network" />
                  <span className="label">{mapName(path)}</span>
                </a>
              </li>
            ))}
            {maps.length === 0 && newMap !== undefined && (
              <li role="none">
                <button
                  className="tree-row"
                  role="treeitem"
                  aria-level={1}
                  type="button"
                  onClick={newMap.run}
                >
                  <Icon name="plus" />
                  <span className="label">{t`New map…`}</span>
                </button>
              </li>
            )}
          </Tree>
        </div>
        <Fold
          className="panel-section is-folded"
          summaryClass="section-label"
          label={t`Notes`}
          end={count}
          opened={page !== "list"}
        >
          <Tree label={t`Notes`}>
            {latest.map((one) => {
              const kind = KIND[kindOfNote(one)];
              const said = i18n._(kind.name);
              return (
                <li role="none" key={one.path}>
                  <a
                    className="tree-row"
                    role="treeitem"
                    aria-level={1}
                    aria-selected={one.path === note}
                    href={
                      page === "map" && map !== undefined
                        ? mapHref(map, one.path)
                        : noteHref(one.path)
                    }
                    title={one.place === undefined ? said : `${said}: ${one.place.label}`}
                    onDragStart={(event) => event.dataTransfer.setData(DRAGGED_NOTE, one.path)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setMenu({
                        rows: rowsOf(one),
                        at: { x: event.clientX, y: event.clientY },
                        from: event.currentTarget,
                      });
                    }}
                  >
                    <Icon name={kind.icon} label={said} className="origin" />
                    <span className="label">{one.title}</span>
                  </a>
                </li>
              );
            })}
          </Tree>
        </Fold>
      </div>
      {menu !== undefined && (
        <Menu
          key={`${menu.at.x} ${menu.at.y}`}
          label={t`Note`}
          rows={menu.rows}
          at={menu.at}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) menu.from.focus();
          }}
        />
      )}
    </aside>
  );
}
