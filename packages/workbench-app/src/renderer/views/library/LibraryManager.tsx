import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type DragEvent, type KeyboardEvent, type MouseEvent, useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { HREF } from "../../route";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { Menu, MenuButton, type MenuRow } from "../../ui/Menu";
import { goToRow } from "../../ui/roving";
import { StatusLabel } from "../../ui/StatusLabel";
import { useShortPath } from "../../ui/useShortPath";
import { DockScroll } from "./LibraryDock";
import { ActNotice } from "./RemoveReference";
import { isReadOnly, type Location, nameOf, type Share } from "./types";
import type { LibraryManagerState } from "./useLibraryManager";

const isMissing = (location: Location) => location.status !== "ok" && location.status !== "unnamed";

export function useShareLabels(): Record<Share, string> {
  const { t } = useLingui();
  return { never: t`Only me`, group: t`My group`, user: t`Named people`, public: t`Everyone` };
}

function useCount() {
  const { t } = useLingui();
  return (location: Location) =>
    isMissing(location)
      ? t`Folder not found`
      : t`${plural(location.sourceCount ?? 0, { one: "# reference", other: "# references" })}`;
}

/**
 * What can be done with the selected library: the rows of its "…" and of a right-click. `beside`: in the side panel, where
 * the order is not changed and the keys of this page do nothing.
 */
export function useLibraryRows(manager: LibraryManagerState, beside = false) {
  const { t } = useLingui();
  const bridge = useBridge();
  return (location: Location): readonly MenuRow[] => {
    const { here } = manager;
    const at = here.findIndex(({ id }) => id === location.id);
    const { root } = location;
    const rows: MenuRow[] = [];
    if (at > 0 && !beside)
      rows.push({
        label: t`Move up`,
        icon: "chevron-up",
        hint: t`Alt ↑`,
        run: () => manager.move(location.id, at - 1),
      });
    if (at < here.length - 1 && !beside)
      rows.push({
        label: t`Move down`,
        icon: "chevron-down",
        hint: t`Alt ↓`,
        run: () => manager.move(location.id, at + 1),
      });
    if (isMissing(location))
      rows.push({
        label: t`Find the folder…`,
        icon: "folder-open",
        run: () => manager.open("find"),
      });
    else
      rows.push(
        {
          label: t`Rename…`,
          icon: "pencil",
          ...(beside ? {} : { hint: "F2" }),
          run: () => manager.open("rename"),
        },
        {
          label: t`Show in file manager`,
          icon: "folder-open",
          ...(root !== undefined && isDesktop()
            ? { run: () => void desktop(bridge).request("shell.showFolder", { path: root }) }
            : { reason: t`It needs the desktop app` }),
        },
        { label: t`Share…`, icon: "share", run: () => manager.open("share") },
        { label: t`Export library…`, icon: "file-down", run: () => manager.open("export") },
      );
    rows.push("-", {
      label: t`Remove from this project…`,
      icon: "x",
      ...(beside ? {} : { hint: t`Del` }),
      run: () => manager.open("remove"),
    });
    return rows;
  };
}

/** The libraries of the project in the order they are read (library-manager.html), and the ones it does not read. */
export function LibraryManager({ manager }: { manager: LibraryManagerState }) {
  const { t } = useLingui();
  const short = useShortPath();
  const count = useCount();
  const rowsOf = useLibraryRows(manager);
  const list = useRef<HTMLOListElement>(null);
  const [menuAt, setMenuAt] = useState<{
    location: Location;
    x: number;
    y: number;
    from: HTMLElement;
  }>();
  const [dragged, setDragged] = useState<string>();
  const { here, out, selected, said } = manager;
  const file = said?.file;
  const bridge = useBridge();

  const onKeyDown = (event: KeyboardEvent) => {
    if (selected === undefined) return;
    const at = here.indexOf(selected);
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (by !== undefined) {
      event.preventDefault();
      const next = here[at + by];
      if (next === undefined) return;
      const id = event.altKey ? selected.id : next.id;
      goToRow(
        () => (event.altKey ? manager.move(id, at + by) : manager.select(id)),
        () => list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`),
      );
    } else if (event.key === "F2" && !isMissing(selected)) manager.open("rename");
    else if (event.key === "Delete") manager.open("remove");
  };
  const onDrop = (event: DragEvent, to: number) => {
    event.preventDefault();
    if (dragged !== undefined) {
      manager.select(dragged);
      manager.move(dragged, to);
    }
    setDragged(undefined);
  };
  const onContextMenu = (event: MouseEvent<HTMLElement>, location: Location) => {
    event.preventDefault();
    manager.select(location.id);
    setMenuAt({ location, x: event.clientX, y: event.clientY, from: event.currentTarget });
  };

  return (
    <>
      <section className="mgr-sec" aria-labelledby="reg-title">
        <div className="mgr-head">
          <h1 id="reg-title">
            <Trans>Libraries of this project</Trans>
          </h1>
          <MenuButton
            id="add-library"
            className="btn btn-primary btn-sm"
            label={t`Add library`}
            rows={[
              { label: t`New library…`, icon: "plus", run: () => manager.open("new") },
              {
                label: t`Add an existing folder…`,
                icon: "folder-open",
                run: () => manager.open("add"),
              },
              {
                label: t`Open an exported library…`,
                icon: "file-down",
                run: () => manager.open("open"),
              },
            ]}
          >
            <Icon name="plus" />
            <Trans>Add library</Trans>
          </MenuButton>
        </div>
        <p className="muted">
          <Trans>
            Read in this order. When a work is in two libraries, the higher one is used; nothing is
            merged.
          </Trans>
        </p>
        {/* biome-ignore lint/a11y/useFocusableInteractive: the options take the focus */}
        <ol
          className="path-list"
          id="lib-path"
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the ordered list as a listbox (library-manager.html)
          role="listbox"
          aria-label={t`Libraries, in order`}
          ref={list}
          onKeyDown={onKeyDown}
        >
          {here.map((location, index) => {
            const isSelected = location.id === selected?.id;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the listbox handles the keys
              <li
                className="path-row"
                // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the listbox above
                role="option"
                key={location.id}
                data-id={location.id}
                draggable
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => manager.select(location.id)}
                onContextMenu={(event) => onContextMenu(event, location)}
                onDragStart={() => setDragged(location.id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => onDrop(event, index)}
              >
                <span className="grip" title={t`Drag to change the order`}>
                  <Icon name="grip" />
                </span>
                <span className="pos">{index + 1}</span>
                <span className="path-name">
                  <b>{nameOf(location)}</b>
                  <span className="meta" title={location.root}>
                    {short(location.root)}
                  </span>
                </span>
                <span className="meta tnum">
                  {isMissing(location) ? (
                    <StatusLabel tone="error" icon="link-off">
                      {count(location)}
                    </StatusLabel>
                  ) : (
                    count(location)
                  )}
                </span>
                <span className="meta lb-ro">
                  {isReadOnly(location) && (
                    <>
                      <Icon name="lock" />
                      <Trans>Read-only</Trans>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        <div id="mgr-undo">
          {said?.error === true ? (
            <ActNotice tone="error">{said.text}</ActNotice>
          ) : (
            said !== undefined && (
              <div className="rm-notice" role="status">
                <Icon name="check-circle" />
                <div className="rm-notice-text">
                  <p>{said.text}</p>
                </div>
                {said.undo !== undefined && (
                  <button className="btn btn-sm" type="button" onClick={said.undo}>
                    <Trans>Undo</Trans>
                  </button>
                )}
                {file !== undefined && (
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={!isDesktop()}
                    title={isDesktop() ? undefined : t`It needs the desktop app`}
                    onClick={() => void desktop(bridge).request("shell.showFolder", { path: file })}
                  >
                    <Trans>Show in file manager</Trans>
                  </button>
                )}
              </div>
            )
          )}
        </div>
        {out.length > 0 && (
          <Fold
            id="not-here"
            label={t`Not in this project`}
            end={<span className="meta">{out.length}</span>}
          >
            <ul className="path-list" id="lib-out" aria-label={t`Libraries not in this project`}>
              {out.map((location) => {
                const name = nameOf(location);
                return (
                  <li className="path-row lb-out" key={location.id}>
                    <span className="path-name">
                      <b>{name}</b>
                      <span className="meta">
                        {[short(location.root), count(location)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <button
                      className="btn btn-sm"
                      type="button"
                      aria-label={t`Add ${name} to this project`}
                      onClick={() => manager.include(location)}
                    >
                      <Trans>Add</Trans>
                    </button>
                    <button
                      className="btn btn-sm btn-ghost btn-icon"
                      type="button"
                      aria-label={t`Take ${name} off this list`}
                      title={t`Take off this list. The folder stays.`}
                      onClick={() => manager.forget(location)}
                    >
                      <Icon name="x" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </Fold>
        )}
      </section>
      {menuAt !== undefined && (
        <Menu
          label={t`This library`}
          at={menuAt}
          rows={rowsOf(menuAt.location)}
          onClose={(refocus) => {
            setMenuAt(undefined);
            if (refocus) menuAt.from.focus();
          }}
        />
      )}
    </>
  );
}

/** The dock's Details of the selected library: its settings in this project. */
export function LibraryDetails({
  manager,
  onOpen,
}: {
  manager: LibraryManagerState;
  /** Shows its references. */
  onOpen(libraryId: string): void;
}) {
  const { t } = useLingui();
  const short = useShortPath();
  const count = useCount();
  const shares = useShareLabels();
  const rowsOf = useLibraryRows(manager);
  const location = manager.selected;
  if (location === undefined)
    return (
      <p className="muted lb-pad">
        <Trans>Select a library to see it here.</Trans>
      </p>
    );
  const readOnly = isReadOnly(location);
  return (
    <DockScroll label={t`Selected library`}>
      <section className="ref-sec">
        <div className="ref-kind">
          <span className="chip">
            <Icon name="library" />
            <Trans>Library</Trans>
          </span>
          <span className="grow" />
          <MenuButton
            id="lib-row-more"
            name={t`More for this library`}
            title={t`More`}
            label={t`This library`}
            rows={() => rowsOf(location)}
          />
        </div>
        <h2 className="ref-title">{nameOf(location)}</h2>
        <p className="ref-line">{count(location)}</p>
        {isMissing(location) ? (
          <>
            <div className="lb-state is-bad">
              <p>
                <Icon name="link-off" />
                <span>
                  <Trans>
                    <b>Its folder is not there.</b> It may be on a disk that is not connected. Its
                    references cannot be read until it is found.
                  </Trans>
                </span>
              </p>
            </div>
            <div className="ref-actions">
              <button
                className="btn btn-primary"
                type="button"
                id="lib-locate"
                onClick={() => manager.open("find")}
              >
                <Icon name="folder-open" />
                <Trans>Find the folder…</Trans>
              </button>
            </div>
          </>
        ) : (
          <div className="ref-actions">
            <a
              className="btn"
              href={HREF.library}
              onClick={(event) => {
                event.preventDefault();
                onOpen(location.id);
              }}
            >
              <Icon name="book-open" />
              <Trans>Open its references</Trans>
            </a>
          </div>
        )}
      </section>
      <section className="ref-sec" aria-label={t`Settings of this library`}>
        <div className="lb-set">
          <span id="ro-l">
            <Trans>Read-only in this project</Trans>
          </span>
          <button
            className="switch"
            type="button"
            role="switch"
            id="lib-ro"
            aria-checked={readOnly}
            aria-labelledby="ro-l"
            onClick={() => manager.setReadOnly(location, !readOnly)}
          />
        </div>
        {readOnly && (
          <p className="meta">
            <Trans>Nothing here adds, edits or removes its references.</Trans>
          </p>
        )}
        <dl className="ref-dl">
          <dt>{t`Folder`}</dt>
          <dd className="lb-wrap">{short(location.root)}</dd>
          <dt>{t`Shared with`}</dt>
          <dd>{shares[location.policy?.share ?? "never"]}</dd>
        </dl>
      </section>
    </DockScroll>
  );
}
